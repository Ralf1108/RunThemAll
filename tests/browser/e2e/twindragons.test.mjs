// Twin Dragons (NES, EmulatorJS): Start on the title, the level begins; the dragon walks.
// Notes: README.md in this folder.
import { finish, keys, reacts, run, sleep, solo } from './game.mjs';

const SCREEN = { width: 256, height: 240 }; // the NES picture
// EmulatorJS: Enter = Start, Z = A, X = B.

await run({
  async 'twindragons'() {
    const t = await solo('twindragons');
    await sleep(6000);
    await keys(t, ['Enter']); // title -> "Level 1"
    await sleep(5000);
    await reacts(t, () => keys(t, ['Right'], 800), 'the dragon walks', 1500, [0, 0, 256, 240], SCREEN);
    await finish('twindragons', t);
  },
});
