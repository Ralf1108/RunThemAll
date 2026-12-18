// Netplay: a player in a multiplayer room. The connection is BlindSwitchClient (js/blindswitch/, copied unchanged from
// https://github.com/Ralf1108/BlindSwitchClient): the relay BlindSwitch to meet and as fallback, direct WebRTC links
// where the networks allow it, and end-to-end encryption with room name and password (secure.js there: sealed names
// and data, keys per connection, new keys when a member leaves, replay protection, safety code). See
// docs/multiplayer-encryption.md. What RunThemAll adds here: the events of the page, players who come back after a lost
// connection, the numbers in the room, and two kinds of packets (emulators and the PCs' Ethernet frames).

import { connect as linkUp } from './blindswitch/connect.js';
import { Ethernet } from './blindswitch/ethernet.js';

/** Packets carry one byte in front: which part of the page they are for. */
const PACKET = 0, FRAME = 1;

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
 * the proof of work for a new room) and "again" (detail: home ID of a player who lost the connection and is back,
 * 0: this page).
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
    this.closeCode = ''; // why the last connection ended ('lost', 'idle', … of BlindSwitchClient)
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
    this.closeCode = '';
    return new Promise((resolve, reject) => {
      let settled = false, timer = 0;
      const fail = (message) => {
        clearTimeout(timer);
        if (settled) return;
        settled = true;
        reject(new Error(message));
      };
      // Up to 2 minutes for the relay's first answer: one that sleeps while nobody uses it (cold start of a cloud
      // container) needs up to 90 s to wake up. The keys come first (a second or two on a phone).
      const wait = (ms, text) => { clearTimeout(timer); timer = setTimeout(() => { fail(text); link?.close(); }, ms); };
      let link = null; // the library may call status() before linkUp() returns
      link = linkUp({
        url: relayBase(relay),
        room: o.room,
        password: o.password,
        name: this.name,
        rounds: this.rounds,
        direct: this.direct,
        pack: false, // emulator packets and frames hardly shrink (docs/multiplayer-encryption.md)
        status: (code, bits) => {
          if (this.link !== link) return;
          if (code === 'keys') wait(120000, 'The relay did not answer within 2 minutes.');
          if (code === 'enter') wait(60000, 'The relay did not answer.');
          if (code === 'proof') this.dispatchEvent(new CustomEvent('proof', { detail: Number(bits) || 0 }));
          this.dispatchEvent(new CustomEvent('status', { detail: code }));
        },
        joined: () => {
          if (this.link !== link) return;
          clearTimeout(timer);
          this.joined = true;
          const back = this.home !== 0;
          if (!back) Object.assign(this, { home: link.peer, homeNum: link.num });
          settled = true;
          if (back) this.dispatchEvent(new CustomEvent('again', { detail: 0 }));
          resolve();
        },
        members: () => { if (this.link === link) this.receiveMembers(); },
        safety: () => { if (this.link === link) this.dispatchEvent(new CustomEvent('members', { detail: this.members })); },
        msg: (from, data) => { if (this.link === link) this.receiveMessage(from, data); },
        bin: (from, bytes) => { if (this.link === link) this.receivePacket(from, bytes); },
        closed: (why) => {
          if (this.link !== link) return;
          const message = why.code === 'connect' ? `Cannot reach the relay ${relay}.` : why.message || 'The connection to the relay was closed.';
          fail(message);
          const was = this.joined;
          this.closeCode = why.code || '';
          this.reset();
          if (was) this.dispatchEvent(new CustomEvent('close', { detail: message }));
        },
      });
      this.link = link;
    });
  }

  /** Sends a packet to one member (0: to everybody else). */
  sendPacket(to, data) { return this.sendTagged(PACKET, to, data); }

  /** Sends an Ethernet frame of a PC (pcNetwork) to one member (0: to everybody else). */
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

  /** True when the data of this member goes over a direct link, not the relay. */
  isDirect(peer) { return Boolean(this.link?.direct(peer)); }

  /** True when that direct link stays inside the local network (same WiFi). */
  isLan(peer) { return Boolean(this.link?.lan(peer)); }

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
    this.joined = false;
    this.members = [];
  }

  close() {
    const link = this.link;
    this.reset();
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

/**
 * The network card of a PC (v86) in the room: BlindSwitchClient's virtual Ethernet (blindswitch/ethernet.js: the
 * browser switches by MAC address, DHCP and ARP of 192.168.77.1 are answered here, this PC gets 192.168.77.<9 + number>).
 * The frames are packets of their own kind ("frame"), sealed whole; members are known by home ID (see NetplayClient),
 * so a PC stays reachable after its player lost the connection and came back.
 * @param {{add_listener:Function, bus:{send:Function}}} emulator v86
 * @param {NetplayClient} client in a room
 * @returns {Ethernet & {close: () => void}}
 */
export function pcNetwork(emulator, client) {
  const lan = new Ethernet({
    num: client.num,
    send: (home, frame) => client.sendFrame(home ? client.peerOf(home) : 0, frame), // lost while the connection is lost
    deliver: (frame) => emulator.bus.send('net0-receive', frame),
  });
  const onFrame = (e) => lan.receive(client.homeOf(e.detail.from), e.detail.data);
  const onMembers = () => lan.keep(client.members.map((m) => m.home));
  client.addEventListener('frame', onFrame);
  client.addEventListener('members', onMembers);
  emulator.add_listener('net0-send', (frame) => lan.send(new Uint8Array(frame)));
  lan.close = () => {
    client.removeEventListener('frame', onFrame);
    client.removeEventListener('members', onMembers);
  };
  return lan;
}
