// Direct links between players (WebRTC, BlindSwitchClient in js/blindswitch/): two tabs in one room
// move from the relay to a data channel, messages and packets still arrive sealed and in order;
// with "Direct connections" off everything stays on the relay. Needs a relay (see README).
import { check, enterRoom, randomRoom, run, sleep, tab } from './lib.mjs';

const CLIENT = `(await import('./js/lobby.js')).client`;
const inPage = (body) => `(async () => { const client = ${CLIENT}; ${body} })()`;
const members = (n) => `document.querySelectorAll('#np-members li').length === ${n}`;
const tags = (t) => t.ev(`[...document.querySelectorAll('#np-members .mp-tag')].map((x) => x.textContent).join(' ')`);

/** Records messages and packets of the room in the page (window.got). */
const listen = (t) => t.ev(inPage(`
  window.got = [];
  client.addEventListener('message', (e) => { if (e.detail.data?.test !== undefined) window.got.push('m' + e.detail.data.test); });
  client.addEventListener('packet', (e) => { window.got.push('p' + e.detail.data[0]); });
  return true;`));

/** 20 messages and packets in turn, from the first tab to everybody. */
const burst = (t) => t.ev(inPage(`
  for (let i = 0; i < 20; i++) { client.sendMessage(0, { test: i }); client.sendPacket(0, new Uint8Array([i, 1, 2, 3])); }
  return true;`));
const expected = Array.from({ length: 20 }, (_, i) => [`m${i}`, `p${i}`]).flat().join();

async function finish(...tabs) {
  for (const t of tabs) {
    check(!t.errors().length, 'no errors in the page', t.errors().join(' | ').slice(0, 300));
    await t.close();
  }
}

await run({
  async 'two players link directly; data stays sealed and in order'() {
    const room = randomRoom(), a = await tab(), b = await tab();
    await enterRoom(a, 'Anna', room);
    await listen(b);
    // Right after entering: everything goes via the relay first, then switches over without losing anything.
    await enterRoom(b, 'Ben', room);
    await a.until(members(2));
    await a.until(inPage(`return client.members.every((m) => m.peer === client.peer || client.senders.get(m.peer)?.ready)`), 30000);
    await burst(a);
    for (const t of [a, b]) await t.until(inPage(`return client.paths().direct === 1`), 20000);
    const lan = await a.ev(inPage(`return client.paths().lan`));
    check(true, `both sides direct (${lan ? 'local network' : 'internet'})`);
    await a.until(`/\\b(LAN|direct)\\b/.test([...document.querySelectorAll('#np-members .mp-tag')].map((x) => x.textContent).join(' '))`, 5000);
    check(true, 'the member list shows the direct link', await tags(a));
    await burst(a);
    await b.until(`window.got.length === 80`, 10000);
    const got = await b.ev(`window.got.join()`);
    check(got === `${expected},${expected}`, 'all messages and packets arrive once, in order', got.slice(0, 120));
    const codes = [await a.ev(inPage(`return client.safetyCode`)), await b.ev(inPage(`return client.safetyCode`))];
    check(codes[0] && codes[0] === codes[1], 'the same safety code on both sides', codes.join(' | '));
    check(await b.ev(inPage(`return client.rejected === 0`)), 'nothing failed to open');
    await finish(a, b);
  },

  async 'direct connections off: everything via the relay'() {
    const room = randomRoom(), a = await tab();
    // All tabs share one profile: a tab opened after this reads the setting as off.
    await a.ev(`localStorage.setItem('runthemall-netplay-direct', '0')`);
    const c = await tab();
    await a.ev(`localStorage.removeItem('runthemall-netplay-direct')`);
    await enterRoom(a, 'Anna', room);
    await listen(c);
    await enterRoom(c, 'Cleo', room);
    await a.until(members(2));
    check(!(await c.ev(`document.getElementById('np-direct').checked`)), 'the setting is remembered');
    await a.until(inPage(`return client.members.every((m) => m.peer === client.peer || client.senders.get(m.peer)?.ready)`), 30000);
    await sleep(3000); // time enough for a direct link, if one were made
    check((await a.ev(inPage(`return JSON.stringify(client.paths())`))) === '{"direct":0,"relay":1,"lan":0}', 'no direct link');
    check((await tags(a)).includes('via server'), 'the member list says "via server"', await tags(a));
    await burst(a);
    await c.until(`window.got.length === 40`, 10000);
    check((await c.ev(`window.got.join()`)) === expected, 'messages and packets arrive in order');
    await c.ev(`localStorage.removeItem('runthemall-netplay-direct')`);
    await finish(a, c);
  },
});
