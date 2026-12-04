// Kit's Rooftop Run (Super Nintendo, EmulatorJS): Start on the title, Kit runs to the right.
// Notes: README.md in this folder.
import { finish, keys, reacts, run, sleep, solo } from './game.mjs';

await run({
  async 'rooftoprun'() {
    const t = await solo('rooftoprun');
    await sleep(6000);
    await keys(t, ['Enter']); // Start
    await sleep(3000);
    await reacts(t, () => keys(t, ['Right'], 800), 'Kit runs');
    await finish('rooftoprun', t);
  },
});
