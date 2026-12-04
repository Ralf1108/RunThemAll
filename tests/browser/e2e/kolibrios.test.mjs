// KolibriOS (operating systems, v86): boots to the desktop; a right click opens its menu.
// Notes: README.md in this folder.
import { click, finish, reacts, run, sleep, solo } from './game.mjs';

const SCREEN = { width: 320, height: 240 }; // positions as parts of the screen

await run({
  async 'kolibrios'() {
    const t = await solo('kolibrios');
    await sleep(40000);
    await reacts(t, () => click(t, 160, 120, { ...SCREEN, button: 'right' }), 'the desktop menu opens');
    await finish('kolibrios', t);
  },
});
