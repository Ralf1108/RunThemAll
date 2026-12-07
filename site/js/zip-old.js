// The two packing methods of PKZIP 1.x (about 1989 to 1993) that no browser knows: "shrink"
// (method 1) and "implode" (method 6). Old shareware archives that nobody packed again use them.
// Format: PKWARE APPNOTE, sections 5.1 and 5.3. Written for RunThemAll; works in browsers and Node.js.

/** Reads bits from the lowest bit of each byte on. Past the end it gives zeros and sets `end`. */
class Bits {
  constructor(data) { this.data = data; this.pos = 0; this.bit = 0; this.end = false; }

  read(count) {
    let value = 0;
    for (let i = 0; i < count; i++) {
      if (this.pos >= this.data.length) { this.end = true; return value; }
      value |= ((this.data[this.pos] >> this.bit) & 1) << i;
      if (++this.bit === 8) { this.bit = 0; this.pos++; }
    }
    return value;
  }
}

const SHRINK_CODES = 8192; // codes of at most 13 bits
const SHRINK_CONTROL = 256;
const FREE = -1;

/**
 * Unpacks "shrink": LZW with codes of 9 to 13 bits. Code 256 is a command: followed by 1 the
 * codes get one bit longer, followed by 2 all strings that no other string builds on are dropped.
 * @param {Uint8Array} data @param {number} size the unpacked size
 */
export function unshrink(data, size) {
  const out = new Uint8Array(size);
  if (size === 0) return out;
  const bits = new Bits(data);
  const parent = new Int32Array(SHRINK_CODES).fill(FREE); // the string a code builds on
  const last = new Uint8Array(SHRINK_CODES); // the byte a code adds to it
  for (let i = 0; i < 256; i++) { parent[i] = SHRINK_CONTROL; last[i] = i; }
  const stack = new Uint8Array(SHRINK_CODES + 1);
  let width = 9, lastFree = SHRINK_CONTROL, n = 0;

  let old = bits.read(width);
  if (old > 255) throw new Error('Damaged data (shrink).');
  out[n++] = old;

  while (n < size) {
    const code = bits.read(width);
    if (bits.end) break;
    if (code === SHRINK_CONTROL) {
      const command = bits.read(width);
      if (command === 1) {
        if (++width > 13) throw new Error('Damaged data (shrink).');
      } else if (command === 2) {
        const used = new Uint8Array(SHRINK_CODES);
        for (let i = 257; i < SHRINK_CODES; i++) if (parent[i] > SHRINK_CONTROL) used[parent[i]] = 1;
        for (let i = 257; i < SHRINK_CODES; i++) if (!used[i]) parent[i] = FREE;
        lastFree = SHRINK_CONTROL;
      }
      continue;
    }

    // The string of the code, read from its end. A code not known yet is the old string plus
    // its own first byte.
    const unknown = parent[code] === FREE;
    let top = stack.length, steps = 0;
    if (unknown) top--;
    for (let c = unknown ? old : code; c !== SHRINK_CONTROL; c = parent[c]) {
      if (c === FREE || ++steps > SHRINK_CODES) throw new Error('Damaged data (shrink).');
      stack[--top] = last[c];
    }
    const first = stack[top];
    if (unknown) stack[stack.length - 1] = first;
    for (let i = top; i < stack.length && n < size; i++) out[n++] = stack[i];

    // New string: the old one plus the first byte of this one, at the lowest free code.
    let free = lastFree + 1;
    while (free < SHRINK_CODES && parent[free] !== FREE) free++;
    lastFree = free;
    if (free < SHRINK_CODES) { parent[free] = old; last[free] = first; }
    old = code;
  }
  if (n !== size) throw new Error('Damaged data (shrink): the file ends too early.');
  return out;
}

/**
 * Reads one Shannon-Fano tree of "implode": pairs of (bit length, how often) in one byte each.
 * Returns a map from "length and code" to the value.
 */
function readTree(bits, count) {
  const lengths = [];
  for (let bytes = bits.read(8) + 1; bytes > 0; bytes--) {
    const b = bits.read(8);
    for (let repeat = (b >> 4) + 1; repeat > 0; repeat--) lengths.push((b & 15) + 1);
  }
  if (lengths.length !== count) throw new Error('Damaged data (implode).');
  // Codes go from the longest to the shortest, within one length from the highest value down.
  const order = lengths.map((length, value) => ({ length, value }))
    .sort((a, b) => a.length - b.length || a.value - b.value);
  const tree = new Map();
  let code = 0, step = 0, length = 0;
  for (let i = order.length - 1; i >= 0; i--) {
    code += step;
    if (order[i].length !== length) { length = order[i].length; step = 1 << (16 - length); }
    tree.set(length * 65536 + (code >> (16 - length)), order[i].value);
  }
  return tree;
}

function readValue(bits, tree) {
  for (let code = 0, length = 1; length <= 16; length++) {
    code = (code << 1) | bits.read(1);
    const value = tree.get(length * 65536 + code);
    if (value !== undefined) return value;
  }
  throw new Error('Damaged data (implode).');
}

/**
 * Unpacks "implode": single bytes and copies of earlier bytes (4 or 8 KB back), coded with two or
 * three Shannon-Fano trees.
 * @param {Uint8Array} data @param {number} size the unpacked size
 * @param {number} flags the flags of the ZIP entry: bit 1 = 8 KB window, bit 2 = a tree for the bytes
 * @param {boolean} [old] PKZIP 1.01 and 1.02: the shortest copy depends on the window, not on the trees
 */
export function explode(data, size, flags, old = false) {
  const out = new Uint8Array(size);
  const bits = new Bits(data);
  const bigWindow = (flags & 2) !== 0, hasLiterals = (flags & 4) !== 0;
  const literals = hasLiterals ? readTree(bits, 256) : null;
  const lengths = readTree(bits, 64);
  const distances = readTree(bits, 64);
  const lowBits = bigWindow ? 7 : 6;
  const shortest = (old ? bigWindow : hasLiterals) ? 3 : 2;

  for (let n = 0; n < size;) {
    if (bits.read(1)) {
      out[n++] = literals ? readValue(bits, literals) : bits.read(8);
    } else {
      const low = bits.read(lowBits);
      const distance = ((readValue(bits, distances) << lowBits) | low) + 1;
      let length = readValue(bits, lengths);
      if (length === 63) length += bits.read(8);
      length += shortest;
      // Bytes before the start of the file count as zeros (the array is zero-filled).
      for (; length > 0 && n < size; length--, n++) out[n] = n >= distance ? out[n - distance] : 0;
    }
    if (bits.end) throw new Error('Damaged data (implode): the file ends too early.');
  }
  return out;
}
