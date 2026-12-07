// Warcraft: Orcs & Humans (DOS, js-dos): with the hot keys of the menus into the orc campaign.
// Its network game is not tested: see README.md in this folder.
import { finish, keys, reacts, run, sleep, solo } from './game.mjs';

await run({
  async 'warcraft'() {
    const t = await solo('warcraft');
    await sleep(10000);
    await keys(t, ['S']); // Start a new game
    await sleep(4000);
    await keys(t, ['S']); // Single Player
    await sleep(4000);
    await reacts(t, () => keys(t, ['O']), 'the orc campaign starts', 6000);
    await finish('warcraft', t);
  },
});
