// Grand Theft Auto (DOS, js-dos): through the menu (Play, player, Liberty City) into the city; the player walks.
// Notes: README.md in this folder.
import { finish, keys, reacts, run, sleep, solo } from './game.mjs';

await run({
  async 'gta'() {
    const t = await solo('gta');
    await sleep(10000);
    await keys(t, ['Enter']); // Play
    await sleep(5000);
    await keys(t, ['Enter']); // the player
    await sleep(5000);
    await keys(t, ['Enter']); // Liberty City
    await sleep(10000);
    await reacts(t, () => keys(t, ['Up'], 1200), 'the player walks');
    await finish('gta', t);
  },
});
