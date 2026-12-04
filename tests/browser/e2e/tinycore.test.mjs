// Tiny Core Linux (operating systems, v86): boots to the desktop, which reacts to the mouse.
// Notes: README.md in this folder.
import { click, finish, reacts, run, sleep, solo } from './game.mjs';

const SCREEN = { width: 320, height: 240 }; // positions as parts of the screen

await run({
  async 'tinycore'() {
    const t = await solo('tinycore');
    await sleep(90000);
    await reacts(t, () => click(t, 160, 231, SCREEN), 'a click on the dock'); // the dock at the bottom
    await finish('tinycore', t);
  },
});
