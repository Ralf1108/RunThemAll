// Duke Nukem II (DOS, js-dos): through the menu (new game, episode 1, medium) into the first level; Duke walks.
// Notes: README.md in this folder.
import { finish, keys, reacts, run, sleep, solo } from './game.mjs';

await run({
  async 'duke2'() {
    const t = await solo('duke2');
    await sleep(8000);
    // Apogee logo -> intro -> main menu -> Start A New Game -> episode one -> skill
    for (let i = 0; i < 6; i++) { await keys(t, ['Enter']); await sleep(3000); }
    await sleep(5000);
    await reacts(t, () => keys(t, ['Right'], 900), 'Duke walks');
    await finish('duke2', t);
  },
});
