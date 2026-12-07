// The activity light next to the emulator's name: green while the emulator draws, grey when no
// picture comes any more or the program is paused.
import { RUNNING, check, run, sleep, startDemo, tab } from './lib.mjs';

const state = (t) => t.ev(`document.getElementById('run-light').hidden ? 'hidden' : document.getElementById('run-light').dataset.state`);
const title = (t) => t.ev(`document.getElementById('run-light').title`);

/** A moving game: the light is green; paused it says so; afterwards green again. */
const moving = (id, warmUp) => async () => {
  const t = await tab();
  await t.show();
  check(await state(t) === 'hidden', 'no light on the start page');
  await startDemo(t, id);
  await t.until(RUNNING, 180000);
  await sleep(warmUp);
  check(await state(t) === 'ok', 'green while the game draws', await title(t));
  await t.click('btn-pause');
  await sleep(1500);
  check(await state(t) === 'paused', 'paused: the light says so', await title(t));
  await t.click('btn-pause');
  await sleep(2500);
  check(await state(t) === 'ok', 'green again after the pause', await title(t));
  check(!t.errors().length, 'no errors in the page', t.errors().join(' | ').slice(0, 300));
};

await run({
  'light: Doom (js-dos)': moving('doom', 12000),
  'light: Nova the Squirrel (EmulatorJS)': moving('nova', 8000),
  'light: Hyperoid (Boxedwine)': moving('hyperoid', 35000),
  // js-dos only draws when the picture changes: a menu that stands still turns the light grey.
  // Boxedwine, EmulatorJS and v86 draw all the time; there grey means that the emulator itself stopped.
  async 'light: The Incredible Machine (js-dos), a picture that stands still'() {
    const t = await tab();
    await t.show();
    await startDemo(t, 'incrediblemachine');
    await t.until(RUNNING, 180000);
    await sleep(60000); // the first screen of the demo, nothing moves
    check(await state(t) === 'still', 'grey after 20 s without a new picture', await title(t));
    check(/No new picture for \d+ s/.test(await title(t)), 'the tooltip says for how long');
    await t.click('run-light');
    check((await t.text('run-message')).startsWith('No new picture'), 'a click on the light shows the text below the picture');
  },
});
