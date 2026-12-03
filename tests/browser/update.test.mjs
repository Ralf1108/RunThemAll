// The site is updated while the browser still has files of the old version in its cache (GitHub
// Pages allows 10 minutes). The service worker must see to it that no old module is used.

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { check, run, sleep, tab } from './lib.mjs';

const SITE_DIR = new URL('../../site/', import.meta.url);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json' };

await run({
  async 'update of the site'() {
    let old = true;
    const server = createServer(async (req, res) => {
      const path = new URL(req.url, 'http://localhost').pathname.slice(1) || 'index.html';
      try {
        // The "old" lobby.js has none of the exports that app.js needs.
        const data = old && path === 'js/lobby.js' ? 'export {};' : await readFile(new URL(path, SITE_DIR));
        res.writeHead(200, { 'Content-Type': TYPES[extname(path)] ?? 'application/octet-stream', 'Cache-Control': 'max-age=600' });
        res.end(data);
      } catch { res.writeHead(404).end(); }
    });
    await new Promise((r) => { server.listen(0, r); });
    const t = await tab(`http://localhost:${server.address().port}/`);
    await t.until('crossOriginIsolated && document.readyState === "complete"');
    await sleep(1000);
    check(await t.ev(`document.querySelectorAll('.demo-tile').length`) === 0, 'the page with the old module does not start');
    old = false;
    await t.cmd('Page.reload');
    await sleep(1000);
    const tiles = await t.until(`document.querySelectorAll('.demo-tile').length`, 10000).catch(() => 0);
    check(tiles > 0, 'after the update a normal reload is enough', `${tiles} tiles`);
    check(await t.ev('crossOriginIsolated'), 'still cross-origin isolated');
    await t.click('btn-multiplayer');
    check(await t.ev(`!document.getElementById('multiplayer').hidden`), 'the button Multiplayer works');
    await t.close();
    server.close();
  },
});
