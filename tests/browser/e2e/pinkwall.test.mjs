// Pink Wall (Super Nintendo, EmulatorJS): Start (Enter) on the title starts the game.
// Notes: README.md in this folder.
import { finish, keys, reacts, run, sleep, solo } from './game.mjs';

await run({
  async 'pinkwall'() {
    const t = await solo('pinkwall');
    await sleep(6000);
    await reacts(t, () => keys(t, ['Enter']), 'Start begins the game');
    await finish('pinkwall', t);
  },
});
