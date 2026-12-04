// Helpers for the end-to-end tests: two players in two tabs of one browser, in a room over the relay.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DIALOG, RUNNING, check, enterRoom, pressDialog, randomRoom, sleep, startDemo, tab, tmp } from '../lib.mjs';

export { check, run, sleep, tmp } from '../lib.mjs';

const KEYS = {
  Enter: ['Enter', 13], Escape: ['Escape', 27], Space: ['Space', 32, ' '], Control: ['ControlLeft', 17], Tab: ['Tab', 9],
  Up: ['ArrowUp', 38, 'ArrowUp'], Down: ['ArrowDown', 40, 'ArrowDown'], Left: ['ArrowLeft', 37, 'ArrowLeft'], Right: ['ArrowRight', 39, 'ArrowRight'],
};

/** Presses keys one after the other: names from KEYS, or single letters and digits. */
export async function keys(t, names, hold = 150) {
  await t.show();
  for (const name of names) {
    const [code, number, key = name] = KEYS[name] ?? [/\d/.test(name) ? `Digit${name}` : `Key${name.toUpperCase()}`, name.toUpperCase().charCodeAt(0)];
    const event = { key, code, windowsVirtualKeyCode: number };
    const text = key.length === 1 ? { text: key } : {};
    await t.cmd('Input.dispatchKeyEvent', { type: 'keyDown', ...event, ...text });
    await sleep(hold);
    await t.cmd('Input.dispatchKeyEvent', { type: 'keyUp', ...event });
    await sleep(150);
  }
}

/**
 * Where the picture of the program is on the page: the largest visible canvas (or v86's text screen
 * while a PC is in text mode), without black borders.
 */
async function frame(t, width, height) {
  const r = await t.ev(`(() => {
    const all = [...document.querySelectorAll('#run canvas, #run .v86-text')].filter((c) => c.offsetParent).map((c) => c.getBoundingClientRect());
    const r = all.sort((a, b) => b.width * b.height - a.width * a.height)[0];
    return { x: r.x, y: r.y, w: r.width, h: r.height, sx: scrollX, sy: scrollY };
  })()`);
  const scale = Math.min(r.w / width, r.h / height);
  return { x: r.x + (r.w - width * scale) / 2, y: r.y + (r.h - height * scale) / 2, scale, sx: r.sx, sy: r.sy };
}

/** Clicks at a position in the program's own pixels (its screen is width x height); button 'right' too. */
export async function click(t, x, y, { width = 800, height = 600, button = 'left' } = {}) {
  await t.show();
  const f = await frame(t, width, height);
  for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
    await t.cmd('Input.dispatchMouseEvent', { type, x: f.x + x * f.scale, y: f.y + y * f.scale, button: type === 'mouseMoved' ? 'none' : button, clickCount: 1 });
    await sleep(200);
  }
  await sleep(1200);
}

/** A picture (PNG, base64) of a part of the program's screen: [x, y, width, height] in its own pixels. */
export async function picture(t, [x, y, w, h], { width = 320, height = 240 } = {}) {
  await t.show();
  const f = await frame(t, width, height);
  // The clip is in the coordinates of the document, not of the window.
  const clip = { x: f.sx + f.x + x * f.scale, y: f.sy + f.y + y * f.scale, width: w * f.scale, height: h * f.scale, scale: 1 };
  return (await t.cmd('Page.captureScreenshot', { format: 'png', clip })).data;
}

/**
 * The picture of an area once it stands still (two pictures 0.4 s apart are the same). A flash of
 * the screen (hit, pickup) or a dead player who is still falling does not count. null: never still.
 */
export async function still(t, area, opts, ms = 15000) {
  let last = await picture(t, area, opts);
  for (const end = Date.now() + ms; Date.now() < end;) {
    await sleep(400);
    const now = await picture(t, area, opts);
    if (now === last) return now;
    last = now;
  }
  return null;
}

/**
 * A shot in a shooter: the ammo display (area) changes. Before it the player is brought back to
 * life (Space, also "use" in all three games) in case the monsters already killed him.
 */
export async function shoot(t, area, what) {
  await keys(t, ['Space']);
  await sleep(1500);
  for (let i = 0; i < 3; i++) {
    const before = await still(t, area);
    await keys(t, ['Control'], 250);
    await sleep(800);
    const after = await still(t, area);
    if (before && after && before !== after) {
      check(true, what);
      return;
    }
    await keys(t, ['Space']); // perhaps dead: back to life, try again
    await sleep(2000);
  }
  check(false, what, 'the ammo display did not change');
}

/** Presses the keys again and again (up to 10 times) until the area looks different. */
export async function untilChanged(t, area, names) {
  const before = await still(t, area);
  for (let i = 0; i < 10; i++) {
    await keys(t, names);
    await sleep(1500);
    const now = await still(t, area);
    if (now && now !== before) return true;
  }
  return false;
}

/** Saves a screenshot of the page in the folder that the test prints at its end. */
export async function shot(t, name) {
  await t.show();
  writeFileSync(join(tmp, `${name}.png`), Buffer.from((await t.cmd('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
}

/**
 * Two players enter a room; with a demo the first one starts it and the second one presses "Join".
 * A game for one player (no `multiplayer` in demos.json) is not offered: the second one starts it himself.
 */
export async function players(demo) {
  const room = randomRoom(), a = await tab(), b = await tab();
  await enterRoom(a, 'Anna', room);
  await enterRoom(b, 'Ben', room);
  await a.until(`document.querySelectorAll('#np-members li').length === 2`);
  // Counts what the other player sends, as proof that the game really uses the relay.
  for (const t of [a, b]) {
    await t.ev(`(async () => { window.__packets = 0; (await import('./js/lobby.js')).client.addEventListener('packet', () => { window.__packets++; }); })()`);
  }
  if (demo) {
    await a.show();
    await startDemo(a, demo);
    await b.show();
    const multiplayer = await b.ev(`fetch('demos/demos.json').then((r) => r.json()).then((l) => Boolean(l.find((d) => d.id === ${JSON.stringify(demo)})?.multiplayer))`);
    if (multiplayer) {
      await b.until(DIALOG);
      await b.ev(pressDialog('Join'));
    } else {
      await a.until(RUNNING, 120000);
      await startDemo(b, demo);
    }
    await b.until(RUNNING, 120000);
    await a.until(RUNNING, 120000);
    for (const t of [a, b]) {
      await t.show();
      await t.ev(`document.querySelector('#run canvas:not([hidden]), #run .ejs_canvas')?.scrollIntoView({ block: 'center' })`);
    }
  }
  return [a, b];
}

/** One player starts a demo alone (no room): for the games for one player. */
export async function solo(demo) {
  const t = await tab();
  await t.show();
  await startDemo(t, demo);
  await t.until(RUNNING, 180000);
  await t.ev(`document.querySelector('#run canvas:not([hidden]), #run .ejs_canvas')?.scrollIntoView({ block: 'center' })`);
  return t;
}

/** The whole picture of the program once it stands still (see still). */
export const screen = (t, ms) => still(t, [0, 0, 320, 240], undefined, ms);

/**
 * Does something and checks that the program's picture changes: the program reacts to the input.
 * Compares still pictures where the program stands still, else two plain pictures. wait: time the
 * program needs for its answer (e.g. a new window).
 */
export async function reacts(t, action, what, wait = 1500) {
  const now = async () => (await screen(t, 6000)) ?? picture(t, [0, 0, 320, 240]);
  const before = await now();
  await action();
  await sleep(wait);
  check(before !== await now(), what);
}

/** Both tabs get packets from the other one. */
export async function traffic(a, b, what = 'both get data from each other') {
  const n = [await a.ev('__packets'), await b.ev('__packets')];
  await sleep(3000);
  const x = await a.ev('__packets') - n[0], y = await b.ev('__packets') - n[1];
  check(x > 0 && y > 0, what, `${x} and ${y} packets in 3 s`);
}

/** Ends the test: no errors on the pages, closes the tabs. */
export async function finish(name, ...tabs) {
  for (const [i, t] of tabs.entries()) {
    await shot(t, `${name}-${i + 1}`);
    check(!t.errors().length, 'no errors in the page', t.errors().join(' | ').slice(0, 300));
    await t.close();
  }
  console.log(`  screenshots: ${join(tmp, `${name}-*.png`)}`);
}
