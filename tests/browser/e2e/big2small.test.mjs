// Big2Small (Game Boy, EmulatorJS): title, a new file, the map, the first level; the talk goes on.
// Notes: README.md in this folder.
import { finish, keys, reacts, run, sleep, solo } from './game.mjs';

await run({
  async 'big2small'() {
    const t = await solo('big2small');
    await sleep(6000);
    for (const k of ['Enter', 'Enter', 'Z', 'Enter', 'Z']) { await keys(t, [k]); await sleep(3000); }
    await reacts(t, () => keys(t, ['Z']), 'A: the next words');
    await finish('big2small', t);
  },
});
