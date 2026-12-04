// Boppin' (DOS, js-dos): past the logos into the main menu; Enter opens the next screen.
// Notes: README.md in this folder.
import { finish, keys, reacts, run, sleep, solo } from './game.mjs';

await run({
  async 'boppin'() {
    const t = await solo('boppin');
    await sleep(8000);
    for (const k of ['Space', 'Space', 'Enter', 'Enter', 'Enter']) { await keys(t, [k]); await sleep(3000); }
    await reacts(t, () => keys(t, ['Enter']), 'Enter in the main menu');
    await finish('boppin', t);
  },
});
