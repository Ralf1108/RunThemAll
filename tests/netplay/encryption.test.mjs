// End-to-end encryption of multiplayer rooms, against a running relay (RELAY, default
// ws://localhost:8090): names, packets and messages, safety codes, forward secrecy, replays,
// what the relay sees, wrong password, new keys when a member leaves, PCs (sealed Ethernet, DHCP).
//   cd ../Blindswitch && go run ./cmd/blindswitch -config config.dev.json     (BlindSwitch checkout, in another terminal)
//   node tests/netplay/encryption.test.mjs
const root = new URL('../../site/js/', import.meta.url).href;
const { roomSecrets, cleanRoomName } = await import(root + 'netcrypt.js');
const { NetplayClient } = await import(root + 'netplay.js');
const { SealedEthernet } = await import(root + 'pc-net.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const RELAY = process.env.RELAY ?? 'ws://localhost:8090';
let fails = 0;
const ok = (cond, what) => { console.log(cond ? 'ok  ' : 'FAIL', what); if (!cond) fails++; };

async function enter(room, password, who) {
  const t = Date.now();
  const s = await roomSecrets(room, password);
  const c = new NetplayClient();
  await c.open(RELAY, { type: 'enter', room: s.roomId, name: 'Player' }, { cipher: s.cipher, pairSalt: s.pairSalt, room: cleanRoomName(room), name: who });
  return { c, s, ms: Date.now() - t };
}

const room = `Secret LAN ${Date.now() % 100000}`;
const A = await enter(room, 'pw1', 'Alice');
const B = await enter(room.toUpperCase(), 'pw1', 'Bob');
// Record what reaches B (as a malicious relay could) to send it again later.
const recorded = [];
{ const orig = B.c.ws.onmessage; B.c.ws.onmessage = (e) => { recorded.push(e.data); orig(e); }; }
// The same for A: later the relay pretends B left and came back, and plays B's traffic again.
const recordedA = [];
{ const orig = A.c.ws.onmessage; A.c.ws.onmessage = (e) => { recordedA.push(e.data); orig(e); }; }
console.log('keys derived in', A.ms, 'ms; room ID', A.s.roomId);
ok(A.s.roomId === B.s.roomId && /^[0-9a-f]{32}$/.test(A.s.roomId), 'same room ID for any case, hex');
ok(A.c.room === cleanRoomName(room), 'client shows the real room name');
await sleep(500);
ok(A.c.members.map((m) => m.name).join() === 'Alice,Bob', `A sees names ${A.c.members.map((m) => m.name)}`);
ok(B.c.members.map((m) => m.name).join() === 'Alice,Bob', `B sees names ${B.c.members.map((m) => m.name)}`);
ok(A.c.relayMembers.every((m) => m.name === 'Player'), 'relay only knows "Player"');

// Packets and messages, order kept.
const got = [];
B.c.addEventListener('packet', (e) => got.push([...e.detail.data].join(',')));
const msgs = [];
B.c.addEventListener('message', (e) => msgs.push(e.detail.data));
for (let i = 0; i < 200; i++) A.c.sendPacket(B.c.peer, new Uint8Array([i & 255, 1, 2, 3]));
A.c.sendMessage(0, { hello: 'world', n: 42 });
await sleep(800);
ok(got.length === 200 && got.every((g, i) => g === `${i & 255},1,2,3`), `200 packets in order (${got.length})`);
ok(msgs.length === 1 && msgs[0].hello === 'world', 'message arrives decrypted');
ok(B.c.senders.get(A.c.peer)?.ready && A.c.senders.get(B.c.peer)?.ready, 'A and B know each other (live, sending keys)');
ok(A.c.safetyCode && A.c.safetyCode === B.c.safetyCode, `same safety code ${A.c.safetyCode} / ${B.c.safetyCode}`);
// Forward secrecy: the room key (password known) does not open recorded packets.
{
  const { context } = await import(root + 'netcrypt.js');
  const pk = recorded.find((d) => typeof d !== 'string');
  const from = new DataView(pk).getUint32(0);
  let opened = true;
  try { await A.s.cipher.open(new Uint8Array(pk, 4).slice(), context('p', from)); } catch { opened = false; }
  ok(!opened, 'room key alone does not open recorded packets (session keys)');
}

// Replay: the relay sends the recorded data again.
const before = got.length, rep0 = B.c.replayed;
const bins = recorded.filter((d) => typeof d !== 'string');
for (const d of bins.slice(0, 50)) B.c.ws.onmessage({ data: d });
for (const d of recorded.slice().filter((d) => typeof d === 'string' && d.includes('"msg"'))) B.c.ws.onmessage({ data: d });
await sleep(300);
ok(got.length === before && msgs.length === 1 && B.c.replayed > rep0, `replayed packets and messages dropped (${B.c.replayed - rep0} recognised)`);

// What the relay forwards: a raw listener in the room sees only sealed bytes.
const raw = new WebSocket(RELAY + '/v1');
raw.binaryType = 'arraybuffer';
const seen = [];
await new Promise((r) => {
  raw.onmessage = async (e) => {
    seen.push(e.data);
    if (typeof e.data !== 'string') return;
    const msg = JSON.parse(e.data);
    if (msg.type === 'welcome') raw.send(JSON.stringify({ type: 'enter', room: A.s.roomId, name: 'Eve' })); // the relay lets everybody in who knows the ID
    if (msg.type === 'joined') r();
  };
});
await sleep(300);
A.c.sendPacket(0, new TextEncoder().encode('ATTACK AT DAWN'));
A.c.sendMessage(0, { secret: 'ATTACK AT DAWN' });
await sleep(500);
const dump = seen.map((d) => (typeof d === 'string' ? d : Buffer.from(d).toString('latin1'))).join('\n');
ok(!dump.includes('ATTACK') && !dump.includes('Alice') && !dump.includes('Bob') && !dump.includes('Secret LAN'), 'relay stream has no plain text');
console.log('relay sees e.g.:', dump.split('\n').filter((l) => l.includes('"msg"')).slice(-1)[0]?.slice(0, 160));
raw.close();

// A wrong password is another room: Mallory sits there alone.
{
  const M = await enter(room, 'wrong', 'Mallory');
  await sleep(300);
  ok(M.s.roomId !== A.s.roomId && M.c.members.length === 1 && A.c.members.length === 2, 'wrong password: another, empty room');
  M.c.close();
}

// Three players; no room without a password.
{
  let refused = false;
  try { await roomSecrets('Open room', ''); } catch { refused = true; }
  ok(refused, 'a room without a password is refused');
}
const C = await enter('Open room', 'pw2', 'Carol');
const D = await enter('open  ROOM', 'pw2', 'Dave');
await sleep(400);
const E = await enter('Open Room', 'pw2', 'Erin');
await sleep(600);
ok(C.c.safetyCode && C.c.safetyCode === D.c.safetyCode && D.c.safetyCode === E.c.safetyCode, `three players, one safety code ${C.c.safetyCode}`);
// Erin leaves: Carol and Dave make new sending keys, Erin's copies are worthless.
const oldKey = C.c.keys.sendRaw, erinsCopy = E.c.senders.get(C.c.peer).cipher, oldCode = C.c.safetyCode;
const sniffed = [];
{ const orig = D.c.ws.onmessage; D.c.ws.onmessage = (e) => { if (typeof e.data !== 'string') sniffed.push(e.data); orig(e); }; }
E.c.close();
await sleep(600);
ok(C.c.keys.sendRaw !== oldKey && D.c.senders.get(C.c.peer)?.ready, 'a member left: new sending key');
ok(C.c.safetyCode && C.c.safetyCode === D.c.safetyCode && C.c.safetyCode !== oldCode, `a member left: a new safety code for the two (${C.c.safetyCode})`);
const got2 = [];
D.c.addEventListener('packet', (e) => got2.push(e.detail.data[0]));
C.c.sendPacket(0, new Uint8Array([7]));
await sleep(300);
ok(got2.join() === '7', 'packets arrive with the new key');
// A key message that got lost (the relay drops data over its limits): D asks for it again.
{
  const sD = D.c.senders.get(C.c.peer);
  sD.cipher = null;
  sD.ready = false;
  const got3 = [];
  D.c.addEventListener('packet', () => got3.push(1));
  for (let i = 0; i < 3; i++) C.c.sendPacket(D.c.peer, new Uint8Array([9]));
  await sleep(800);
  for (let i = 0; i < 5; i++) C.c.sendPacket(D.c.peer, new Uint8Array([9]));
  await sleep(600);
  ok(D.c.senders.get(C.c.peer)?.ready && got3.length >= 5, `a lost key message is asked for again (${got3.length} packets after it)`);
}
{
  const { context, counterNonce, CONTROL } = await import(root + 'netcrypt.js');
  const pk = new Uint8Array(sniffed.at(-1));
  let opened = true;
  try { await erinsCopy.openAt(counterNonce(CONTROL, pk.subarray(4, 12)), pk.subarray(12), context('p', C.c.peer, 0)); } catch { opened = false; }
  ok(sniffed.length > 0 && !opened, 'who left cannot open what is sent afterwards');
}

// SealedEthernet: DHCP locally, frames sealed through /v1/eth.
const fake = (name) => {
  const listeners = []; const inbox = [];
  return { name, inbox, add_listener: (ev, fn) => listeners.push(fn), out: (f) => listeners.forEach((fn) => fn(f)), bus: { send: (ev, f) => inbox.push(f) } };
};
const ea = fake('A'), eb = fake('B');
const la = new SealedEthernet(ea, A.c), lb = new SealedEthernet(eb, B.c);
await sleep(500);
const macA = [0x52, 0x54, 0, 0, 0, 0xa], macB = [0x52, 0x54, 0, 0, 0, 0xb];
const discover = new Uint8Array(42 + 300);
discover.set([255, 255, 255, 255, 255, 255, ...macA, 8, 0]);
discover.set([0x45, 0, 0, 0, 0, 0, 0, 0, 64, 17], 14);
discover.set([0, 68, 0, 67], 34);
const d = discover.subarray(42);
d.set([1, 1, 6, 0, 1, 2, 3, 4]); d.set(macA, 28); d.set([0x63, 0x82, 0x53, 0x63], 236); d.set([53, 1, 1, 255], 240);
ea.out(discover);
await sleep(100);
const offer = ea.inbox.shift();
ok(offer && offer[42] === 2 && offer.subarray(58, 62).join('.') === la.addressText && offer[42 + 242] === 2, `DHCP offer ${offer?.subarray(58, 62).join('.')}`);
ok(lb.addressText !== la.addressText, `different addresses ${la.addressText} / ${lb.addressText}`);
const frame = new Uint8Array([...macB, ...macA, 0x08, 0x00, ...new TextEncoder().encode('hello from A over the LAN')]);
ea.out(frame); // unknown MAC: flooded to B
await sleep(500);
ok(eb.inbox.length === 1 && Buffer.from(eb.inbox[0]).equals(Buffer.from(frame)), 'Ethernet frame arrives decrypted at B');
const frames = [];
{ const orig = lb.ws.onmessage; lb.ws.onmessage = (e) => { frames.push(e.data); orig(e); }; }
ea.out(frame);
await sleep(300);
const n = eb.inbox.length;
for (const f of frames.slice()) lb.ws.onmessage({ data: f });
await sleep(300);
ok(n === 2 && eb.inbox.length === 2, `replayed Ethernet frame dropped (${eb.inbox.length})`);
// A second network card of the same player goes on counting: no number twice with one key.
{
  const ea2 = fake('A2');
  const la2 = new SealedEthernet(ea2, A.c);
  await sleep(300);
  const seqBefore = A.c.ethSeq;
  ea2.out(frame);
  await sleep(300);
  ok(A.c.ethSeq === seqBefore + 1n && seqBefore >= 2n && eb.inbox.length === 3, `a second network card continues the numbering (${A.c.ethSeq})`);
  la2.close();
}
la.close(); lb.close();

// A relay that knows the password invents a member that is not in the room: no key for it.
{
  const { sessionKeys, toBase64, context } = await import(root + 'netcrypt.js');
  const ghost = 424242;
  const G = await sessionKeys();
  const gSession = crypto.getRandomValues(new Uint8Array(8));
  const handshake = async (data, seq) => {
    const body = new TextEncoder().encode(JSON.stringify(data));
    const plain = new Uint8Array(20 + body.length);
    const view = new DataView(plain.buffer);
    plain.set(gSession, 4);
    view.setBigUint64(12, BigInt(seq));
    plain.set(body, 20);
    return JSON.stringify({ type: 'msg', from: ghost, data: `R${toBase64(await A.s.cipher.seal(plain, context('h', ghost)))}` });
  };
  const sent = [];
  const send = A.c.ws.send.bind(A.c.ws);
  A.c.ws.send = (d) => { sent.push(d); send(d); };
  const hello = { netplay: 'hello', name: 'Ghost', pub: toBase64(G.pub), know: [A.c.sessionHex] };
  A.c.ws.onmessage({ data: await handshake(hello, 1) });
  await sleep(500);
  ok(!A.c.senders.has(ghost) && !sent.some((d) => typeof d === 'string' && d.includes(`"to":${ghost}`)),
    'a hello from somebody who is not a member: no sending key for it');
  // Listed as a member (visible in the room), it gets the key, but then it is part of the safety
  // code too: A no longer shows the code B shows.
  const codeBefore = A.c.safetyCode;
  A.c.ws.onmessage({ data: JSON.stringify({ type: 'members', host: A.c.host, members: [...A.c.relayMembers, { peer: ghost, name: 'Player', num: 9 }] }) });
  A.c.ws.onmessage({ data: await handshake(hello, 2) });
  await sleep(1500);
  ok(sent.some((d) => typeof d === 'string' && d.includes(`"to":${ghost}`)) && A.c.safetyCode !== codeBefore && A.c.safetyCode !== B.c.safetyCode,
    `a member that holds the key is part of the safety code (A "${A.c.safetyCode}", B "${B.c.safetyCode}")`);
  A.c.ws.send = send;
}

// The relay says B left, lists it again and plays B's recorded hello, key and packets back to A.
{
  const fromB = [];
  A.c.addEventListener('packet', (e) => { if (e.detail.from === B.c.peer) fromB.push(1); });
  const members = A.c.relayMembers.filter((m) => m.peer !== 424242);
  A.c.ws.onmessage({ data: JSON.stringify({ type: 'members', host: A.c.host, members: members.filter((m) => m.peer !== B.c.peer) }) });
  A.c.ws.onmessage({ data: JSON.stringify({ type: 'members', host: A.c.host, members }) });
  const rep0 = A.c.replayed;
  for (const d of recordedA.slice()) if (typeof d !== 'string' || d.includes('"msg"')) A.c.ws.onmessage({ data: d });
  await sleep(800);
  ok(fromB.length === 0 && !A.c.senders.get(B.c.peer)?.ready, `a member that "left" cannot be played back (${A.c.replayed - rep0} recognised)`);
}
for (const x of [A, B, C, D]) x.c.close();
await sleep(500);

// A recorded older session: same room and password later, the relay pretends the old A is there.
const B2 = await enter(room, 'pw1', 'Bob');
await sleep(300);
const got2b = [], msgs2b = [];
B2.c.addEventListener('packet', (e) => got2b.push(e.detail.data));
B2.c.addEventListener('message', (e) => msgs2b.push(e.detail.data));
B2.c.ws.onmessage({ data: JSON.stringify({ type: 'members', host: A.c.peer || 1, members: [{ peer: recordedFrom(), name: 'Player', num: 1 }, { peer: B2.c.peer, name: 'Player', num: 2 }] }) });
for (const d of recorded) B2.c.ws.onmessage({ data: d });
await sleep(500);
ok(got2b.length === 0 && msgs2b.length === 0, `old session replayed into a new one: nothing delivered (${B2.c.replayed} recognised)`);
B2.c.close();
function recordedFrom() { const d = recorded.find((x) => typeof x !== 'string'); return new DataView(d).getUint32(0); }
console.log(fails ? `${fails} FAILED` : 'encryption: all ok');
process.exit(fails ? 1 : 0);
