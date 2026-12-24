// On a phone screen: typing with the virtual keyboard (letters, Shift and signs) and the fullscreen of browsers
// that have none for a part of the page (iPhone).
import { check, DIALOG, run, RUNNING, sleep, startDemo, tab } from './lib.mjs';

const inside = (id) => `(() => { const r = document.getElementById('${id}').getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round); })()`;

await run({
  async 'phone: keyboard and fullscreen'() {
    const t = await tab();
    await t.cmd('Emulation.setDeviceMetricsOverride', { width: 360, height: 740, deviceScaleFactor: 1, mobile: true });
    await t.show();
    await startDemo(t, 'dosbox');
    await t.until(RUNNING);
    await sleep(4000);

    await t.click('btn-keys');
    const press = (label) => t.ev(`(async () => {
      const key = [...document.querySelectorAll('#keys-panel .key')].find((b) => b.textContent === ${JSON.stringify(label)});
      if (!key.offsetParent) throw new Error('key not visible: ' + key.textContent);
      key.click();
      await new Promise((r) => setTimeout(r, 200));
    })()`);
    await press('ABC');
    // ECHO HI>AB.C writes a file: seen in the list of changed files.
    for (const key of [...'ECHO', 'Space', ...'HI', 'Shift', '.', ...'AB', '.', 'C', 'Enter']) await press(key);
    await sleep(1500);
    check(await t.ev('document.documentElement.scrollWidth') === 360, 'the page is not wider than the screen');
    const [, top, , bottom] = await t.ev(inside('screen'));
    check(bottom <= 740, 'keyboard and picture are on the screen together', `picture from ${top} to ${bottom}`);
    await t.click('btn-changes');
    await t.until(DIALOG);
    const files = await t.ev(`[...document.querySelectorAll('#msg-files li')].map((li) => li.textContent).join()`);
    check(/(^|\/)AB\.C$/i.test(files), 'the typed DOS command wrote its file', files || 'no file');
    await t.ev(`document.querySelector('#msg-actions button').click()`);

    await t.ev('delete Element.prototype.requestFullscreen');
    await t.click('btn-fullscreen');
    await sleep(500);
    const full = await t.ev(inside('screen'));
    check(full.join() === '0,0,360,740', 'without fullscreen of the browser the picture fills the window', full.join());
    await t.click('btn-unfill');
    await sleep(300);
    check((await t.ev(inside('screen')))[1] > 0, '× leaves it again');
    check(t.errors().length === 0, 'no errors on the page', t.errors().join(' | '));
  },
});
