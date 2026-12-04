// Libbet and the Magic Floor (Game Boy, EmulatorJS): title, story, the first floor; Libbet rolls.
// Notes: README.md in this folder.
import { finish, keys, reacts, run, sleep, solo } from './game.mjs';

await run({
  async 'libbet'() {
    const t = await solo('libbet');
    await sleep(6000);
    for (const k of ['Enter', 'Enter']) { await keys(t, [k]); await sleep(3000); }
    await reacts(t, () => keys(t, ['Up'], 400), 'Libbet rolls');
    await finish('libbet', t);
  },
});
