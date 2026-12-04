// Castle of the Winds 2 (Windows 3.x, Boxedwine): from the title to a new character.
// Notes: README.md in this folder.
import { finish, keys, reacts, run, sleep, solo } from './game.mjs';

await run({
  async 'cotw2'() {
    const t = await solo('cotw2');
    await sleep(30000); // loading and the title picture
    await keys(t, ['Enter']); // the first key only brings the window to the front
    await sleep(8000);
    await reacts(t, () => keys(t, ['Enter']), 'Enter on the title: a new character', 10000);
    await finish('cotw2', t);
  },
});
