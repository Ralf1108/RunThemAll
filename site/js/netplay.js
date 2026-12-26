// Netplay: a player in a multiplayer room. The connection is BlindSwitchClient (js/blindswitch/, copied unchanged from
// https://github.com/Ralf1108/BlindSwitchClient): the relay BlindSwitch to meet and as fallback, direct WebRTC links
// where the networks allow it, and end-to-end encryption with room name and password (secure.js there: sealed names
// and data, keys per connection, new keys when a member leaves, replay protection, safety code). See
// docs/multiplayer-encryption.md. What RunThemAll adds here: the events of the page, players who come back after a lost
// connection, the numbers in the room, and two kinds of packets (emulators and the PCs' Ethernet frames).

import { connect as linkUp } from './blindswitch/connect.js';

/** Packets carry one byte in front: which part of the page they are for. */
const PACKET = 0, FRAME = 1;
/** Players per room; the relay checks it (and may allow fewer). */
const MAX_MEMBERS = 8;

/**
 * @typedef {object} Member
 * @property {number} peer
 * @property {string} name
 * @property {boolean} host
 * @property {number} num number in the room (1, 2, …): addresses in virtual networks
 * @property {number} home the member's first peer ID in this room (see NetplayClient)
 */

/** Turns "relay.example.org", "wss://relay.example.org/" or "ws://localhost:8090" into the relay's base address. */
export function relayBase(relay) {
  const base = relay.trim().replace(/\/+$/, '');
  if (/^wss?:\/\//i.test(base)) return base;
  return (/^(localhost|127\.|\[::1\])/.test(base) ? 'ws://' : 'wss://') + base.replace(/^https?:\/\//i, '');
}

/**
 * A player in a room. Events: "members" (detail: Member[]; also when the safety code changes), "packet" (detail:
 * {from, data}), "frame" (detail: {from, data}: an Ethernet frame of a PC), "message" (detail: {from, data}), "close"
 * (detail: reason text, see also closeCode), "status" (detail: 'keys' | 'enter' | 'proof'), "proof" (detail: bits of
 * the proof of work for a new room), "again" (detail: home ID of a player who lost the connection and is back,
 * 0: this page) and "gaveup" (detail: reason text; the page did not get back into the room after a lost connection).
 *
 * The relay gives a new peer ID, and perhaps another number, to who comes back after a lost connection (open with
 * again). Running games know the old ones. So every player keeps the first peer ID as "home" ID and its number; after
 * coming back it tells the others ("was" message, encrypted like everything). Games that address players by ID use
 * home IDs (homeOf, peerOf).
 */
export class NetplayClient extends EventTarget {
  constructor() {
    super();
    /** The connection (BlindSwitchClient connect()). */
    this.link = null;
    this.joined = false;
    this.relay = '';
    this.room = '';
    this.name = '';
    this.home = 0; // own first peer ID in this room
    this.homeNum = 0;
    /** What members who came back said: peer -> {home, num}. */
    this.claims = new Map();
    this.closeCode = ''; // why the connection was lost ('lost', 'idle', … of BlindSwitchClient), '' while it was not
    /** @type {Member[]} */
    this.members = [];
    this.sent = 0;
    this.received = 0;
    /** false: everything via the relay, no direct links (the others do not learn the IP address). */
    this.direct = true;
    /** PBKDF2 rounds of the room key (tests make it faster; all players must use the same). */
    this.rounds = undefined;
  }

  get peer() { return this.link?.peer ?? 0; }
  get host() { return this.link?.host ?? 0; }
  get num() { return this.numbers().get(this.peer) ?? this.link?.num ?? 0; }
  get connected() { return Boolean(this.link?.peer) && this.joined; }
  /** The connection was lost and the library (option retry) tries to come back. */
  get retrying() { return Boolean(this.link?.retrying); }
  get isHost() { return this.peer !== 0 && this.peer === this.host; }
  get encrypted() { return true; }
  /** Safety code of the room: the same for everybody when nobody sits in between ('' = not confirmed yet). */
  get safetyCode() { return this.link?.safetyCode ?? ''; }
  /** Data that could not be opened, and data that was old, sent again or from an unknown session. */
  get rejected() { return this.link?.rejected ?? 0; }
  get replayed() { return this.link?.replayed ?? 0; }

  /**
   * Connects and enters a room (the first one in makes it). Resolves once in the room.
   * @param {string} relay address of the relay
   * @param {{room:string, password:string, name?:string, again?:boolean}} o room name and password make the room
   *   (and the key); the relay gets neither, nor the player name. again: the connection was lost, this player comes
   *   back (keeps home ID and number).
   */
  open(relay, o) {
    this.close();
    if (!o.again) {
      this.home = 0;
      this.claims.clear();
    }
    this.relay = relay;
    this.room = o.room;
    this.name = o.name || 'Player';
    return new Promise((resolve, reject) => {
      this.giveUp = reject; // close() while still entering
      let link = null; // the library may call status() before linkUp() returns
      const mine = () => this.link === link;
      link = linkUp({
        url: relayBase(relay),
        room: o.room,
        password: o.password,
        name: this.name,
        maxMembers: MAX_MEMBERS,
        rounds: this.rounds,
        direct: this.direct,
        pack: false, // emulator packets and frames hardly shrink (docs/multiplayer-encryption.md)
        // Tries for 2.5 minutes to enter (a relay that sleeps while nobody uses it needs up to 90 s to wake up) and for
        // 10 minutes to come back after a lost connection. A room closed because nobody used it: see lobby.js.
        retry: { idle: false },
        status: (code, bits) => {
          if (!mine()) return;
          if (code === 'proof') this.dispatchEvent(new CustomEvent('proof', { detail: Number(bits) || 0 }));
          this.dispatchEvent(new CustomEvent('status', { detail: code }));
        },
        joined: () => {
          if (!mine()) return;
          this.joined = true;
          this.closeCode = '';
          const back = this.home !== 0;
          if (!back) Object.assign(this, { home: link.peer, homeNum: link.num });
          if (back) this.dispatchEvent(new CustomEvent('again', { detail: 0 }));
          resolve();
        },
        members: () => { if (mine()) this.receiveMembers(); },
        safety: () => { if (mine()) this.dispatchEvent(new CustomEvent('members', { detail: this.members })); },
        msg: (from, data) => { if (mine()) this.receiveMessage(from, data); },
        bin: (from, bytes) => { if (mine()) this.receivePacket(from, bytes); },
        lost: (why) => { if (mine()) this.lost(why); },
        closed: (why) => {
          if (!mine()) return;
          const message = why.code === 'connect' ? `Cannot reach the relay ${relay}.` : why.message || 'The connection to the relay was closed.';
          const was = this.joined, coming = this.closeCode !== '';
          this.link = null;
          reject(new Error(message)); // no effect once in the room
          if (was) this.lost(why);
          else if (coming) this.dispatchEvent(new CustomEvent('gaveup', { detail: message }));
        },
      });
      this.link = link;
    });
  }

  /** Not in the room any more; retrying says whether the library tries to come back. */
  lost(why) {
    this.closeCode = why.code || 'lost';
    this.joined = false;
    this.members = [];
    this.dispatchEvent(new CustomEvent('close', { detail: why.message || 'The connection to the relay was closed.' }));
  }

  /** Sends a packet to one member (0: to everybody else). */
  sendPacket(to, data) { return this.sendTagged(PACKET, to, data); }

  /** Sends an Ethernet frame of a PC (v86Ethernet in v86.js) to one member (0: to everybody else). */
  sendFrame(to, frame) { return this.sendTagged(FRAME, to, frame); }

  sendTagged(tag, to, data) {
    if (!this.connected) return false;
    const out = new Uint8Array(1 + data.byteLength);
    out[0] = tag;
    out.set(data, 1);
    this.sent += data.byteLength;
    this.link.sendBin(out, to);
    return true;
  }

  /** Sends a small JSON message to one member (0: everybody else). */
  sendMessage(to, data) {
    if (this.connected) this.link.send(data, to);
  }

  receivePacket(from, bytes) {
    if (bytes.length < 1) return;
    const data = bytes.slice(1); // own buffer: js-dos hands it on to its worker
    this.received += data.byteLength;
    const type = bytes[0] === FRAME ? 'frame' : bytes[0] === PACKET ? 'packet' : '';
    if (type) this.dispatchEvent(new CustomEvent(type, { detail: { from, data } }));
  }

  receiveMessage(from, data) {
    if (data?.netplay === 'was') this.receiveHome(from, data);
    else this.dispatchEvent(new CustomEvent('message', { detail: { from, data } }));
  }

  /** The members whose keys are exchanged (BlindSwitchClient lists only those), with home ID and number. */
  receiveMembers() {
    const list = this.link.members;
    for (const peer of this.claims.keys()) if (!list.some((m) => m.peer === peer)) this.claims.delete(peer);
    this.updateMembers();
    this.tellHome();
  }

  updateMembers() {
    const list = this.link?.members ?? [];
    const nums = this.numbers();
    this.members = list.map((m) => ({ peer: m.peer, name: m.name, num: nums.get(m.peer), home: this.homeOf(m.peer), host: m.peer === this.host }));
    this.dispatchEvent(new CustomEvent('members', { detail: this.members }));
  }

  // --- direct links (WebRTC) ---

  /** How the data of this member travels: 'lan' (direct, same network), 'internet' (direct) or 'relay'. */
  way(peer) { return this.link?.way(peer) ?? 'relay'; }

  /** The other members by the way their data takes: {direct, relay, lan}. */
  paths() { return this.link?.paths() ?? { direct: 0, relay: 0, lan: 0 }; }

  /** Troubleshooting: why the link to a member is where it is. */
  linkInfo(peer) { return this.link?.info(peer) ?? Promise.resolve({ state: 'relay', why: 'not connected' }); }

  /** True when the keys of this member and ours are exchanged (it is listed in members). */
  ready(peer) { return Boolean(this.link?.ready(peer)); }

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
   * The numbers of the members: players who came back get their old one, unless somebody else got it meanwhile.
   * Their old connection may still be listed for a while.
   */
  numbers() {
    const list = this.link?.members ?? [];
    const claimOf = (peer) => (peer === this.peer
      ? (this.home && this.home !== this.peer ? { home: this.home, num: this.homeNum } : undefined) : this.claims.get(peer));
    const homes = new Set(list.map((m) => claimOf(m.peer)?.home).filter(Boolean));
    const out = new Map(), used = new Set();
    const give = (m, num) => {
      let n = num;
      for (let i = 1; used.has(n); i++) n = i;
      used.add(n);
      out.set(m.peer, n);
    };
    for (const m of list) if (!claimOf(m.peer) && !homes.has(m.peer)) give(m, m.num);
    for (const m of list) if (claimOf(m.peer)) give(m, used.has(claimOf(m.peer).num) ? m.num : claimOf(m.peer).num);
    for (const m of list) if (!out.has(m.peer)) give(m, m.num); // old connections
    return out;
  }

  reset() {
    this.link = null;
    this.closeCode = '';
    this.joined = false;
    this.members = [];
  }

  close() {
    const link = this.link;
    this.reset();
    this.giveUp?.(new Error('Stopped.')); // no effect once in the room
    link?.close(); // the direct links, then the relay (a "leave" message)
  }
}

/**
 * The network of js-dos 8.5 (option "sharedNet"), backed by the room instead of js-dos' own WebRTC network. js-dos
 * polls recvBinary() every 16 ms and addresses players by peer ID; the IPX server runs inside the DOSBox of the host,
 * the others connect to the host's peer ID. The IDs are home IDs (see NetplayClient), so a game goes on after a lost
 * connection.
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
