// Dare to Dream (Windows 3.x, Boxedwine): the note about the screen size closes, the list of the three parts.
// Notes: README.md in this folder.
import { finish, keys, reacts, run, sleep, solo } from './game.mjs';

await run({
  async 'dare'() {
    const t = await solo('dare');
    await sleep(35000);
    await reacts(t, () => keys(t, ['Enter']), 'Enter closes the note: "Choose Your Fate"', 10000);
    await finish('dare', t);
  },
});
