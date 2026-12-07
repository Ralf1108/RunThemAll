// Tomb Raider (DOS, js-dos): New Game from the title; Lara walks in the City of Vilcabamba.
// Notes: README.md in this folder.
import { finish, keys, reacts, run, sleep, solo } from './game.mjs';

await run({
  async 'tombraider'() {
    const t = await solo('tombraider');
    await sleep(10000);
    await keys(t, ['Enter']); // the passport opens
    await sleep(4000);
    await keys(t, ['Enter']); // New Game
    await sleep(8000);
    await reacts(t, () => keys(t, ['Up'], 1500), 'Lara walks');
    await finish('tombraider', t);
  },
});
