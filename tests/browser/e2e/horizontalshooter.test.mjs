// Horizontal Shooter (Super Nintendo, EmulatorJS): the ship flies up and down.
// Notes: README.md in this folder.
import { finish, keys, reacts, run, sleep, solo } from './game.mjs';

await run({
  async 'horizontalshooter'() {
    const t = await solo('horizontalshooter');
    await sleep(15000); // the first game is over by itself (nobody steers)
    await keys(t, ['Enter']); // Start twice: a new game
    await sleep(3000);
    await keys(t, ['Enter']);
    await sleep(1000);
    await reacts(t, () => keys(t, ['Up'], 800), 'the ship moves');
    await finish('horizontalshooter', t);
  },
});
