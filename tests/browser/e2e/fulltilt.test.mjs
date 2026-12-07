// Full Tilt! Pinball demo, the table "Space Cadet" (Windows, Boxedwine): F2 starts a game.
// Notes: README.md in this folder.
import { finish, keys, reacts, run, sleep, solo } from './game.mjs';

await run({
  async 'fulltilt'() {
    const t = await solo('fulltilt');
    await sleep(40000);
    await reacts(t, () => keys(t, ['F2']), 'F2: a new game, the display says "Player 1"', 4000);
    await finish('fulltilt', t);
  },
});
