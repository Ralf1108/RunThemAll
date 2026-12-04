// Runs the end-to-end tests at the same time, each in its own browser, but at most SLOTS players
// at once (about 200-300 MB each): a multiplayer test has two players, a test of a game for one
// player one. Without names it runs CORE: per platform one test for one player and one multiplayer
// test (if the platform has one), the hardest game each; that is enough to check a change.
// --all runs the tests of every demo. Starts the web server once for all of them (a test that starts it
// itself would stop it at its end, while others still need it).
// A test that fails gets a second try at the end (see below); one that runs too long is stopped.
// node tests/browser/e2e/all.mjs             CORE, at most SLOTS players at the same time
// node tests/browser/e2e/all.mjs --all       every demo
// node tests/browser/e2e/all.mjs --serial    one after the other (if the computer is too slow)
// node tests/browser/e2e/all.mjs --no-retry  no second try
// node tests/browser/e2e/all.mjs doom nova   only these
import { spawn } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..', '..', '..');
const SITE = 'http://localhost:8080/';
const up = () => fetch(SITE).then((r) => r.ok, () => false);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let server;
if (!await up()) {
  server = spawn(process.execPath, [join(ROOT, 'scripts', 'serve.mjs')], { stdio: 'ignore' });
  for (let i = 0; i < 50 && !await up(); i++) await sleep(200);
}

const SLOTS = 5;
/** Per platform the hardest game, for one player and in multiplayer. */
const CORE = [
  'reactos', // operating systems (v86): the longest boot, then a dialog
  'blobby', 'openttd', // Windows 32 bit: Wine 11 with Direct3D; Wine 6 with the virtual LAN
  'cotw2', // Windows 3.x
  'fateofatlantis', 'duke3d', // DOS: mouse and keys; IPX network through COMMIT
  'trex64', 'paddws', // C64: disk image; cartridge in lockstep
  'rooftoprun', // Super Nintendo
  'dabg', // NES: lockstep, both controllers, A+B at the same time
  'big2small', // Game Boy: the longest way into the game
];
/** A test that runs longer than this is stopped (with its browser) and counts as failed. */
const LIMIT = 10 * 60 * 1000;
const wanted = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const pick = wanted.length ? wanted : process.argv.includes('--all') ? null : CORE;
const files = readdirSync(HERE).filter((f) => f.endsWith('.test.mjs'))
  .filter((f) => !pick || pick.includes(f.replace('.test.mjs', ''))).sort();
/** Players of a test: two when it uses players() (host and guest), else one. */
const weight = (f) => (/\bplayers\(/.test(readFileSync(join(HERE, f), 'utf8')) ? 2 : 1);
const start = Date.now();

/** Stops a test and everything it started (its browser too). */
function stop(child) {
  if (process.platform === 'win32') spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore' });
  else child.kill('SIGKILL');
}

/** Runs one test file; its output lines get the name of the game in front. */
function runOne(file) {
  const name = file.replace('.test.mjs', '');
  return new Promise((done) => {
    const child = spawn(process.execPath, [join(HERE, file)], { stdio: ['ignore', 'pipe', 'pipe'] });
    const timer = setTimeout(() => {
      console.log(`[${name}] stopped: still running after ${LIMIT / 60000} minutes`);
      stop(child);
    }, LIMIT);
    let rest = '';
    const print = (data) => {
      const lines = (rest + data).split('\n');
      rest = lines.pop();
      for (const line of lines) console.log(`[${name}] ${line}`);
    };
    child.stdout.on('data', print);
    child.stderr.on('data', print);
    child.on('exit', (code) => {
      clearTimeout(timer);
      if (rest) console.log(`[${name}] ${rest}`);
      done({ name, ok: code === 0 });
    });
  });
}

/** Runs the files: at most SLOTS players at the same time, or one after the other with --serial. */
async function runAll(list) {
  const results = [];
  if (process.argv.includes('--serial')) {
    for (const f of list) results.push(await runOne(f));
    return results;
  }
  // The tests with two players first, so that they do not wait at the end.
  const queue = [...list].sort((a, b) => weight(b) - weight(a));
  let free = SLOTS;
  await new Promise((allDone) => {
    let running = 0;
    const next = () => {
      if (!queue.length && !running) return allDone();
      for (let i = 0; i < queue.length; i++) {
        const w = weight(queue[i]);
        if (w > free) continue;
        const [f] = queue.splice(i--, 1);
        free -= w;
        running++;
        runOne(f).then((r) => { results.push(r); free += w; running--; next(); });
      }
    };
    next();
  });
  return results;
}

const results = await runAll(files);
// With many browsers at once the computer is busy and a game can be too slow for the waiting times of
// its test. The failed ones get a second try, now with the computer less busy; the summary says so.
const failed = results.filter((r) => !r.ok).map((r) => `${r.name}.test.mjs`);
if (failed.length && !process.argv.includes('--no-retry')) {
  console.log(`\nSecond try: ${failed.map((f) => f.replace('.test.mjs', '')).join(', ')}`);
  for (const r of await runAll(failed)) Object.assign(results.find((x) => x.name === r.name), { ok: r.ok, second: r.ok });
}

server?.kill();
console.log(`\n${Math.round((Date.now() - start) / 1000)} s`);
for (const r of results) console.log(`${r.ok ? 'ok    ' : 'FAILED'} ${r.name}${r.second ? ' (on the second try)' : ''}`);
process.exit(results.every((r) => r.ok) ? 0 : 1);
