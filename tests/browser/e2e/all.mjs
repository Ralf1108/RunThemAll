// Runs all end-to-end tests at the same time, each in its own browser. Starts the web server once
// for all of them (a test that starts it itself would stop it at its end, while others still need it).
// node tests/browser/e2e/all.mjs           all at the same time
// node tests/browser/e2e/all.mjs --serial  one after the other (if the computer is too slow)
import { spawn } from 'node:child_process';
import { readdirSync } from 'node:fs';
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

const files = readdirSync(HERE).filter((f) => f.endsWith('.test.mjs')).sort();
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
  results.push(...await Promise.all(files.map(runOne)));
}

server?.kill();
console.log(`\n${Math.round((Date.now() - start) / 1000)} s`);
for (const r of results) console.log(`${r.ok ? 'ok    ' : 'FAILED'} ${r.name}`);
process.exit(results.every((r) => r.ok) ? 0 : 1);
