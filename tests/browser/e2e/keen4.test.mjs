// Commander Keen 4 (DOS, js-dos): through the menu (New Game, normal) onto the world map; Keen walks.
// Notes: README.md in this folder.
import { finish, keys, reacts, run, sleep, solo } from './game.mjs';

await run({
  async 'keen4'() {
    const t = await solo('keen4');
    await sleep(8000);
    // "Press a key" -> title -> main menu -> New Game -> normal game -> the story text -> the map
    for (const k of ['Enter', 'Enter', 'Enter', 'Enter', 'Enter']) { await keys(t, [k]); await sleep(3000); }
    await sleep(2000);
    await reacts(t, () => keys(t, ['Left', 'Down'], 900), 'Keen walks on the map');
    await finish('keen4', t);
  },
});
