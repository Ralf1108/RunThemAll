// End-to-end encryption of a multiplayer room. The relay only passes data on: everything the
// players send each other (emulator packets, Ethernet frames, lobby messages, player names) is
// sealed with AES-256-GCM in the browser, with keys that never leave the browser.
//
// Two levels of keys:
// - The room key (below) comes from room name and password. It only seals the handshake: hello
//   messages with the player's name and a fresh ECDH public key (P-256), key messages, and the
//   rounds of the safety code.
// - Session keys: every connection makes a new ECDH key pair and a random sending key. Each pair
//   of players derives a shared key by ECDH (mixed with the room secret) and with it sends the
//   other its sending key. All packets, messages and frames are sealed with the sender's sending
//   key. So recorded traffic stays closed even when the password becomes known later (forward
//   secrecy). When a member leaves, everybody makes a new sending key: who left cannot read on.
//
// The relay gets neither name nor password: it sees the room as an ID derived from both.
//
//   nameBits = PBKDF2-SHA256(NAME, "RunThemAll netplay v3", 600 000 rounds)   NAME: the room name
//              with spaces collapsed, in upper case
//   secret   = PBKDF2-SHA256(password, nameBits, 600 000 rounds)   (a password is required)
//   room ID  = HKDF(secret, "room id"), 16 bytes as hex: the room the relay sees
//   key      = HKDF(secret, "packets"): AES-256-GCM, the room key
//   pairSalt = HKDF(secret, "pair salt"), 32 bytes: salt of the ECDH pair keys
//
// Name and password together make the room: a wrong password is simply another (empty) room.
// The relay checks no password and cannot tell whether a guessed name exists; guessing means
// guessing both at once.
//
// Sealed with the room key or a pair key: 12 bytes random nonce, then the ciphertext with its
// 16 byte tag. Sealed with a sending key (packets, messages, frames): the nonce is the sender's
// sequence number, which travels in front anyway (8 bytes), so only the tag is added. A sending
// key belongs to one connection and its counter never starts again, so no nonce repeats. Bound
// to every sealed message (additional data): its kind, sender and receiver, so the relay can
// neither change nor redirect it unnoticed. See docs/multiplayer-encryption.md.

const enc = new TextEncoder();
const ROUNDS = 600000; // OWASP recommendation for PBKDF2-SHA256 (2023); every guess costs the relay twice that
const LABEL = 'RunThemAll netplay v3';
const NONCE = 12;
/** Bytes a message sealed with a random nonce is longer than the plain one. */
export const OVERHEAD = NONCE + 16;

/** The room name as it is compared: printable, spaces collapsed, at most 32 characters. */
export function cleanRoomName(name) {
  return [...name.replace(/[\u0000-\u001f\u007f]/g, '').trim().replace(/\s+/g, ' ')].slice(0, 32).join('').trim();
}

const hex = (bytes) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');

async function pbkdf2(secret, salt) {
  const base = await crypto.subtle.importKey('raw', secret, 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ROUNDS }, base, 256));
}

async function hkdf(bits, info) {
  return crypto.subtle.importKey('raw', bits, 'HKDF', false, ['deriveBits', 'deriveKey'])
    .then((base) => ({ base, params: { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: enc.encode(`${LABEL} ${info}`) } }));
}

async function hkdfBytes(bits, info, length) {
  const { base, params } = await hkdf(bits, info);
  return new Uint8Array(await crypto.subtle.deriveBits(params, base, length * 8));
}

/**
 * Derives what the relay gets (the room ID) and the key of the room.
 * @param {string} name room name as typed
 * @param {string} password required: without it the room name alone would be the key
 * @returns {Promise<{roomId:string, cipher:RoomCipher, pairSalt:Uint8Array}>}
 */
export async function roomSecrets(name, password) {
  if (!crypto?.subtle) throw new Error('Encryption needs a secure page (https or localhost).');
  if (!password) throw new Error('A room needs a password.');
  const nameBits = await pbkdf2(enc.encode(cleanRoomName(name).toUpperCase()), enc.encode(LABEL));
  const secret = await pbkdf2(enc.encode(password), nameBits);
  const roomId = hex(await hkdfBytes(secret, 'room id', 16));
  const { base, params } = await hkdf(secret, 'packets');
  const key = await crypto.subtle.deriveKey(params, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  const pairSalt = await hkdfBytes(secret, 'pair salt', 32);
  return { roomId, cipher: new RoomCipher(key), pairSalt };
}

/**
 * The keys of one connection: an ECDH key pair (the private key cannot be exported) and a
 * random sending key.
 */
export async function sessionKeys() {
  const ecdh = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
  const pub = new Uint8Array(await crypto.subtle.exportKey('raw', ecdh.publicKey));
  return { ecdh, pub, ...await sendingKey() };
}

/** A new random sending key (made again whenever a member leaves the room). */
export async function sendingKey() {
  const sendRaw = crypto.getRandomValues(new Uint8Array(32));
  return { sendRaw, sender: new RoomCipher(await importAesKey(sendRaw)) };
}

export function importAesKey(raw) {
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

/**
 * The key of two players: ECDH of own private and other public key, HKDF with the room's pair
 * salt (so it also needs the password) and both sessions (hex, any order).
 */
export async function pairCipher(privateKey, otherPub, pairSalt, sessionA, sessionB) {
  const pub = await crypto.subtle.importKey('raw', otherPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: pub }, privateKey, 256));
  const base = await crypto.subtle.importKey('raw', shared, 'HKDF', false, ['deriveKey']);
  const info = enc.encode(`${LABEL} pair ${[sessionA, sessionB].sort().join(' ')}`);
  const key = await crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: pairSalt, info }, base,
    { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  return new RoomCipher(key);
}

// Safety code of a room: 12 digits that are the same for all players exactly when they all see
// the same public keys, i.e. when nobody (a relay that knows name and password) has put own keys
// in between. A code computed from the keys alone could be forged: whoever sits in between
// chooses its own keys and can try them until both sides show the same 12 digits (a million
// tries per side are enough). So the code is made in a round, like the short codes of ZRTP:
// for every set of members ("epoch") each player picks a random number, sends everybody its
// hash first (commit), and the number itself (reveal) only when it has the commits of all
// others. The code is the hash of the epoch and all numbers. Somebody in between must fix its
// numbers before it sees the honest ones: one blind try in a million millions per round.

/**
 * The epoch: who is in the round. Hex of SHA-256 over all sessions and public keys.
 * @param {{session:string, pub:Uint8Array}[]} keys own and the other players'
 */
export async function safetyEpoch(keys) {
  const text = keys.map((k) => `${k.session}:${toBase64(k.pub)}`).sort().join(' | ');
  return hex(await crypto.subtle.digest('SHA-256', enc.encode(`${LABEL} epoch ${text}`)));
}

/** The commit of a player: hash of epoch, round, own session and its random number (base64). */
export async function safetyCommit(epoch, round, session, random) {
  return hex(await crypto.subtle.digest('SHA-256', enc.encode(`${LABEL} commit ${epoch} ${round} ${session} ${random}`)));
}

/**
 * The code of a finished round.
 * @param {{session:string, random:string}[]} numbers of all players of the epoch
 */
export async function safetyCode(epoch, round, numbers) {
  const text = numbers.map((n) => `${n.session}:${n.random}`).sort().join(' | ');
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(`${LABEL} code ${epoch} ${round} ${text}`)));
  let n = 0;
  for (let i = 0; i < 5; i++) n = n * 256 + h[i];
  const digits = String(n % 1e12).padStart(12, '0');
  return digits.replace(/(\d{4})(?=\d)/g, '$1 ');
}

/** Additional data of a message: its kind (one letter) and up to two 32 bit numbers or bytes. */
export function context(kind, ...parts) {
  const out = [kind.charCodeAt(0)];
  for (const p of parts) {
    if (typeof p === 'number') out.push(p >>> 24, (p >>> 16) & 255, (p >>> 8) & 255, p & 255);
    else out.push(...p);
  }
  return new Uint8Array(out);
}

/** Channels of a sending key: each has its own sequence numbers. */
export const CONTROL = 1;
export const ETHERNET = 2;

/** Nonce of data sealed with a sending key: the channel and the 8 byte sequence number. */
export function counterNonce(channel, seq8) {
  const iv = new Uint8Array(NONCE);
  iv[0] = channel;
  iv.set(seq8, 4);
  return iv;
}

/** AES-GCM with one key (room key, pair key or sending key). */
export class RoomCipher {
  constructor(key) {
    this.key = key;
  }

  /** @returns {Promise<Uint8Array>} nonce + ciphertext + tag */
  async seal(plain, additional) {
    const iv = crypto.getRandomValues(new Uint8Array(NONCE));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: additional }, this.key, plain));
    const out = new Uint8Array(NONCE + ct.length);
    out.set(iv);
    out.set(ct, NONCE);
    return out;
  }

  /** @returns {Promise<Uint8Array>} the plain data; rejects when the message was changed or has another key */
  async open(sealed, additional) {
    if (sealed.length < OVERHEAD) throw new Error('too short');
    const iv = sealed.subarray(0, NONCE);
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: additional }, this.key, sealed.subarray(NONCE)));
  }

  /**
   * Seals with a given nonce (counterNonce). Only for sending keys: their counter never repeats.
   * @returns {Promise<Uint8Array>} ciphertext + tag
   */
  async sealAt(iv, plain, additional) {
    return new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: additional }, this.key, plain));
  }

  async openAt(iv, sealed, additional) {
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: additional }, this.key, sealed));
  }
}

/** Base64 of bytes (messages travel inside the relay's JSON). */
export function toBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function fromBase64(text) {
  const s = atob(text);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
