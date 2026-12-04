// BOT MANAGER (Super Nintendo, EmulatorJS): title, chapter 1 "Hello World"; the player changes the lane.
// Notes: README.md in this folder.
import { finish, keys, reacts, run, sleep, solo } from './game.mjs';

const SCREEN = { width: 256, height: 224 }; // the SNES picture

await run({
  async 'botmanager'() {
    const t = await solo('botmanager');
    await sleep(6000);
    for (const k of ['Enter', 'Enter']) { await keys(t, [k]); await sleep(3000); } // New life, Begin
    await reacts(t, () => keys(t, ['Right']), 'the player changes the lane', 1000, [0, 150, 256, 50], SCREEN);
    await finish('botmanager', t);
  },
});
