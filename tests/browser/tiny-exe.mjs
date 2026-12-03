// Builds tiny 32-bit Windows programs for the Boxedwine tests (no compiler needed): a list of calls
// to Windows functions, then a list that repeats for ever.

const BASE = 0x400000, RVA = 0x1000;
const u16 = (...v) => v.flatMap((x) => [x & 255, (x >> 8) & 255]);
const u32 = (...v) => v.flatMap((x) => [x & 255, (x >>> 8) & 255, (x >>> 16) & 255, (x >>> 24) & 255]);
const ascii = (s) => [...Buffer.from(`${s}\0`, 'latin1')];

/**
 * @param {{imports: {[dll:string]: string[]}, data: {[name:string]: Uint8Array|number[]|string|number},
 *   start: Array, loop: Array}} p data: bytes, text or a number of zero bytes. A step is
 *   [function, ...arguments]: numbers, "&name" (address of data) or "*name" (the 32 bits there);
 *   {save: 'name'} as last argument stores the result; {addIfPositive: 'name'} counts results > 0.
 */
export function tinyExe({ imports, data, start, loop }) {
  const CODE = 0x800; // space for the code, the imports and the data follow
  const bytes = new Array(CODE).fill(0);
  const at = {};
  const put = (b) => { const pos = bytes.length; for (const x of b) bytes.push(x); while (bytes.length % 4) bytes.push(0); return pos; };
  const address = (offset) => BASE + RVA + offset;
  for (const [name, value] of Object.entries(data)) {
    at[name] = address(put(typeof value === 'string' ? ascii(value) : typeof value === 'number' ? new Array(value).fill(0) : value));
  }
  const fn = {}, descriptors = [];
  for (const [dll, names] of Object.entries(imports)) {
    const hints = names.map((n) => RVA + put([0, 0, ...ascii(n)]));
    const lookup = put(u32(...hints, 0)), table = put(u32(...hints, 0)), dllName = put(ascii(dll));
    names.forEach((n, i) => { fn[n] = address(table + 4 * i); });
    descriptors.push(...u32(RVA + lookup, 0, 0, RVA + dllName, RVA + table));
  }
  const importTable = put([...descriptors, ...u32(0, 0, 0, 0, 0)]);

  const code = [];
  const step = ([name, ...args]) => {
    const after = typeof args.at(-1) === 'object' ? args.pop() : {};
    for (const a of args.reverse()) {
      if (typeof a === 'number') code.push(0x68, ...u32(a)); // push value
      else if (a[0] === '&') code.push(0x68, ...u32(at[a.slice(1)]));
      else code.push(0xff, 0x35, ...u32(at[a.slice(1)])); // push [address]
    }
    code.push(0xff, 0x15, ...u32(fn[name])); // call [import]
    if (after.save) code.push(0xa3, ...u32(at[after.save])); // mov [address], eax
    // test eax, eax; jle over; inc dword [address]
    if (after.addIfPositive) code.push(0x85, 0xc0, 0x7e, 6, 0xff, 0x05, ...u32(at[after.addIfPositive]));
  };
  start.forEach(step);
  const top = code.length;
  loop.forEach(step);
  code.push(0xe9, ...u32(top - code.length - 5)); // jmp top
  if (code.length > CODE) throw new Error('too much code');
  code.forEach((b, i) => { bytes[i] = b; });

  const size = bytes.length, raw = Math.ceil(size / 512) * 512, image = RVA + Math.ceil(size / 4096) * 4096;
  const directories = new Array(32).fill(0);
  directories[2] = RVA + importTable;
  directories[3] = descriptors.length + 20;
  const head = [
    0x4d, 0x5a, ...new Array(58).fill(0), ...u32(64), 0x50, 0x45, 0, 0,
    ...u16(0x14c, 1), ...u32(0, 0, 0), ...u16(224, 0x10f),
    ...u16(0x10b, 6), ...u32(raw, 0, 0, RVA, RVA, RVA, BASE, 4096, 512), ...u16(4, 0, 0, 0, 4, 0), ...u32(0, image, 512, 0),
    ...u16(2, 0), ...u32(0x100000, 0x1000, 0x100000, 0x1000, 0, 16), ...u32(...directories),
    ...Buffer.from('.text\0\0\0'), ...u32(size, RVA, raw, 512, 0, 0), ...u16(0, 0), ...u32(0xe0000020),
  ];
  const out = new Uint8Array(512 + raw);
  out.set(head);
  out.set(bytes, 512);
  return out;
}

const writeFile = (from, length) => [['SetFilePointer', '*file', 0, 0, 0], ['WriteFile', '*file', `&${from}`, length, '&written', 0]];
const createFile = (name) => ['CreateFileA', `&${name}`, 0x40000000, 3, 0, 2, 0x80, 0, { save: 'file' }];
const FILE = ['CreateFileA', 'SetFilePointer', 'WriteFile', 'Sleep'];

/** Plays a tone for ever. */
export function toneExe() {
  const n = 22050;
  const samples = Array.from({ length: n }, (_, i) => Math.round(12000 * Math.sin(2 * Math.PI * 440 * i / n)));
  const wav = [...Buffer.from('RIFF'), ...u32(36 + n * 2), ...Buffer.from('WAVEfmt '), ...u32(16), ...u16(1, 1), ...u32(n, n * 2), ...u16(2, 16),
    ...Buffer.from('data'), ...u32(n * 2), ...u16(...samples)];
  return tinyExe({ imports: { 'winmm.dll': ['PlaySoundA'], 'kernel32.dll': ['Sleep'] }, data: { wav },
    start: [['PlaySoundA', '&wav', 0, 1 | 4 | 8]], loop: [['Sleep', 50]] });
}

/** Writes to clock.bin every 50 ms: GetTickCount (4 bytes) and the system time (FILETIME, 8 bytes). */
export function clockExe() {
  return tinyExe({ imports: { 'kernel32.dll': [...FILE, 'GetTickCount', 'GetSystemTimeAsFileTime'] },
    data: { name: 'clock.bin', file: 4, written: 4, tick: 4, time: 8 },
    start: [createFile('name')],
    loop: [['Sleep', 50], ['GetTickCount', { save: 'tick' }], ['GetSystemTimeAsFileTime', '&time'], ...writeFile('tick', 12)] });
}

/** Sends a UDP broadcast (port 7000) every 50 ms; net.bin: number of datagrams received from all players. */
export function networkExe() {
  return tinyExe({ imports: { 'kernel32.dll': FILE, 'ws2_32.dll': ['WSAStartup', 'socket', 'bind', 'setsockopt', 'ioctlsocket', 'sendto', 'recvfrom'] },
    data: { name: 'net.bin', file: 4, written: 4, wsa: 512, s: 4, one: u32(1), count: 4, buffer: 64,
      any: [2, 0, 0x1b, 0x58, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], all: [2, 0, 0x1b, 0x58, 255, 255, 255, 255, 0, 0, 0, 0, 0, 0, 0, 0] },
    start: [createFile('name'), ['WSAStartup', 0x202, '&wsa'], ['socket', 2, 2, 17, { save: 's' }], ['setsockopt', '*s', 0xffff, 0x20, '&one', 4],
      ['bind', '*s', '&any', 16], ['ioctlsocket', '*s', 0x8004667e, '&one']],
    loop: [['Sleep', 50], ['sendto', '*s', '&name', 4, 0, '&all', 16],
      ...[1, 2, 3].map(() => ['recvfrom', '*s', '&buffer', 64, 0, 0, 0, { addIfPositive: 'count' }]), ...writeFile('count', 4)] });
}

/** Writes the list of network cards (SIO_GET_INTERFACE_LIST, used by OpenTTD) to cards.bin: result, size, list. */
export function cardsExe() {
  return tinyExe({ imports: { 'kernel32.dll': FILE, 'ws2_32.dll': ['WSAStartup', 'socket', 'WSAIoctl'] },
    data: { name: 'cards.bin', file: 4, written: 4, wsa: 512, s: 4, result: 4, size: 4, list: 1520 },
    start: [createFile('name'), ['WSAStartup', 0x202, '&wsa'], ['socket', 2, 2, 17, { save: 's' }],
      ['WSAIoctl', '*s', 0x4004747f, 0, 0, '&list', 1520, '&size', 0, 0, { save: 'result' }], ...writeFile('result', 1528)],
    loop: [['Sleep', 50]] });
}
