// Man-in-the-middle test: two players go through a malicious relay (mitm-relay.mjs).
// Needs a running relay (RELAY, default ws://localhost:8090), see encryption.test.mjs.
//
//   the attacker knows room name and password (a weak password it guessed): it reads along, but
//     cannot make the safety codes equal: the players see different codes, or none at all when
//     it does not play the rounds of the code;
//   the attacker knows only the room name: it reads nothing and both see the same code;
//   direct connection: the same code.
//   node tests/netplay/mitm.test.mjs

import { startMitm } from './mitm-relay.mjs';

const root = new URL('../../site/js/', import.meta.url).href;
const { roomSecrets, cleanRoomName } = await import(root + 'netcrypt.js');
const { NetplayClient } = await import(root + 'netplay.js');
const RELAY = process.env.RELAY ?? 'ws://localhost:8090';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const ok = (cond, what) => { console.log(cond ? 'ok  ' : 'FAIL', what); if (!cond) fails++; };

async function enter(relay, room, password, who) {
  const s = await roomSecrets(room, password);
  const c = new NetplayClient();
  await c.open(relay, { type: 'enter', room: s.roomId, name: 'Player' },
    { cipher: s.cipher, pairSalt: s.pairSalt, room: cleanRoomName(room), name: who });
  return c;
}

/** Alice and Bob meet in a room, Alice sends a message and 20 packets. */
async function play(relay, room, password) {
  const A = await enter(relay, room, password, 'Alice');
  await sleep(200);
  const B = await enter(relay, room, password, 'Bob');
  await sleep(1500);
  const got = [];
  const msgs = [];
  B.addEventListener('packet', (e) => got.push(e.detail.data));
  B.addEventListener('message', (e) => msgs.push(e.detail.data));
  A.sendMessage(0, { chat: 'meet at the bridge, secret plan 42' });
  for (let i = 0; i < 20; i++) A.sendPacket(B.peer, new TextEncoder().encode(`IPX game packet ${i}`));
  await sleep(1000);
  const result = { codeA: A.safetyCode, codeB: B.safetyCode, msgs, packets: got.length, names: B.members.map((m) => m.name).join(',') };
  A.close();
  B.close();
  await sleep(300);
  return result;
}

const tag = Date.now() % 100000;
let port = 8196;

const password = 'Zauberer-im-Schloss';

// 1. The malicious relay knows name and password.
{
  const room = `mitm known ${tag}`;
  const mitm = await startMitm({ port: ++port, room, guess: password, upstream: RELAY });
  const r = await play(`ws://localhost:${port}`, room, password);
  ok(r.msgs[0]?.chat === 'meet at the bridge, secret plan 42' && r.packets === 20 && r.names === 'Alice,Bob', 'password known, attacked: the game still works (the attack is invisible there)');
  ok(mitm.stats.keysStolen === 2 && mitm.read.some((t) => t.includes('secret plan 42')) && mitm.read.some((t) => t.includes('IPX game packet')),
    `password known, attacked: the attacker reads along (${JSON.stringify(mitm.stats)})`);
  ok(mitm.stats.roundsPlayed >= 2 && r.codeA && r.codeB && r.codeA !== r.codeB, `password known, attacked: the safety codes differ (${r.codeA} / ${r.codeB})`);
  mitm.close();
}

// 2. The same, but the attacker does not play the rounds of the safety code: no code appears.
{
  const room = `mitm lazy ${tag}`;
  const mitm = await startMitm({ port: ++port, room, guess: password, rounds: false, upstream: RELAY });
  const r = await play(`ws://localhost:${port}`, room, password);
  ok(mitm.stats.keysStolen === 2 && r.packets === 20 && r.codeA === '' && r.codeB === '', `password known, attacker without rounds: no safety code at all ("${r.codeA}" / "${r.codeB}")`);
  mitm.close();
}

// 3. The malicious relay knows only the name (it guesses a wrong password).
{
  const room = `mitm pw ${tag}`;
  const mitm = await startMitm({ port: ++port, room, guess: 'geheim', upstream: RELAY });
  const r = await play(`ws://localhost:${port}`, room, password);
  ok(r.msgs[0]?.chat && r.packets === 20, 'password unknown, attacked: the game works');
  ok(mitm.stats.keysStolen === 0 && mitm.stats.hellosSwapped === 0 && mitm.read.length === 0, `password unknown, attacked: the attacker reads nothing (${JSON.stringify(mitm.stats)})`);
  ok(r.codeA && r.codeA === r.codeB, `password unknown, attacked: the same safety code (${r.codeA})`);
  mitm.close();
}

// 4. Direct connection: the same code.
{
  const r = await play(RELAY, `mitm direct ${tag}`, password);
  ok(r.codeA && r.codeA === r.codeB, `honest relay: the same safety code (${r.codeA})`);
}

console.log(fails ? `${fails} FAILED` : 'man in the middle: all ok');
process.exit(fails ? 1 : 0);
