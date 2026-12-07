// Lemmings (DOS, js-dos): F1 starts the game, a click on the level card starts the level.
// Notes: README.md in this folder.
import { check, click, finish, keys, picture, run, sleep, solo } from './game.mjs';

const SCREEN = { width: 320, height: 240 };
const SKILLS = [0, 215, 320, 25]; // the bar with the skills, only there in a level

await run({
  async 'lemmings'() {
    const t = await solo('lemmings');
    await sleep(6000);
    const title = await picture(t, SKILLS);
    await keys(t, ['F1']); // 1 player
    await sleep(4000);
    await click(t, 160, 120, SCREEN); // "Press mouse button to continue"
    await sleep(5000);
    check(title !== await picture(t, SKILLS), 'the level runs after F1 and a click');
    await finish('lemmings', t);
  },
});
