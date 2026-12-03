// Boxedwine: sound, clock and network while a program is paused, in both builds. The network test
// needs a relay (see README).
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { RUNNING, check, enterRoom, randomRoom, relayProxy, run, sleep, tab, tmp } from './lib.mjs';
import { cardsExe, clockExe, networkExe, toneExe } from './tiny-exe.mjs';

const BUILDS = ['mt', 'st'];
async function start(t, name, exe, threads, wine = 'wine6') {
  const file = join(tmp, name);
  writeFileSync(file, exe);
  await t.show();
  await t.openFile(file);
  await t.ev(`document.getElementById('opt-threads').value = '${threads}'; document.getElementById('opt-wine').value = '${wine}'`);
  await t.ev(`if (document.getElementById('run').hidden) document.getElementById('btn-start').click()`);
  await t.until(RUNNING, 120000);
}
const read = (t, file, expression) => t.ev(`(() => { const b = FS.readFile('/d_drive/${file}'); const v = new DataView(b.buffer, b.byteOffset); return ${expression}; })()`);
const noErrors = async (t) => { check(!t.errors().length, 'no errors in the page', t.errors().join(' | ').slice(0, 300)); await t.close(); };

async function tone(threads, wine) {
  const t = await tab(), other = await tab('about:blank');
  await start(t, 'tone.exe', toneExe(), threads, wine);
  await t.until('__level() > 0.1', 60000).then(() => check(true, 'sound without a click'), () => check(false, 'sound without a click'));
  await other.show();
  await sleep(1500);
  check(await t.level() === 0, 'silent in the hidden tab');
  await t.show();
  await t.until('__level() > 0.1', 5000).then(() => check(true, 'sound again'), () => check(false, 'sound again'));
  await t.click('btn-pause');
  await sleep(1500);
  check(await t.level() === 0, 'silent while paused');
  for (let i = 0; i < 15; i++) { await t.click('btn-pause'); await sleep(120); }
  await sleep(1500);
  await t.until('__level() > 0.1', 5000).then(() => check(true, 'sound after 15 quick clicks on Play/Pause'), () => check(false, 'sound after quick clicks'));
  await noErrors(t);
}

async function clock(threads, inRoom) {
  const t = await tab(), other = await tab('about:blank');
  if (inRoom) await enterRoom(t, 'Anna', randomRoom());
  await start(t, 'clock.exe', clockExe(), threads);
  await t.until(`FS.readFile('/d_drive/clock.bin').length === 12`);
  await sleep(4000);
  const now = () => read(t, 'clock.bin', '({ tick: v.getUint32(0, true), off: Number(v.getBigUint64(4, true)) / 1e4 - 11644473600000 - Date.now(), real: Date.now() })');
  const near = (a, b, d = 400) => Math.abs(a - b) < d;
  for (const [what, pause, resume] of [
    ['Play/Pause', () => t.click('btn-pause'), () => t.click('btn-pause')],
    ['hidden tab', () => other.show(), () => t.show()]]) {
    const a = await now();
    await pause();
    await sleep(6000);
    await resume();
    await sleep(1500);
    const b = await now();
    const passed = b.tick - a.tick, real = b.real - a.real;
    check(inRoom ? near(passed, real) : near(passed, real - 6000, 1200), `${what}: the time of the program ${inRoom ? 'goes on' : 'stood still'}`, `${passed} of ${real} ms`);
    check(near(b.off, 0), `${what}: date and time are right`, `${Math.round(b.off)} ms`);
  }
  await noErrors(t);
}

await run({
  ...Object.fromEntries(BUILDS.map((b) => [`tone ${b} wine6`, () => tone(b, 'wine6')])),
  'tone mt wine11': () => tone('mt', 'wine11'),
  ...Object.fromEntries(BUILDS.flatMap((b) => [[`clock ${b} alone`, () => clock(b, false)], [`clock ${b} in a room`, () => clock(b, true)]])),

  ...Object.fromEntries([['mt', 'wine6'], ['st', 'wine6'], ['mt', 'wine11']].map(([b, wine]) => [`network cards ${b} ${wine}`, async () => {
    const t = await tab();
    await enterRoom(t, 'Anna', randomRoom());
    await start(t, 'cards.exe', cardsExe(), b, wine);
    await t.until(`FS.readFile('/d_drive/cards.bin').length === 1528`);
    // Result and size, then INTERFACE_INFO (76 bytes): flags (2: broadcast), address, broadcast address, mask.
    const cards = await read(t, 'cards.bin', `(v.getInt32(0, true) ? [] : Array.from({ length: v.getUint32(4, true) / 76 }, (_, i) => {
      const at = 8 + i * 76, ip = (o) => [0, 1, 2, 3].map((k) => v.getUint8(at + o + k)).join('.');
      return (v.getUint32(at, true) & 2 ? 'broadcast ' : '') + ip(8) + ' ' + ip(56); }))`);
    check(cards.includes('broadcast 192.168.78.1 255.255.255.0'), 'Windows lists the network card of the room', cards.join(', '));
    await noErrors(t);
  }])),

  async 'network: pause while the other one sends, lost connection'() {
    const room = randomRoom(), B = await relayProxy();
    const a = await tab(), b = await tab();
    await enterRoom(a, 'Anna', room);
    await enterRoom(b, 'Ben', room, B.url);
    await start(a, 'net.exe', networkExe(), 'mt');
    await start(b, 'net.exe', networkExe(), 'mt');
    for (const t of [a, b]) await t.until(`FS.readFile('/d_drive/net.bin').length === 4`);
    await sleep(3000);
    const count = (t) => read(t, 'net.bin', 'v.getUint32(0, true)');
    const perSecond = async (t) => { const n = await count(t); await sleep(3000); return (await count(t) - n) / 3; };
    const both = async (what) => {
      const [x, y] = await Promise.all([perSecond(a), perSecond(b)]);
      check(x > 22 && y > 22, what, `${x.toFixed()} and ${y.toFixed()} datagrams/s, about 20 of them own ones`);
    };
    await both('both receive each other');
    await b.click('btn-pause');
    await sleep(8000);
    check(await perSecond(b) === 0, 'paused');
    check(await Promise.race([b.ev('1 + 1'), sleep(4000)]) === 2, 'the page is not frozen');
    await b.click('btn-pause');
    await sleep(2000);
    await both('both receive each other after the pause');
    B.cut();
    await b.until(`document.getElementById('np-stop').hidden && !document.getElementById('np-room').hidden`);
    await sleep(3000);
    await both('both receive each other after a lost connection');
    await noErrors(a);
    await noErrors(b);
  },
});
