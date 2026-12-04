// Tiny Core Linux (operating systems, v86): boots to the desktop, which reacts to the mouse.
// Notes: README.md in this folder.
import { click, finish, reacts, run, sleep, solo } from './game.mjs';

const SCREEN = { width: 320, height: 240 }; // positions as parts of the screen

await run({
  async 'tinycore'() {
    const t = await solo('tinycore');
    await sleep(150000); // boots in about 90 s, slower when many tests run
    await reacts(t, () => click(t, 160, 231, SCREEN), 'a click on the dock', 15000); // the dock at the bottom; the program can take long to open when many tests run
    await finish('tinycore', t);
  },
});
