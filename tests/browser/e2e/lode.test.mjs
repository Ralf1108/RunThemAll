// Lode Runner: The Legend Returns (Windows 3.x, Boxedwine): from the menu into the first level.
// Notes: README.md in this folder.
import { click, finish, reacts, run, sleep, solo } from './game.mjs';

await run({
  async 'lode'() {
    const t = await solo('lode');
    await sleep(55000); // the menu comes late
    await reacts(t, () => click(t, 90, 157, { width: 320, height: 240 }), 'the one-player button: the first level', 8000);
    await finish('lode', t);
  },
});
