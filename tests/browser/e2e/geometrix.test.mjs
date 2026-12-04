// Geometrix (Game Boy Color, EmulatorJS): title, game mode, the board; the cursor moves.
// Notes: README.md in this folder.
import { finish, keys, reacts, run, sleep, solo } from './game.mjs';

const SCREEN = { width: 160, height: 144 }; // the Game Boy picture

await run({
  async 'geometrix'() {
    const t = await solo('geometrix');
    await sleep(6000);
    for (const k of ['Enter', 'Z']) { await keys(t, [k]); await sleep(3000); }
    // Only the board: the clock below runs by itself.
    await reacts(t, () => keys(t, ['Right']), 'the cursor moves', 1500, [0, 0, 160, 120], SCREEN);
    await finish('geometrix', t);
  },
});
