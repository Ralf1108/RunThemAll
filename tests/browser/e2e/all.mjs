// Runs the end-to-end tests at the same time, each in its own browser, but at most SLOTS players
// at once (about 200-300 MB each, so about 3 GB in all): a multiplayer test has two players, a test
// of a game for one player one. Starts the web server once for all of them (a test that starts it
// itself would stop it at its end, while others still need it).
// node tests/browser/e2e/all.mjs           at the same time, at most SLOTS players
// node tests/browser/e2e/all.mjs --serial  one after the other (if the computer is too slow)
// node tests/browser/e2e/all.mjs doom nova only these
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

const SLOTS = 10;
const wanted = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const files = readdirSync(HERE).filter((f) => f.endsWith('.test.mjs'))
  .filter((f) => !wanted.length || wanted.includes(f.replace('.test.mjs', ''))).sort();
/** Players of a test: two when it uses players() (host and guest), else one. */
const weight = (f) => (/\bplayers\(/.test(readFileSync(join(HERE, f), 'utf8')) ? 2 : 1);
const start = Date.now();

/** Runs one test file; its output lines get the name of the game in front. */
function runOne(file) {
  const name = file.replace('.test.mjs', '');
  return new Promise((done) => {
    const child = spawn(process.execPath, [join(HERE, file)], { stdio: ['ignore', 'pipe', 'pipe'] });
    let rest = '';
    const print = (data) => {
      const lines = (rest + data).split('\n');
      rest = lines.pop();
      for (const line of lines) console.log(`[${name}] ${line}`);
    };
    child.stdout.on('data', print);
    child.stderr.on('data', print);
    child.on('exit', (code) => {
      if (rest) console.log(`[${name}] ${rest}`);
      done({ name, ok: code === 0 });
    });
  });
}

const results = [];
if (process.argv.includes('--serial')) {
  for (const f of files) results.push(await runOne(f));
} else {
  // The tests with two players first, so that they do not wait at the end.
  const queue = [...files].sort((a, b) => weight(b) - weight(a));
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
}

server?.kill();
console.log(`\n${Math.round((Date.now() - start) / 1000)} s`);
for (const r of results) console.log(`${r.ok ? 'ok    ' : 'FAILED'} ${r.name}`);
process.exit(results.every((r) => r.ok) ? 0 : 1);
