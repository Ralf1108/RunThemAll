// Raptor (DOS, js-dos): through the logos into the main menu, New Mission; the pilot form takes a name.
// Notes: README.md in this folder.
import { finish, keys, reacts, run, sleep, solo } from './game.mjs';

await run({
  async 'raptor'() {
    const t = await solo('raptor');
    await sleep(8000);
    for (let i = 0; i < 3; i++) { await keys(t, ['Enter']); await sleep(3000); } // logos -> main menu
    await keys(t, ['Enter']); // New Mission: the form with name and call sign
    await sleep(4000);
    await reacts(t, () => keys(t, ['A', 'N', 'N', 'A']), 'the pilot form takes a name');
    await finish('raptor', t);
  },
});
