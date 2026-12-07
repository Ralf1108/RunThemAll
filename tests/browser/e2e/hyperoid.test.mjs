// Hyperoid (Windows 3.x, Boxedwine): the licence box closes; the rocks fly.
// Notes: README.md in this folder.
import { check, finish, keys, reacts, run, screen, sleep, solo } from './game.mjs';

await run({
  async 'hyperoid'() {
    const t = await solo('hyperoid');
    await sleep(35000);
    await reacts(t, () => keys(t, ['Enter']), 'Enter closes the licence box', 4000);
    check(!(await screen(t, 4000)), 'the rocks move');
    await finish('hyperoid', t);
  },
});
