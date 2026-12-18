// Multiplayer rooms against a running relay (RELAY, default ws://localhost:8090), without a browser (Node has no
// WebRTC, so everything goes via the relay): names, order, safety codes, what goes over the wire, wrong password, a
// member that leaves, and the PCs' network (DHCP here, frames switched by MAC address in the browser).
// The attacks on the encryption (a relay that swaps keys, replays, reading on after leaving) are tested in
// BlindSwitchClient (test/secure.test.js), whose secure.js does the encryption.
//   cd ../Blindswitch && go run ./cmd/blindswitch -config config.dev.json     (BlindSwitch checkout, in another terminal)
//   node tests/netplay/netplay.test.mjs
const root = new URL('../../site/js/', import.meta.url).href;
const { NetplayClient } = await import(root + 'netplay.js');
const { PcNetwork } = await import(root + 'pc-net.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const RELAY = process.env.RELAY ?? 'ws://localhost:8090';
let fails = 0;
const ok = (cond, what) => { console.log(cond ? 'ok  ' : 'FAIL', what); if (!cond) fails++; };
const until = async (f, ms = 8000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(20)) if (f()) return true; return false; };

// Everything the page sends to the relay and gets from it, to check what the relay sees.
const wire = [];
const Real = globalThis.WebSocket;
globalThis.WebSocket = class extends Real {
  constructor(...a) {
    super(...a);
    this.addEventListener('message', (e) => wire.push(e.data));
  }
  send(d) { wire.push(d); super.send(d); }
};
const text = () => wire.map((d) => (typeof d === 'string' ? d : Buffer.from(d.buffer ?? d).toString('latin1'))).join('\n');

async function enter(room, password, name) {
  const c = new NetplayClient();
  c.rounds = 2000; // fast keys for the test; the page uses 600 000
  const got = [];
  c.addEventListener('message', (e) => got.push(`m${e.detail.data.i}`));
  c.addEventListener('packet', (e) => got.push(`p${e.detail.data[0]}`));
  c.addEventListener('frame', (e) => got.push(`f${e.detail.data[0]}`));
  await c.open(RELAY, { room, password, name });
  return { c, got };
}
const names = (p) => p.c.members.map((m) => m.name).sort().join();

const room = `Secret LAN ${Date.now() % 100000}`;
const A = await enter(room, 'pw1', 'Alice');
const B = await enter(room.toUpperCase(), 'pw1', 'Bob');
ok(await until(() => names(A) === 'Alice,Bob' && names(B) === 'Alice,Bob'), `both see the names (${names(A)} / ${names(B)})`);
ok(A.c.room === room, 'the page shows the real room name');
for (let i = 0; i < 100; i++) { A.c.sendMessage(0, { i }); A.c.sendPacket(0, new Uint8Array([i, 7])); }
ok(await until(() => B.got.length === 200), `200 messages and packets arrive (${B.got.length})`);
ok(B.got.join() === Array.from({ length: 100 }, (_, i) => [`m${i}`, `p${i}`]).flat().join(), 'in order');
ok(await until(() => A.c.safetyCode && A.c.safetyCode === B.c.safetyCode), `the same safety code ${A.c.safetyCode} / ${B.c.safetyCode}`);
const seen = text();
ok(!/Alice|Bob|Secret LAN|SECRET LAN|"i":|pw1/.test(seen), 'no name, room name, password or message in plain text on the wire');
ok(/"name":"Player"/.test(seen), 'the relay only gets "Player"');
console.log('relay sees e.g.:', wire.find((d) => typeof d === 'string' && d.includes('"enter"')));

const W = await enter(room, 'wrong', 'Mallory');
await sleep(600);
ok(W.c.members.length === 1 && A.c.members.length === 2, 'wrong password: another, empty room');
W.c.close();

const C = await enter(room, 'pw1', 'Carol');
ok(await until(() => A.c.members.length === 3 && C.c.members.length === 3), 'three players');
ok(await until(() => A.c.safetyCode && [B, C].every((p) => p.c.safetyCode === A.c.safetyCode)), `one safety code for three (${A.c.safetyCode})`);
const code3 = A.c.safetyCode;
C.c.close();
ok(await until(() => A.c.members.length === 2 && B.c.members.length === 2), 'a member left');
ok(await until(() => A.c.safetyCode && A.c.safetyCode === B.c.safetyCode && A.c.safetyCode !== code3), `a new safety code for the two (${A.c.safetyCode})`);
B.got.length = 0;
for (let i = 0; i < 5; i++) A.c.sendPacket(0, new Uint8Array([i]));
ok(await until(() => B.got.length === 5), 'packets arrive with the new keys');
ok(A.c.rejected === 0 && B.c.rejected === 0, 'nothing failed to open');

// --- PCs: DHCP answered here, frames between the PCs, switched by MAC address ---
function fakeV86() {
  const e = { got: [], listeners: {} };
  e.add_listener = (name, f) => { e.listeners[name] = f; };
  e.bus = { send: (name, frame) => { if (name === 'net0-receive') e.got.push(new Uint8Array(frame)); } };
  e.out = (frame) => e.listeners['net0-send'](frame);
  return e;
}
const MAC = (n) => [0x52, 0x54, 0, 0x12, 0x34, n];
function dhcpDiscover(n) {
  const f = new Uint8Array(42 + 300);
  f.set([255, 255, 255, 255, 255, 255, ...MAC(n), 0x08, 0x00]);
  f.set([0x45, 0, 1, 72, 0, 0, 0, 0, 64, 17, 0, 0, 0, 0, 0, 0, 255, 255, 255, 255], 14);
  f.set([0, 68, 0, 67, 1, 52, 0, 0], 34);
  const b = f.subarray(42);
  b.set([1, 1, 6, 0, 1, 2, 3, 4]);
  b.set(MAC(n), 28);
  b.set([0x63, 0x82, 0x53, 0x63, 53, 1, 1, 255], 236);
  return f;
}
const frame = (to, from, mark) => { const f = new Uint8Array(60); f.set([...to, ...from, 0x08, 0x00, mark]); return f; };
const C2 = await enter(room, 'pw1', 'Carol');
await until(() => A.c.members.length === 3 && C2.c.members.length === 3);
const ea = fakeV86(), eb = fakeV86(), ec = fakeV86();
const la = new PcNetwork(ea, A.c), lb = new PcNetwork(eb, B.c), lc = new PcNetwork(ec, C2.c);
ea.out(dhcpDiscover(1));
await until(() => ea.got.length === 1);
const offered = ea.got[0] && [...ea.got[0].subarray(42 + 16, 42 + 20)].join('.');
ok(offered === la.addressText, `DHCP offer ${offered} answered in the browser`);
ok(new Set([la.addressText, lb.addressText, lc.addressText]).size === 3, `different addresses ${la.addressText} / ${lb.addressText} / ${lc.addressText}`);
for (const p of [A, B, C2]) p.got.length = 0;
ea.out(frame([255, 255, 255, 255, 255, 255], MAC(1), 1)); // broadcast: everybody, and the others learn A's address
ok(await until(() => eb.got.length === 1 && ec.got.length === 1), 'a broadcast frame reaches both other PCs');
eb.out(frame(MAC(1), MAC(2), 2)); // B answers A: A learns B
ok(await until(() => ea.got.some((f) => f[14] === 2)), 'the answer arrives at A');
await sleep(200);
const before = C2.got.length;
ea.out(frame(MAC(2), MAC(1), 3)); // A to B only: B's address is known now
ok(await until(() => eb.got.some((f) => f[14] === 3)), 'a frame for B arrives at B');
await sleep(300);
ok(C2.got.length === before, 'and only there: Carol\'s browser does not even get it');
ok(!ea.got.some((f) => f[14] === 1) && A.got.every((x) => x[0] === 'f'), 'frames are their own kind, apart from emulator packets');
la.close(); lb.close(); lc.close();

for (const p of [A, B, C2]) p.c.close();
console.log(fails ? `${fails} failed` : 'netplay: all ok');
process.exit(fails ? 1 : 0);
