// The connection to the relay is lost and comes back: the games go on. Needs a relay (see README).
import { DIALOG, RUNNING, check, enterRoom, pressDialog, randomRoom, relayProxy, run, sleep, startDemo, tab, tmp } from './lib.mjs';

const members = (n) => `document.querySelectorAll('#np-members li').length === ${n} && !document.getElementById('np-room').hidden`;
const CLIENT = `(await import('./js/lobby.js')).client`;
const inPage = (body) => `(async () => { const client = ${CLIENT}; ${body} })()`;
const state = (t) => t.ev(inPage(`return { connected: client.connected, peer: client.peer, home: client.home, num: client.num, nums: client.members.map((m) => m.home + ':' + m.num).sort().join() }`));

async function pair(proxyA, proxyB, demo) {
  const room = randomRoom();
  const a = await tab(), b = await tab();
  await enterRoom(a, 'Anna', room, proxyA.url);
  await enterRoom(b, 'Ben', room, proxyB.url);
  await a.until(members(2));
  if (demo) {
    await a.show();
    await startDemo(a, demo);
    await b.show();
    if (demo === 'nova') {
      // A game for one player: nobody is asked to join (demos.json: multiplayer), Ben starts it himself.
      await a.until(RUNNING);
      await startDemo(b, demo);
    } else {
      await b.until(DIALOG);
      await b.ev(pressDialog('Join'));
    }
    await b.until(RUNNING);
    await a.until(RUNNING);
  }
  return [a, b];
}

/** Cuts the connections of some pages for a while and waits until everybody is back. */
async function cut(proxies, tabs, seconds) {
  for (const p of proxies) { p.down = true; p.cut(); }
  await sleep(seconds * 1000);
  for (const p of proxies) p.down = false;
  for (const t of tabs) await t.until(inPage(`return client.connected && client.members.length === 2 && client.members.every((m) => m.peer === client.peer || client.senders.get(m.peer)?.ready)`), 60000);
  await sleep(1500);
}

async function finish(...tabs) {
  for (const t of tabs) {
    const e = t.errors();
    check(!e.length, 'no errors in the page', e.map((x) => x.slice(0, 200)).join(' | '));
    await t.close();
  }
}

async function sameAgain(a, b, before, what) {
  const [x, y] = [await state(a), await state(b)];
  check(x.home === before[0].home && y.home === before[1].home && x.num === before[0].num && y.num === before[1].num && x.nums === y.nums,
    `${what}: same home IDs and numbers on both pages`, `${x.nums} | ${y.nums}`);
}

/** Doom moves on both pages: its pictures change (a waiting network game stands still). */
async function doomMoves(t) {
  const shots = new Set();
  for (let i = 0; i < 4; i++) {
    await t.cmd('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowLeft', code: 'ArrowLeft', windowsVirtualKeyCode: 37 });
    await sleep(700);
    shots.add((await t.cmd('Page.captureScreenshot', { format: 'png', clip: { x: 300, y: 300, width: 700, height: 350, scale: 0.5 } })).data);
    await t.cmd('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowLeft', code: 'ArrowLeft', windowsVirtualKeyCode: 37 });
  }
  return shots.size;
}

await run({
  async 'room: guest, host and both lose the connection'() {
    const A = await relayProxy(), B = await relayProxy();
    const [a, b] = await pair(A, B);
    const before = [await state(a), await state(b)];
    await cut([B], [a, b], 3);
    await sameAgain(a, b, before, 'guest');
    await cut([A], [a, b], 3);
    await sameAgain(a, b, before, 'host');
    await cut([A, B], [a, b], 6);
    await sameAgain(a, b, before, 'both (relay restarted)');
    check((await a.ev(`!document.getElementById('np-stop').offsetParent`)), '"Stop connecting" is hidden again');
    await finish(a, b);
  },

  async 'stop: no more attempts'() {
    const A = await relayProxy();
    const a = await tab();
    await enterRoom(a, 'Anna', randomRoom(), A.url);
    A.down = true;
    A.cut();
    await a.until(`!document.getElementById('np-stop').hidden`);
    await a.click('np-stop');
    await sleep(500);
    A.down = false;
    await sleep(6000);
    check(!(await state(a)).connected && await a.ev(`document.getElementById('np-stop').hidden`), 'stays out of the room');
    await finish(a);
  },

  async 'doom: goes on after each lost connection, also in the hidden tab'() {
    const A = await relayProxy(), B = await relayProxy();
    const [a, b] = await pair(A, B, 'doom');
    await sleep(20000);
    await b.show();
    check(await doomMoves(b) > 1, 'runs at the start');
    for (const [what, proxies] of [['guest', [B]], ['host (hidden tab)', [A]], ['both', [A, B]]]) {
      for (const p of proxies) { p.down = true; p.cut(); }
      await sleep(3000);
      check(await doomMoves(b) === 1, `${what} away: the game waits`);
      await cut(proxies, [a, b], 1);
      check(await doomMoves(b) > 2, `${what} back: the game moves`);
    }
    await a.show();
    check(await doomMoves(a) > 2, 'the game moves on the other page');
    await a.shot('doom-a.png');
    await b.show();
    await b.shot('doom-b.png');
    console.log(`  screenshots in ${tmp}`);
    await finish(a, b);
  },

  async 'kolibrios (v86): the network card gets a new connection'() {
    const A = await relayProxy(), a = await tab();
    await a.ev(`{ const W = WebSocket; window.__ports = []; window.WebSocket = class extends W { constructor(url, ...r) { super(url, ...r); if (String(url).includes('/eth')) window.__ports.push(this); } }; }`);
    await enterRoom(a, 'Anna', randomRoom(), A.url);
    await a.show();
    await startDemo(a, 'kolibrios');
    await a.until(RUNNING);
    const ports = 'JSON.stringify(__ports.map((p) => p.readyState))';
    await a.until(`${ports} === '[1]'`);
    A.cut();
    await a.until(`${ports} === '[3,1]'`, 30000).then(() => check(true, 'the old port is closed, a new one is open'), async () => check(false, 'a new port', await a.ev(ports)));
    await finish(a);
  },

  async 'nes: lockstep starts again'() {
    const A = await relayProxy(), B = await relayProxy();
    const [a, b] = await pair(A, B, 'nova');
    await sleep(8000);
    const frames = async () => {
      const f = 'EJS_emulator.gameManager.getFrameNum()';
      const x = [await a.ev(f), await b.ev(f)];
      await sleep(3000);
      return [await a.ev(f) - x[0], await b.ev(f) - x[1]].map((n) => Math.round(n / 3));
    };
    const lockstep = async (what) => {
      const [x, y] = await frames();
      check(x > 20 && y > 20 && (await a.text('run-message')).includes('2 players') && (await b.text('run-message')).includes('2 players'), what,
        `${x} and ${y} frames/s, "${await a.text('run-message')}", "${await b.text('run-message')}"`);
    };
    await lockstep('at the start');
    for (const [what, proxies] of [['guest', [B]], ['host', [A]], ['both', [A, B]]]) {
      await cut(proxies, [a, b], 4);
      await sleep(5000);
      await lockstep(`${what} back`);
    }
    await finish(a, b);
  },
});
