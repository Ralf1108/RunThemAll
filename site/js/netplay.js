// Netplay: the browser side of the relay BlindSwitch (Go). One WebSocket per player carries
// the room handshake (JSON text messages) and the network packets of the emulator (binary
// messages: 4 bytes peer ID, big endian, then the packet). Protocol: SPECIFICATION.md of the relay
// BlindSwitch (https://github.com/Ralf1108/Blindswitch);
// encryption: docs/multiplayer-encryption.md.
// With a room cipher (netcrypt.js) packets, messages and player names are end-to-end encrypted
// with session keys (ECDH, forward secrecy): the relay only sees sealed bytes.
//
// Direct links: BlindSwitchClient (js/blindswitch/, https://github.com/Ralf1108/BlindSwitchClient)
// sits on top of this WebSocket. Where the network allows it, two players talk over a WebRTC data
// channel (same WiFi, or across the internet with STUN) and the relay only keeps them in the room.
// Everything is sealed before it goes on either way, so the end-to-end encryption does not change.
// The files in js/blindswitch/ are copies: change them in BlindSwitchClient, not here.

import { connect as linkUp } from './blindswitch/connect.js';
import {
  CONTROL, RoomCipher, context, counterNonce, fromBase64, importAesKey, pairCipher, safetyCode, safetyCommit, safetyEpoch,
  sendingKey, sessionKeys, toBase64,
} from './netcrypt.js';

const enc = new TextEncoder();
const dec = new TextDecoder();
/** Handshake messages start with receiver (4 bytes), session (8) and sequence number (8). */
const SEALED_HEAD = 20;
/** Data sealed with a sending key starts with its sequence number; the top bit: for one member only. */
const DIRECT = 1n << 63n;
const SEQ_HEAD = 8;
/**
 * Sign of life over the relay: the relay closes a room after 15 minutes without traffic, also
 * while all players talk over direct links. Receivers drop it.
 */
const ALIVE = '.';
const ALIVE_MS = 240000;
export const hexOf = (bytes) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
const fromHex = (hex) => Uint8Array.from(hex.match(/../g) ?? [], (h) => parseInt(h, 16));

/**
 * @typedef {object} Member
 * @property {number} peer
 * @property {string} name
 * @property {boolean} host
 */

/** Turns "relay.example.org", "wss://relay.example.org/" or "ws://localhost:8090" into the control URL. */
export function controlUrl(relay) {
  let base = relay.trim().replace(/\/+$/, '');
  if (!/^wss?:\/\//i.test(base)) base = (/^(localhost|127\.|\[::1\])/.test(base) ? 'ws://' : 'wss://') + base.replace(/^https?:\/\//i, '');
  return `${base}/v1`;
}

/**
 * The Ethernet port of a player for PC emulators (v86): one WebSocket, one frame per message.
 * The token of the player goes as WebSocket subprotocol (ethernetProtocol), not into the URL,
 * so it does not show up in the access log of a proxy.
 */
export function ethernetUrl(relay) {
  return `${controlUrl(relay)}/eth`;
}

export const ethernetProtocol = (token) => `blindswitch.${token}`;

/**
 * Proof of work before a new room is made (the relay asks for it with a "proof" message when the
 * room does not exist yet; SPECIFICATION.md of BlindSwitch): the number n whose
 * SHA-256 hash with the relay's challenge (16 bytes, then n as 8 bytes big endian) starts with
 * `bits` zero bits. About 2^bits hashes: 18 take a computer about a second, a phone a few; a busy
 * relay asks for up to 3 bits more.
 * @param {string} challengeHex
 * @param {number} bits
 * @param {() => boolean} [stop] gives up (returns 0) when true, e.g. the connection is closed
 * @returns {Promise<number>}
 */
export async function solveProofOfWork(challengeHex, bits, stop = () => false) {
  const challenge = fromHex(challengeHex);
  if (!bits || challenge.length !== 16) return 0;
  const BATCH = 1024; // hashes at once: Web Crypto is fast in parallel, slow one by one
  for (let start = 0; ; start += BATCH) {
    if (stop()) return 0;
    const jobs = [];
    for (let n = start; n < start + BATCH; n++) {
      const buf = new Uint8Array(24);
      buf.set(challenge);
      const view = new DataView(buf.buffer);
      view.setUint32(16, Math.floor(n / 2 ** 32));
      view.setUint32(20, n >>> 0);
      jobs.push(crypto.subtle.digest('SHA-256', buf));
    }
    const sums = await Promise.all(jobs);
    for (let i = 0; i < sums.length; i++) {
      if (leadingZeroBits(new Uint8Array(sums[i])) >= bits) return start + i;
    }
  }
}

function leadingZeroBits(bytes) {
  let n = 0;
  for (const b of bytes) {
    if (b === 0) { n += 8; continue; }
    return n + Math.clz32(b) - 24;
  }
  return n;
}

/**
 * A player in a room. Events: "members" (detail: Member[]), "packet" (detail: {from, data}),
 * "message" (detail: {from, data}), "close" (detail: reason text, see also closeCode), "proof"
 * (detail: bits of the proof of work for a new room) and "again" (detail: home ID of a player who
 * lost the connection and is back, 0: this page).
 *
 * The relay gives a new peer ID, and perhaps another number, to who comes back after a lost
 * connection (open with secure.again). Running games know the old ones. So every player keeps the
 * first peer ID as "home" ID and its number; after coming back it tells the others ("was" message,
 * end-to-end encrypted). Games that address players by ID use home IDs (homeOf, peerOf).
 */
export class NetplayClient extends EventTarget {
  constructor() {
    super();
    this.ws = null;
    /** The connection of BlindSwitchClient: direct links where possible, this.ws otherwise. */
    this.link = null;
    /** false: everything via the relay, no direct links (the others do not learn the IP address). */
    this.direct = true;
    this.relay = '';
    this.room = '';
    this.peer = 0;
    this.host = 0;
    this.token = '';
    this.num = 0; // number in the room (1, 2, …): addresses in virtual networks
    this.home = 0; // own first peer ID in this room
    this.homeNum = 0;
    /** What members who came back said: peer -> {home, num}. */
    this.claims = new Map();
    this.closeCode = ''; // code of the relay's last bye ('' when the connection just broke)
    /** @type {Member[]} */
    this.members = [];
    this.relayMembers = [];
    this.sent = 0;
    this.received = 0;
    /** @type {import('./netcrypt.js').RoomCipher|null} room key: seals the handshake */
    this.cipher = null;
    this.pairSalt = null;
    this.name = '';
    /** Own keys of this connection (sessionKeys in netcrypt.js). */
    this.keys = null;
    /** What we know of the other members: peer -> Sender (see receiveHello). */
    this.senders = new Map();
    this.session = new Uint8Array(8); // own session, new for every connection (reset)
    this.sessionHex = '';
    this.seq = 0;
    this.ethSeq = 0n;
    /** Safety code of the room (encrypted rooms), see netcrypt.js. */
    this.safetyCode = '';
    // Sealing runs in parallel, sending keeps the order; received data is handled in order.
    this.tx = Promise.resolve();
    this.rx = Promise.resolve();
    /** The round of the safety code that runs now, and commits that came early (see startRound). */
    this.sas = null;
    this.sasPending = new Map();
    this.sasChain = Promise.resolve();
    this.sasTimer = 0;
    this.rekeying = Promise.resolve();
    this.bye = ''; // why the relay closes the connection, in its words
    this.rejected = 0; // data that could not be opened (other key or changed on the way)
    this.replayed = 0; // opened, but sent again, too old or from an unknown session
    this.reset();
  }

  get encrypted() { return Boolean(this.cipher); }

  get connected() { return this.ws?.readyState === WebSocket.OPEN && this.peer !== 0; }
  get isHost() { return this.peer !== 0 && this.peer === this.host; }

  /**
   * Connects and enters a room (the first one in makes it).
   * @param {string} relay
   * @param {{type:'enter', room:string, name?:string}} hello the room is made when nobody is in it
   * @param {{cipher?:import('./netcrypt.js').RoomCipher, pairSalt?:Uint8Array, room?:string, name?:string}} [secure]
   *   encrypted room (roomSecrets in netcrypt.js): hello carries only the room ID; the room name
   *   and the player name stay in the browser
   *   secure.again: the connection was lost, this player comes back (keeps home ID and number)
   */
  async open(relay, hello, secure = {}) {
    this.close();
    if (!secure.again) {
      this.home = 0;
      this.claims.clear();
    }
    this.cipher = secure.cipher ?? null;
    this.pairSalt = secure.pairSalt ?? null;
    this.name = secure.name ?? hello.name ?? '';
    this.keys = this.cipher ? await sessionKeys() : null;
    // The counters start with the keys and only there: a number is never used twice with one key.
    this.seq = 0;
    this.ethSeq = 0n; // Ethernet port (pc-net.js)
    return new Promise((resolve, reject) => {
      let ws;
      let settled = false;
      const fail = (message) => {
        if (settled) return;
        settled = true;
        reject(new Error(message));
      };
      // Up to 2 minutes for the first answer: a relay that sleeps while nobody uses it (cold start
      // of a cloud container) needs up to 90 s to wake up.
      let timer = 0;
      const gone = () => this.ws !== ws || ws.readyState !== WebSocket.OPEN;

      // The relay side, with the interface of relay.js in BlindSwitchClient (send, sendBin, close,
      // peer, host, members, callbacks joined, members, msg, bin, closed). Own code instead of
      // relay.js: it keeps the wire format of RunThemAll, the player's token for the Ethernet port
      // (pc-net.js), the proof of work with Web Crypto and the relay's reasons for closing.
      const relayLink = (o) => {
        ws = new WebSocket(controlUrl(relay)); // throws on an invalid address (caught below)
        ws.binaryType = 'arraybuffer';
        this.ws = ws;
        this.relay = relay;
        let lastOut = Date.now();
        const r = {
          peer: 0, host: 0, num: 0, members: [], sent: 0, received: 0, token: '', room: '', joinedMsg: null,
          send(data, to) {
            if (gone()) return;
            lastOut = Date.now();
            ws.send(JSON.stringify({ type: 'msg', to: to || 0, data }));
          },
          sendBin(bytes, to) {
            if (gone()) return;
            const buf = new Uint8Array(4 + bytes.byteLength);
            new DataView(buf.buffer).setUint32(0, to || 0);
            buf.set(bytes, 4);
            lastOut = Date.now();
            ws.send(buf);
          },
          close() {
            clearInterval(alive);
            if (ws.readyState > WebSocket.OPEN) return;
            try { ws.send(JSON.stringify({ type: 'leave' })); } catch { /* closing anyway */ }
            ws.close();
          },
        };
        // Sign of life (see ALIVE): only while others are in the room and nothing else went via the relay.
        const alive = setInterval(() => {
          if (gone() || !r.peer || Date.now() - lastOut < ALIVE_MS) return;
          if (r.members.some((m) => m.peer !== r.peer)) r.send(ALIVE, 0);
        }, 60000);
        const ask = (extra) => { if (!gone()) ws.send(JSON.stringify({ ...hello, ...extra })); };
        timer = setTimeout(() => { fail('The relay did not answer within 2 minutes.'); ws.close(); }, 120000);
        ws.onerror = () => fail(`Cannot reach the relay ${relay}.`);
        ws.onclose = () => {
          clearTimeout(timer);
          clearInterval(alive);
          fail(this.bye || `Cannot reach the relay ${relay}.`);
          o.closed?.({ code: this.byeCode || 'lost', message: this.bye || 'The connection to the relay was closed.' });
        };
        ws.onmessage = (e) => {
          if (typeof e.data !== 'string') {
            if (e.data.byteLength < 4) return;
            // A copy with its own buffer: js-dos hands the buffer on to its worker.
            o.bin?.(new DataView(e.data).getUint32(0), new Uint8Array(e.data, 4).slice());
            return;
          }
          let msg;
          try { msg = JSON.parse(e.data); } catch { return; }
          if (msg.type === 'welcome') {
            clearTimeout(timer);
            timer = setTimeout(() => { fail('The relay did not answer.'); ws.close(); }, 60000);
            ask({});
          } else if (msg.type === 'proof') {
            // Event "proof" (detail: bits): the page can say that a busy relay takes longer.
            this.dispatchEvent(new CustomEvent('proof', { detail: Number(msg.bits) || 0 }));
            solveProofOfWork(String(msg.challenge ?? ''), Number(msg.bits) || 0, gone).then((pow) => ask({ pow }));
          } else if (msg.type === 'bye') {
            this.bye = String(msg.message ?? '').slice(0, 200);
            this.byeCode = String(msg.code ?? '').slice(0, 20);
          } else if (msg.type === 'error') {
            clearTimeout(timer);
            fail(msg.message || msg.code);
          } else if (msg.type === 'joined') {
            clearTimeout(timer);
            Object.assign(r, { peer: msg.peer, host: msg.host, num: msg.num ?? 0, token: msg.token, room: msg.room, joinedMsg: msg });
            o.joined?.(r);
          } else if (msg.type === 'members') {
            r.members = msg.members ?? [];
            r.host = msg.host;
            o.members?.(r.members, r.host);
          } else if (msg.type === 'msg') {
            if (msg.data !== ALIVE) o.msg?.(msg.from, msg.data);
          }
        };
        return r;
      };

      let r = null;
      try {
        this.link = linkUp({
          url: relay,
          direct: this.direct,
          connect: (o) => (r = relayLink(o)),
          joined: () => {
            Object.assign(this, { room: secure.room ?? r.room, peer: r.peer, host: r.host, token: r.token, num: r.num });
            const back = this.home !== 0;
            if (!back) Object.assign(this, { home: r.peer, homeNum: this.num });
            settled = true;
            if (back) this.dispatchEvent(new CustomEvent('again', { detail: 0 }));
            resolve(r.joinedMsg);
          },
          members: (list, host) => { if (this.ws === ws) this.receiveMembers(list, host); },
          msg: (from, data) => { if (this.ws === ws) this.receiveFromLink(from, data); },
          bin: (from, bytes) => { if (this.ws === ws) this.receivePacket(from, bytes); },
          closed: () => {
            if (this.ws !== ws) return;
            const was = this.room;
            const why = this.bye || 'The connection to the relay was closed.';
            this.closeCode = this.byeCode;
            this.reset();
            if (was) this.dispatchEvent(new CustomEvent('close', { detail: why }));
          },
        });
      } catch (err) {
        this.ws = null;
        reject(new Error(`Invalid relay address: ${err.message}`));
      }
    });
  }

  /** The members as the relay lists them (control socket). */
  receiveMembers(list, host) {
    const before = new Set(this.relayMembers.map((m) => m.peer));
    this.relayMembers = list;
    this.host = host;
    for (const peer of this.claims.keys()) if (!this.relayMembers.some((m) => m.peer === peer)) this.claims.delete(peer);
    if (this.cipher) {
      const ws = this.ws;
      const now = new Set(this.relayMembers.map((m) => m.peer));
      // A session that left never counts again on this connection: the relay cannot list
      // it as a member once more and play its recorded hello, key and data back to us.
      for (const [peer, s] of this.senders) {
        if (now.has(peer)) continue;
        this.gone.add(s.session);
        this.senders.delete(peer);
      }
      for (const [peer, s] of this.senders) this.offerKey(peer, s);
      // Somebody left: a new sending key, so that who left cannot read on (rekey).
      if ([...before].some((peer) => !now.has(peer))) this.rekey(ws);
      // Somebody new: introduce ourselves (name, session, public key, see sendHello).
      if (this.relayMembers.some((m) => !before.has(m.peer))) this.sendHello();
    }
    this.updateMembers();
    this.tellHome();
  }

  /** A JSON message, via the relay or a direct link. */
  receiveFromLink(from, data) {
    if (!this.cipher) {
      this.receiveMessage(from, data);
      return;
    }
    // "R…": sealed with the room key (handshake), "S…": with the sender's sending key.
    if (typeof data !== 'string' || !/^[RS]/.test(data)) return;
    let sealed;
    try { sealed = fromBase64(data.slice(1)); } catch { return; }
    const ws = this.ws;
    if (data[0] === 'R') this.inOrder(ws, () => this.openHandshake(from, sealed));
    else {
      this.inOrder(ws, () => this.openFromSender(from, 'm', sealed, (plain) => {
        let msg;
        try { msg = JSON.parse(dec.decode(plain)); } catch { return; }
        this.receiveMessage(from, msg);
      }));
    }
  }

  /** A packet (binary), via the relay or a direct link. */
  receivePacket(from, data) {
    this.received += data.byteLength;
    if (!this.cipher) {
      this.dispatchEvent(new CustomEvent('packet', { detail: { from, data } }));
      return;
    }
    this.inOrder(this.ws, () => this.openFromSender(from, 'p', data, (plain) => {
      this.dispatchEvent(new CustomEvent('packet', { detail: { from, data: plain } }));
    }));
  }

  /** True when the data of this member goes over a direct link (WebRTC), not the relay. */
  isDirect(peer) { return Boolean(this.link?.direct(peer)); }

  /** True when that direct link stays inside the local network (same WiFi). */
  isLan(peer) { return Boolean(this.link?.lan(peer)); }

  /** The other members by the way their data takes: {direct, relay, lan} (lan: direct and in the local network). */
  paths() {
    return this.link?.paths() ?? { direct: 0, relay: 0, lan: 0 };
  }

  /** Troubleshooting: why the link to a member is where it is (BlindSwitchClient info()). */
  linkInfo(peer) {
    return this.link?.info(peer) ?? Promise.resolve({ state: 'relay', why: 'not connected' });
  }

  /** Sends a packet to one member (0: to everybody else). */
  sendPacket(to, data) {
    if (!this.connected) return false;
    this.sent += data.byteLength;
    // A copy: a direct link that is just switching over holds packets back for a moment.
    if (!this.cipher) this.link.sendBin(data.slice(), to);
    else this.sendData('p', to, data, (link, sealed) => link.sendBin(sealed, to));
    return true;
  }

  /** Sends a small JSON message to one member (0: everybody else). */
  sendMessage(to, data) {
    if (!this.connected) return;
    if (!this.cipher) this.link.send(data, to);
    else this.sendData('m', to, enc.encode(JSON.stringify(data)), (link, sealed) => link.send(`S${toBase64(sealed)}`, to));
  }

  receiveMessage(from, data) {
    if (data?.netplay === 'was') this.receiveHome(from, data);
    else this.dispatchEvent(new CustomEvent('message', { detail: { from, data } }));
  }

  // --- players who come back after a lost connection (see the class comment) ---

  /** The home ID of a member (its first peer ID). */
  homeOf(peer) {
    return peer === this.peer ? this.home : this.claims.get(peer)?.home ?? peer;
  }

  /** The member with a home ID now; the ID itself when nobody came back with it. */
  peerOf(home) {
    if (home === this.home) return this.peer;
    for (const [peer, c] of this.claims) if (c.home === home) return peer;
    return home;
  }

  /** Tells the others who we were; again for everybody who comes later. */
  tellHome(to = 0) {
    if (this.home && this.home !== this.peer) this.sendMessage(to, { netplay: 'was', home: this.home, num: this.homeNum });
  }

  receiveHome(from, data) {
    const home = Number(data.home) || 0, num = Number(data.num) || 0;
    if (!Number.isInteger(home) || home <= 0 || !Number.isInteger(num) || num < 1 || num > 250) return;
    if (this.claims.has(from) || home === this.home || home === from) return;
    for (const c of this.claims.values()) if (c.home === home) return; // somebody else is this player
    this.claims.set(from, { home, num });
    this.updateMembers();
    this.dispatchEvent(new CustomEvent('again', { detail: home }));
  }

  /**
   * The numbers of the members: players who came back get their old one, unless somebody else
   * got it meanwhile. Their old connection may still be listed for a while.
   */
  numbers() {
    const claimOf = (peer) => (peer === this.peer
      ? (this.home !== this.peer ? { home: this.home, num: this.homeNum } : undefined) : this.claims.get(peer));
    const homes = new Set(this.relayMembers.map((m) => claimOf(m.peer)?.home).filter(Boolean));
    const out = new Map(), used = new Set();
    const give = (m, num) => {
      let n = num;
      for (let i = 1; used.has(n); i++) n = i;
      used.add(n);
      out.set(m.peer, n);
    };
    const list = this.relayMembers;
    for (const m of list) if (!claimOf(m.peer) && !homes.has(m.peer)) give(m, m.num);
    for (const m of list) if (claimOf(m.peer)) give(m, used.has(claimOf(m.peer).num) ? m.num : claimOf(m.peer).num);
    for (const m of list) if (!out.has(m.peer)) give(m, m.num); // old connections
    return out;
  }

  /** Handshake messages are sealed with the room key (kind "h"). */
  sendHandshake(to, data) {
    if (!this.connected) return;
    const ws = this.ws;
    const body = enc.encode(JSON.stringify(data));
    const full = new Uint8Array(SEALED_HEAD + body.length);
    const view = new DataView(full.buffer);
    view.setUint32(0, to);
    full.set(this.session, 4);
    view.setBigUint64(12, BigInt(++this.seq));
    full.set(body, SEALED_HEAD);
    this.inTurn(ws, this.cipher.seal(full, context('h', this.peer)), (link, sealed) => link.send(`R${toBase64(sealed)}`, to));
  }

  /** The members with their own names (encrypted rooms: from their hello messages). */
  updateMembers() {
    const nums = this.numbers();
    this.num = nums.get(this.peer) ?? this.num;
    this.members = this.relayMembers.map((m) => ({ ...m, num: nums.get(m.peer), home: this.homeOf(m.peer) }));
    if (this.cipher) this.members = this.members.map((m) => ({
      ...m, name: m.peer === this.peer ? this.name || 'Player' : this.senders.get(m.peer)?.name ?? `Player ${m.num ?? ''}`.trim(),
    }));
    this.dispatchEvent(new CustomEvent('members', { detail: this.members }));
    if (this.cipher) this.updateSafetyCode();
  }

  // Safety code (netcrypt.js): one round of commit and reveal for every set of members.

  /** Runs one step of the safety code after the other (rounds must not overlap). */
  sasNext(job) {
    const ws = this.ws;
    this.sasChain = this.sasChain.then(() => (this.ws === ws ? job(ws) : undefined)).catch(() => {});
  }

  updateSafetyCode() {
    this.sasNext(async (ws) => {
      // Everybody we gave our sending key to (and whose data we take) is in the round: nobody
      // can hold our key without being part of the code the players compare.
      const keys = [{ session: this.sessionHex, pub: this.keys.pub }];
      for (const s of this.senders.values()) if (s.keyed || s.ready) keys.push({ session: s.session, pub: s.pub });
      if (keys.length < 2) {
        this.sas = null;
        clearTimeout(this.sasTimer);
        this.showSafetyCode('');
        return;
      }
      const epoch = await safetyEpoch(keys);
      if (this.ws !== ws || this.sas?.epoch === epoch) return;
      await this.startRound(ws, epoch, 1, keys.slice(1).map((k) => k.session));
    });
  }

  showSafetyCode(code) {
    if (code === this.safetyCode) return;
    this.safetyCode = code;
    this.dispatchEvent(new CustomEvent('members', { detail: this.members }));
  }

  /**
   * A new round for the members of `epoch`: a fresh random number, its commit to everybody.
   * Commits that arrived before we knew the epoch count; a round somebody else already started
   * with a higher number is taken over. A round that does not finish in 5 s starts again.
   */
  async startRound(ws, epoch, round, others) {
    clearTimeout(this.sasTimer);
    for (const key of this.sasPending.keys()) {
      const [e, r] = key.split('/');
      if (e === epoch) round = Math.max(round, Number(r));
    }
    const early = this.sasPending.get(`${epoch}/${round}`) ?? new Map();
    for (const key of [...this.sasPending.keys()]) if (key.startsWith(`${epoch}/`)) this.sasPending.delete(key);
    const sas = { epoch, round, random: toBase64(crypto.getRandomValues(new Uint8Array(16))), others: new Set(others), commits: new Map(), reveals: new Map(), revealed: false };
    for (const [session, c] of early) if (sas.others.has(session)) sas.commits.set(session, c);
    this.sas = sas;
    this.showSafetyCode('');
    const c = await safetyCommit(epoch, round, this.sessionHex, sas.random);
    if (this.ws !== ws || this.sas !== sas) return;
    this.sendHandshake(0, { netplay: 'commit', epoch, round, c });
    if (round < 4) {
      this.sasTimer = setTimeout(() => this.sasNext((w) => (this.sas === sas && !this.safetyCode ? this.startRound(w, epoch, round + 1, others) : undefined)), 5000);
    }
    await this.safetyStep(ws);
  }

  /** Reveals our number once all commits are there; shows the code once all numbers are there. */
  async safetyStep(ws) {
    const sas = this.sas;
    if (!sas) return;
    const all = (map) => [...sas.others].every((session) => map.has(session));
    if (!sas.revealed && all(sas.commits)) {
      sas.revealed = true;
      this.sendHandshake(0, { netplay: 'reveal', epoch: sas.epoch, round: sas.round, random: sas.random });
    }
    if (!sas.revealed || !all(sas.reveals) || this.safetyCode) return;
    const numbers = [{ session: this.sessionHex, random: sas.random }, ...[...sas.reveals].map(([session, random]) => ({ session, random }))];
    const code = await safetyCode(sas.epoch, sas.round, numbers);
    if (this.ws !== ws || this.sas !== sas) return;
    clearTimeout(this.sasTimer);
    this.showSafetyCode(code);
  }

  /** The commit of a member: the first one of a round counts, nobody can change it afterwards. */
  receiveCommit(session, data) {
    const epoch = String(data.epoch ?? ''), round = Number(data.round), c = String(data.c ?? '');
    if (!/^[0-9a-f]{64}$/.test(epoch) || !/^[0-9a-f]{64}$/.test(c) || !(round >= 1 && round <= 8)) return;
    this.sasNext(async (ws) => {
      const sas = this.sas;
      if (sas?.epoch === epoch && round === sas.round) {
        if (!sas.others.has(session) || sas.commits.has(session)) return;
        sas.commits.set(session, c);
        await this.safetyStep(ws);
        return;
      }
      if (sas?.epoch === epoch && round < sas.round) return; // an older round: its sender follows ours
      // A round or an epoch we are not in yet: keep the commit for startRound.
      const key = `${epoch}/${round}`;
      if (!this.sasPending.has(key)) {
        if (this.sasPending.size >= 32) this.sasPending.delete(this.sasPending.keys().next().value);
        this.sasPending.set(key, new Map());
      }
      const early = this.sasPending.get(key);
      if (early.size < 16 && !early.has(session)) early.set(session, c);
      if (sas?.epoch === epoch) await this.startRound(ws, epoch, round, [...sas.others]);
    });
  }

  receiveReveal(session, data) {
    const random = String(data.random ?? '').slice(0, 64);
    this.sasNext(async (ws) => {
      const sas = this.sas;
      if (!sas || data.epoch !== sas.epoch || Number(data.round) !== sas.round) return;
      if (!sas.others.has(session) || !sas.commits.has(session) || sas.reveals.has(session)) return;
      if (await safetyCommit(sas.epoch, sas.round, session, random) !== sas.commits.get(session)) return; // not the number it committed to
      if (this.sas !== sas) return;
      sas.reveals.set(session, random);
      await this.safetyStep(ws);
    });
  }

  // Handshake and replay protection (encrypted rooms).
  //
  // Every connection has a random session and counts what it sends (sequence numbers). A
  // receiver takes data only from a sender whose session is live and with a higher number than
  // the last. Handshake messages (room key): [4 bytes receiver][8 bytes session][8 bytes
  // sequence number][JSON]. Packets and messages (sending key): [8 bytes sequence number, top
  // bit set when for one member only][sealed], the number is the nonce.
  //
  // Hello {netplay:'hello', name, pub, know:[sessions]} (room key) introduces a player with its
  // ECDH public key. A sender is live once its hello lists the receiver's own fresh session, so
  // a recording of an older session never counts. Everybody sends a hello when somebody new joins
  // and when it learns a new session. With the other's public key each side derives the pair key
  // and sends {netplay:'key', box} (room key outside, pair key inside): its sending key. Data of
  // a sender counts once it is live and its sending key is there ("ready"). When a member leaves,
  // everybody sends a new sending key the same way (rekey); {netplay:'key?'} asks for it again
  // when data of a sender does not open any more (its key message got lost).

  sendHello(to = 0) {
    const know = [...this.senders.values()].map((s) => s.session);
    this.sendHandshake(to, { netplay: 'hello', name: this.name, pub: toBase64(this.keys.pub), know });
  }

  /**
   * Our sending key goes only to a member the relay lists in the room whose hello knows our
   * session (live): never to a session that only sent a hello. Otherwise a relay that knows the
   * password could invent a member that never shows up, collect our key and read along while the
   * players see the same safety code.
   */
  offerKey(peer, s) {
    if (s.keyed || !s.live || !s.pair || !this.relayMembers.some((m) => m.peer === peer)) return;
    s.keyed = true;
    this.sendKey(peer, s);
    this.updateSafetyCode();
  }

  /** True at most every 3 s per peer and kind: repairs of lost handshake messages are rare. */
  allowRepair(peer, what) {
    const key = `${peer} ${what}`;
    if (Date.now() - (this.askedAt.get(key) ?? 0) < 3000) return false;
    if (this.askedAt.size > 256) this.askedAt.clear();
    this.askedAt.set(key, Date.now());
    return true;
  }

  /** Asks a member to send something again that got lost ("hello?" or "key?"). */
  askAgain(peer, what) {
    if (this.allowRepair(peer, what)) this.sendHandshake(peer, { netplay: what });
  }

  /** Our hello to one member that does not know our session (its hello or ours got lost). */
  helloAgain(peer) {
    if (this.allowRepair(peer, 'hello')) this.sendHello(peer);
  }

  /**
   * Sends what `sealed` resolves to, in the order of the calls (sealing itself runs in parallel).
   * send(link, sealed) hands it to the connection (direct link or relay).
   */
  inTurn(ws, sealed, send) {
    const link = this.link;
    this.tx = this.tx.then(() => sealed).then((s) => {
      if (this.ws === ws && ws.readyState === WebSocket.OPEN) send(link, s);
    }).catch(() => {});
  }

  /** Seals data with the sending key: [sequence number][ciphertext + tag]. */
  sendData(kind, to, data, send) {
    const head = new Uint8Array(SEQ_HEAD);
    new DataView(head.buffer).setBigUint64(0, BigInt(++this.seq) | (to ? DIRECT : 0n));
    const sealed = this.keys.sender.sealAt(counterNonce(CONTROL, head), data, context(kind, this.peer, to)).then((ct) => {
      const out = new Uint8Array(SEQ_HEAD + ct.length);
      out.set(head);
      out.set(ct, SEQ_HEAD);
      return out;
    });
    this.inTurn(this.ws, sealed, send);
  }

  /** Our sending key for one member, sealed with the pair key: only its session can open it. */
  async sendKey(peer, s) {
    const ws = this.ws;
    let raw, box;
    do { // a rekey in the meantime: seal the new one
      raw = this.keys.sendRaw;
      box = await s.pair.seal(raw, context('k', fromHex(this.sessionHex), fromHex(s.session)));
      if (this.ws !== ws || this.senders.get(peer) !== s) return;
    } while (raw !== this.keys.sendRaw);
    this.sendHandshake(peer, { netplay: 'key', box: toBase64(box) });
  }

  /**
   * A new sending key for the members that are left. The key messages go out before anything
   * sealed with the new key (same socket, same order).
   */
  rekey(ws) {
    this.rekeying = this.rekeying.then(async () => {
      if (this.ws !== ws) return;
      const fresh = await sendingKey();
      const targets = [...this.senders].filter(([, s]) => s.keyed);
      const boxes = await Promise.all(targets.map(([, s]) => s.pair.seal(fresh.sendRaw, context('k', fromHex(this.sessionHex), fromHex(s.session)))));
      if (this.ws !== ws) return;
      Object.assign(this.keys, fresh);
      targets.forEach(([peer, s], i) => {
        if (this.senders.get(peer) === s) this.sendHandshake(peer, { netplay: 'key', box: toBase64(boxes[i]) });
      });
      // Members that came while we sealed: sendKey notices the new key by itself, or already sent the old one.
      for (const [peer, s] of this.senders) if (s.keyed && !targets.some(([, t]) => t === s)) this.sendKey(peer, s);
    }).catch(() => {});
  }

  /** Handles received data one after the other (keys arrive before the data sealed with them). */
  inOrder(ws, job) {
    this.rx = this.rx.then(() => (this.ws === ws ? job() : undefined)).catch(() => { this.rejected++; });
  }

  /** Opens sealed data; returns {to, session, seq, body} or null when it is not for us. */
  async unseal(cipher, kind, from, sealed) {
    const plain = await cipher.open(sealed, context(kind, from));
    if (plain.length < SEALED_HEAD) return null;
    const view = new DataView(plain.buffer, plain.byteOffset);
    const to = view.getUint32(0);
    if (to !== 0 && to !== this.peer) return null; // meant for somebody else
    return { session: hexOf(plain.subarray(4, 12)), seq: view.getBigUint64(12), body: plain.slice(SEALED_HEAD) };
  }

  async openFromSender(from, kind, sealed, deliver) {
    const s = this.senders.get(from);
    if (!s?.ready) {
      this.replayed++;
      // Data from a member we cannot read: its hello or its key message got lost (the relay drops
      // data over its limits). Ask for what is missing instead of dropping its data for ever.
      if (this.relayMembers.some((m) => m.peer === from)) {
        if (!s) this.askAgain(from, 'hello?');
        else if (!s.live) this.helloAgain(from);
        else if (!s.cipher) this.askAgain(from, 'key?');
      }
      return;
    }
    if (sealed.length < SEQ_HEAD + 16) return;
    const head = sealed.subarray(0, SEQ_HEAD);
    const number = new DataView(sealed.buffer, sealed.byteOffset).getBigUint64(0);
    let plain;
    try {
      plain = await s.cipher.openAt(counterNonce(CONTROL, head), sealed.subarray(SEQ_HEAD), context(kind, from, number & DIRECT ? this.peer : 0));
    } catch {
      this.rejected++;
      // Many in a row: we probably missed a new sending key. Ask for it, not more often than every 3 s.
      if (++s.fails >= 8) this.askAgain(from, 'key?');
      return;
    }
    s.fails = 0;
    if (this.accept(from, s.session, number & ~DIRECT, 'seq')) deliver(plain);
  }

  async openHandshake(from, sealed) {
    const u = await this.unseal(this.cipher, 'h', from, sealed);
    if (!u) return;
    let data;
    try { data = JSON.parse(dec.decode(u.body)); } catch { return; }
    if (data?.netplay === 'hello') await this.receiveHello(from, u.session, u.seq, data);
    else if (data?.netplay === 'key') await this.receiveKey(from, u.session, u.seq, data);
    else if (data?.netplay === 'commit') this.receiveCommit(u.session, data);
    else if (data?.netplay === 'reveal') this.receiveReveal(u.session, data);
    else if (data?.netplay === 'key?' || data?.netplay === 'hello?') {
      const s = this.senders.get(from);
      if (!s || s.session !== u.session || u.seq <= s.seq || Date.now() - s.answered < 2000) {
        // Somebody we have no hello of asks: it does not know us either. Our hello, once in a while.
        if (!s && data.netplay === 'hello?' && this.relayMembers.some((m) => m.peer === from)) this.helloAgain(from);
        return;
      }
      s.seq = u.seq;
      s.answered = Date.now();
      if (data.netplay === 'hello?' || !s.live) this.sendHello(from); // it does not know our session (yet)
      else if (s.keyed) await this.sendKey(from, s);
    }
  }

  async receiveHello(from, session, seq, data) {
    // Only members the relay lists, and never a session that already left this room.
    if (this.gone.has(session) || !this.relayMembers.some((m) => m.peer === from)) { this.replayed++; return; }
    let s = this.senders.get(from);
    if (s?.live && s.session !== session) { this.replayed++; return; } // an old hello of a live member
    const isNew = !s || s.session !== session;
    if (isNew) {
      let pub;
      try { pub = fromBase64(String(data.pub ?? '')); } catch { return; }
      if (pub.length !== 65) return;
      s = { session, seq: 0n, eseq: 0n, live: false, name: '', pub, pair: null, cipher: null, ready: false,
        keyed: false, previous: null, previousUntil: 0, fails: 0, answered: 0 };
      try {
        s.pair = await pairCipher(this.keys.ecdh.privateKey, pub, this.pairSalt, this.sessionHex, session);
      } catch { return; } // not a valid public key
      // It may have left while the key was derived.
      if (this.gone.has(session) || !this.relayMembers.some((m) => m.peer === from)) return;
    } else if (seq <= s.seq) { this.replayed++; return; }
    s.seq = seq;
    s.name = String(data.name ?? '').trim().slice(0, 32) || 'Player';
    s.live = Array.isArray(data.know) && data.know.includes(this.sessionHex);
    this.senders.set(from, s);
    if (isNew) this.sendHello(); // tell the new session that we know it
    this.offerKey(from, s); // once its hello knows our session
    this.checkReady(s);
  }

  async receiveKey(from, session, seq, data) {
    const s = this.senders.get(from);
    if (!s || s.session !== session || seq <= s.seq) { this.replayed++; return; }
    s.seq = seq;
    const raw = await s.pair.open(fromBase64(String(data.box ?? '')), context('k', fromHex(session), fromHex(this.sessionHex)));
    // Ethernet frames travel on another socket: some sealed with the key before may still come.
    s.previous = s.cipher;
    s.previousUntil = Date.now() + 10000;
    s.cipher = new RoomCipher(await importAesKey(raw));
    s.fails = 0;
    this.checkReady(s);
  }

  checkReady(s) {
    const ready = s.live && Boolean(s.cipher) && [...this.senders.values()].includes(s);
    s.ready = ready;
    // Names update; a member that became ready gets the lobby status again (members event).
    this.updateMembers();
    if (ready) this.tellHome();
  }

  /**
   * Replay check: true when the data comes from a ready session with a new sequence number.
   * @param {number|null} from peer ID (null: find the sender by its session, for Ethernet frames)
   * @param {'seq'|'eseq'} counter control socket or Ethernet port (each has its own numbering)
   */
  accept(from, session, seq, counter) {
    const s = from === null ? this.senderBySession(session) : this.senders.get(from);
    if (!s || !s.ready || s.session !== session || seq <= s[counter]) {
      this.replayed++;
      return false;
    }
    s[counter] = seq;
    return true;
  }

  senderBySession(session) {
    for (const s of this.senders.values()) if (s.session === session) return s;
    return null;
  }

  reset() {
    Object.assign(this, { ws: null, link: null, room: '', peer: 0, host: 0, token: '', num: 0, members: [], relayMembers: [], safetyCode: '' });
    this.senders = new Map();
    this.session = crypto.getRandomValues(new Uint8Array(8));
    this.sessionHex = hexOf(this.session);
    this.sas = null;
    this.sasPending = new Map();
    clearTimeout(this.sasTimer);
    this.bye = '';
    this.byeCode = '';
    this.gone = new Set(); // sessions that left the room on this connection (see members)
    this.askedAt = new Map(); // "peer what" -> when we last asked for it again (askAgain)
  }

  close() {
    const link = this.link;
    this.reset();
    link?.close(); // the direct links, then the relay (a "leave" message)
  }
}

/**
 * The network of js-dos 8.5 (option "sharedNet"), backed by the relay instead of js-dos' own
 * WebRTC network. js-dos polls recvBinary() every 16 ms and addresses players by peer ID; the
 * IPX server runs inside the DOSBox of the host, the others connect to the host's peer ID. The
 * IDs are home IDs (see NetplayClient), so a game goes on after a lost connection.
 * @param {NetplayClient} client
 */
export function jsdosNet(client) {
  const queue = [];
  const onPacket = (e) => {
    if (queue.length < 1024) queue.push({ peerId: client.homeOf(e.detail.from), data: e.detail.data });
  };
  client.addEventListener('packet', onPacket);
  const net = {
    peerId: client.home,
    connected: new Set(),
    wait() {},
    registerAlias: async () => {},
    unregisterAlias() {},
    // "=host" (or a peer ID) is all that is needed to find the IPX server.
    queryAliases: async (query) => {
      const name = query.replace(/^=/, '');
      const peer = name === 'host' ? client.homeOf(client.host) : Number(name);
      return peer ? [{ alias: name, peerId: peer }] : [];
    },
    sendBinary(data, peerId) {
      if (!peerId || peerId === client.home) throw new Error(`Cannot send to self (${peerId})`);
      net.connected.add(peerId);
      // While the connection is lost the packet is lost, too, like on a real network.
      client.sendPacket(client.peerOf(peerId), data);
      return data.byteLength;
    },
    recvBinary() {
      const packet = queue.shift();
      if (!packet) return null;
      net.connected.add(packet.peerId);
      return packet;
    },
    disconnect(peerId) { net.connected.delete(peerId); },
    shutdown() { client.removeEventListener('packet', onPacket); },
  };
  return net;
}
