// Records the title screen of a demo for the demo list: the demo is started in a headless browser on
// the local site and its picture is saved as demos/pictures/<id>.webp (about 192 pixels wide).
// Only for demos without a cover, logo or icon; see demos/pictures/README.md.
//
//   node scripts/demo-pictures.mjs pinkwall ucity  these demos (the ones in WHEN)
//   SERIES=<folder> node scripts/demo-pictures.mjs ucity
//       a picture every second into that folder, to find the right waiting time
//
// Needs `npm run fetch`; the web server on port 8080 starts by itself. Look at every new picture:
// if it does not show the title, change the waiting time or the keys in WHEN below.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RUNNING, check, run, sleep, startDemo, tab } from '../tests/browser/lib.mjs';
import { keys } from '../tests/browser/e2e/game.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'demos', 'pictures');
const WIDTH = 192;

// When the title is on the screen: seconds after the start (wait), keys pressed `before` seconds
// after the start (names as in tests/browser/e2e/game.mjs), and optionally only a part of the screen
// (area: x, y, width, height as parts of 1). Found with SERIES. Demos not listed: DEFAULT.
const DEFAULT = { wait: 15 };
const WHEN = {
  pinkwall: { wait: 5 },
  ucity: { wait: 9 },
  dabg: { wait: 5 },
  rhde: { wait: 5 },
  geometrix: { wait: 4 },
  big2small: { before: 6, keys: ['Enter'], wait: 2 },
  paddws: { wait: 20 },
  rooftoprun: { wait: 5 },
  botmanager: { wait: 5 },
  witchnwiz: { before: 14, keys: ['Enter'], wait: 3 },
  twindragons: { before: 6, keys: ['Enter'], wait: 5 }, // the title is only text: the first level
};

// In the page: takes the area, cuts away the black border and makes the picture WIDTH pixels wide.
const SHRINK = (png, area = [0, 0, 1, 1]) => `(async () => {
  const img = new Image();
  img.src = 'data:image/png;base64,${png}';
  await img.decode();
  const [ax, ay, aw, ah] = ${JSON.stringify(area)}.map((v, i) => Math.round(v * (i % 2 ? img.height : img.width)));
  const c = new OffscreenCanvas(aw, ah), g = c.getContext('2d');
  g.drawImage(img, ax, ay, aw, ah, 0, 0, aw, ah);
  const d = g.getImageData(0, 0, aw, ah).data;
  // Count the not black pixels of each column and row (> 24: the emulators' borders are not quite black).
  // The outer 3 pixels do not count: at the round corners and edges of the screen the page shines through.
  const cols = new Array(aw).fill(0), rows = new Array(ah).fill(0);
  for (let y = 3; y < ah - 3; y++) for (let x = 3; x < aw - 3; x++) {
    const i = (y * aw + x) * 4;
    if (Math.max(d[i], d[i + 1], d[i + 2]) > 24) { cols[x]++; rows[y]++; }
  }
  const x0 = cols.findIndex((n) => n > 4), x1 = cols.findLastIndex((n) => n > 4);
  const y0 = rows.findIndex((n) => n > 4), y1 = rows.findLastIndex((n) => n > 4);
  if (x0 < 0 || y0 < 0) return null; // all black
  let x = x0, y = y0, w = x1 - x0 + 1, h = y1 - y0 + 1;
  // Only a small spot is not black (e.g. a logo): keep the whole screen around it.
  if (w * h < aw * ah / 4) { x = 0; y = 0; w = aw; h = ah; }
  const out = new OffscreenCanvas(${WIDTH}, Math.round(${WIDTH} * h / w));
  const o = out.getContext('2d');
  o.imageSmoothingQuality = 'high';
  o.drawImage(c, x, y, w, h, 0, 0, out.width, out.height);
  const blob = await out.convertToBlob({ type: 'image/webp', quality: 0.85 });
  return btoa(String.fromCharCode(...new Uint8Array(await blob.arrayBuffer())));
})()`;

/** The program's picture: the largest visible canvas (or v86's text screen), without the page's hints over it. */
async function picture(t, area) {
  await t.show();
  const r = await t.ev(`(() => {
    // Hide everything in #run without a screen inside (e.g. js-dos' "Click to capture mouse").
    if (!document.getElementById('picture-style')) document.head.append(Object.assign(document.createElement('style'), {
      id: 'picture-style',
      textContent: '#run :not(canvas):not(:has(canvas)):not(.v86-text):not(.v86-text *) { visibility: hidden !important; }',
    }));
    const all = [...document.querySelectorAll('#run canvas, #run .v86-text')].filter((c) => c.offsetParent).map((c) => c.getBoundingClientRect());
    const r = all.sort((a, b) => b.width * b.height - a.width * a.height)[0];
    return { x: r.x + scrollX, y: r.y + scrollY, width: r.width, height: r.height };
  })()`);
  const png = (await t.cmd('Page.captureScreenshot', { format: 'png', clip: { ...r, scale: 1 } })).data;
  return t.ev(SHRINK(png, area));
}

const demos = JSON.parse(readFileSync(join(ROOT, 'demos', 'demos.json'), 'utf8'));
const wanted = process.argv.slice(2);
if (!wanted.length) {
  // Most demos have a cover or logo instead (demos/pictures/README.md): never overwrite all.
  console.log('Name the demos, e.g.: node scripts/demo-pictures.mjs pinkwall ucity');
  process.exit(1);
}
mkdirSync(OUT, { recursive: true });

await run(Object.fromEntries(demos.filter((d) => wanted.includes(d.id)).map((demo) => [demo.id, async () => {
  const when = WHEN[demo.id] ?? DEFAULT;
  const t = await tab();
  await t.show();
  await startDemo(t, demo.id);
  await t.until(RUNNING, 180000);
  await t.ev(`document.querySelector('#run canvas:not([hidden]), #run .ejs_canvas')?.scrollIntoView({ block: 'center' })`);
  if (when.keys) {
    await sleep((when.before ?? 5) * 1000);
    await keys(t, when.keys);
  }
  if (process.env.SERIES) {
    mkdirSync(process.env.SERIES, { recursive: true });
    // Named by the seconds since the start (the same count as `wait`).
    for (const start = Date.now(); Date.now() - start < (when.wait + 20) * 1000; await sleep(700)) {
      const s = Math.round((Date.now() - start) / 1000);
      const webp = await picture(t, when.area);
      if (webp) writeFileSync(join(process.env.SERIES, `${demo.id}-${String(s).padStart(3, '0')}.webp`), Buffer.from(webp, 'base64'));
    }
  } else {
    await sleep(when.wait * 1000);
    const webp = await picture(t, when.area);
    check(!!webp, `${demo.id}: picture`, webp ? '' : 'the screen was black');
    if (webp) writeFileSync(join(OUT, `${demo.id}.webp`), Buffer.from(webp, 'base64'));
  }
  await t.close();
}])));
