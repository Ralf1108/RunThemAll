// Helpers for the browser tests: a headless Edge or Chrome driven over the DevTools protocol (no
// packages needed), the local web server, and a proxy that cuts the connection to the relay.
//
// Environment: BROWSER (path of msedge, chrome or chromium), RELAY (default ws://localhost:8090).

import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const SITE = 'http://localhost:8080/';
export const RELAY = process.env.RELAY ?? 'ws://localhost:8090';
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const tmp = mkdtempSync(join(tmpdir(), 'runthemall-test-'));

const BROWSERS = [
  process.env.BROWSER,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/microsoft-edge',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].filter(Boolean);

// In every page: counts pictures drawn, keeps the real visibility, and listens to the sound level.
const PROBE = `window.__n = 0; {
  const count = (proto, names) => { for (const n of names) { const o = proto[n]; proto[n] = function (...a) { window.__n++; return o.apply(this, a); }; } };
  count(CanvasRenderingContext2D.prototype, ['putImageData', 'drawImage']);
  count(ImageBitmapRenderingContext.prototype, ['transferFromImageBitmap']);
  for (const P of [WebGLRenderingContext, WebGL2RenderingContext]) count(P.prototype, ['drawArrays', 'drawElements']);
  const meters = [], connect = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (to, ...rest) {
    if (to instanceof AudioDestinationNode && !(this instanceof ConstantSourceNode)) {
      const meter = new AnalyserNode(to.context, { fftSize: 8192 });
      connect.call(this, meter);
      meters.push(meter);
    }
    return connect.call(this, to, ...rest);
  };
  window.__level = () => Math.max(0, ...meters.map((m) => { const f = new Float32Array(8192); m.getFloatTimeDomainData(f); return f.reduce((x, v) => Math.max(x, Math.abs(v)), 0); }));
}
window.__hidden = () => Object.getOwnPropertyDescriptor(Document.prototype, 'hidden').get.call(document);`;

const children = [];
let port = 0;

async function startServer() {
  if (await fetch(SITE).then((r) => r.ok, () => false)) return;
  children.push(spawn(process.execPath, [join(ROOT, 'scripts', 'serve.mjs')], { stdio: 'ignore' }));
  for (let i = 0; i < 50; i++) {
    if (await fetch(SITE).then((r) => r.ok, () => false)) return;
    await sleep(200);
  }
  throw new Error(`No web server on ${SITE}`);
}

async function startBrowser() {
  const exe = BROWSERS.find((b) => existsSync(b));
  if (!exe) throw new Error('No Edge or Chrome found: set BROWSER to its path.');
  port = 9300 + Math.floor(Math.random() * 600);
  children.push(spawn(exe, ['--headless=new', `--remote-debugging-port=${port}`, '--window-size=1400,1000', '--no-first-run',
    '--autoplay-policy=no-user-gesture-required', `--user-data-dir=${join(tmp, 'profile')}`, 'about:blank'], { stdio: 'ignore' }));
  for (let i = 0; i < 100; i++) {
    if (await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.ok, () => false)) return;
    await sleep(200);
  }
  throw new Error('The browser did not start.');
}

/** A tab. ev() runs code in the page, until() waits for a true result, show() brings it to the front. */
export async function tab(url = SITE) {
  const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => { socket.onopen = r; });
  let id = 0;
  const waiting = new Map();
  const errors = [];
  const cmd = (method, params = {}) => new Promise((r) => {
    waiting.set(++id, r);
    socket.send(JSON.stringify({ id, method, params }));
  });
  socket.onmessage = (m) => {
    const d = JSON.parse(m.data);
    waiting.get(d.id)?.(d.result ?? d.error);
    waiting.delete(d.id);
    if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text);
    if (d.method === 'Page.javascriptDialogOpening') cmd('Page.handleJavaScriptDialog', { accept: true });
  };
  await cmd('Runtime.enable');
  await cmd('Page.enable');
  await cmd('Page.addScriptToEvaluateOnNewDocument', { source: PROBE });
  const ev = async (expression) => {
    const r = await cmd('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result?.value;
  };
  const until = async (expression, ms = 60000) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(250)) {
      const v = await ev(expression).catch(() => null); // the page may be loading
      if (v) return v;
    }
    throw new Error(`timeout: ${expression}`);
  };
  await cmd('Page.navigate', { url });
  if (url.startsWith(SITE)) await until(`document.querySelectorAll('.demo-tile').length`);
  return {
    cmd, ev, until,
    /** Uncaught errors; a wake lock refused in a hidden tab is none. */
    errors: () => errors.filter((e) => !/WakeLock/.test(e)),
    show: async () => { await cmd('Page.bringToFront'); await sleep(500); },
    /** Pictures per second. */
    async rate(ms = 3000) { const n = await ev('__n'); await sleep(ms); return (await ev('__n') - n) / ms * 1000; },
    level: () => ev('__level()'),
    click: (elementId) => ev(`document.getElementById(${JSON.stringify(elementId)}).click()`),
    text: (elementId) => ev(`document.getElementById(${JSON.stringify(elementId)}).textContent.trim()`),
    shot: async (file) => writeFileSync(join(tmp, file), Buffer.from((await cmd('Page.captureScreenshot', { format: 'png' })).data, 'base64')),
    close: () => fetch(`http://127.0.0.1:${port}/json/close/${target.id}`),
    /** Opens a file as "Open files" does. */
    async openFile(path) {
      await cmd('DOM.enable');
      const { root } = await cmd('DOM.getDocument');
      const { nodeId } = await cmd('DOM.querySelector', { nodeId: root.nodeId, selector: '#input-files' });
      await cmd('DOM.setFileInputFiles', { nodeId, files: [path] });
      await sleep(1500);
    },
  };
}

export const RUNNING = `document.getElementById('loader').hidden && !document.getElementById('run').hidden`;
export const DIALOG = `(document.getElementById('msg-dialog').open ? document.getElementById('msg-title').textContent : '')`;
export const pressDialog = (label) => `[...document.querySelectorAll('#msg-actions button')].find((b) => b.textContent === ${JSON.stringify(label)}).click()`;

/** Starts a demo by its ID from demos/demos.json. */
export async function startDemo(t, id) {
  const found = await t.ev(`(async () => {
    const list = await (await fetch('demos/demos.json')).json();
    const title = (list.demos ?? list).find((d) => d.id === ${JSON.stringify(id)}).title;
    for (const tile of document.querySelectorAll('.demo-tile')) {
      if (tile.getAttribute('aria-expanded') !== 'true') tile.click();
      const item = [...document.querySelectorAll('.demo-item')].find((b) => b.querySelector('.demo-name').textContent === title);
      if (item) { item.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); return true; }
    }
    // In a room the list shows only the multiplayer demos: show all and look again.
    const all = document.getElementById('demos-room-toggle');
    if (all?.offsetParent && all.textContent === 'Show all demos') {
      all.click();
      for (const tile of document.querySelectorAll('.demo-tile')) {
        if (tile.getAttribute('aria-expanded') !== 'true') tile.click();
        const item = [...document.querySelectorAll('.demo-item')].find((b) => b.querySelector('.demo-name').textContent === title);
        if (item) { item.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); return true; }
      }
    }
    return false;
  })()`);
  if (!found) throw new Error(`Demo ${id} not found on the page`);
}

export async function enterRoom(t, name, room, relay = RELAY) {
  await t.ev(`(() => {
    if (document.getElementById('multiplayer').hidden) document.getElementById('btn-multiplayer').click();
    const set = (id, v) => { document.getElementById(id).value = v; };
    set('np-name', ${JSON.stringify(name)}); set('np-code', ${JSON.stringify(room)});
    set('np-password', 'a-test-password-77'); set('np-relay', ${JSON.stringify(relay)});
    document.getElementById('np-setup').requestSubmit();
  })()`);
  await t.until(`!document.getElementById('np-room').hidden`);
}

export const randomRoom = () => `test-${Math.random().toString(36).slice(2, 10)}`;

/** A proxy to the relay: cut() ends all connections; while `down` is true it accepts none. */
export async function relayProxy() {
  const { hostname, port: relayPort } = new URL(RELAY);
  const sockets = new Set();
  const proxy = { down: false, url: '', cut: () => { for (const s of sockets) s.destroy(); } };
  const server = net.createServer((client) => {
    if (proxy.down) { client.destroy(); return; }
    const relay = net.connect(Number(relayPort) || 80, hostname);
    for (const s of [client, relay]) {
      sockets.add(s);
      s.on('error', () => {});
      s.on('close', () => { sockets.delete(s); client.destroy(); relay.destroy(); });
    }
    client.pipe(relay).pipe(client);
  });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  proxy.url = `ws://localhost:${server.address().port}`;
  return proxy;
}

// --- test runner ------------------------------------------------------------------------------

let failed = 0;
export function check(ok, what, detail = '') {
  if (!ok) failed++;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${what}${detail === '' ? '' : ` (${detail})`}`);
}

/**
 * Runs the tests of a file one after the other; arguments on the command line pick some by name.
 * @param {{[name:string]: () => Promise<void>}} tests
 */
export async function run(tests) {
  const wanted = process.argv.slice(2);
  try {
    await startServer();
    await startBrowser();
    for (const [name, test] of Object.entries(tests)) {
      if (wanted.length && !wanted.some((w) => name.includes(w))) continue;
      console.log(name);
      await test().catch((err) => check(false, err.message));
    }
  } catch (err) { check(false, err.message); }
  for (const c of children) c.kill();
  await sleep(1000);
  try { rmSync(join(tmp, 'profile'), { recursive: true, force: true }); } catch { /* still in use */ }
  console.log(failed ? `${failed} failed` : 'all ok');
  process.exit(failed ? 1 : 0);
}
