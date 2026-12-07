// 3D Ultra Pinball demo (Windows, Boxedwine): the welcome box closes, the table is ready.
// Notes: README.md in this folder.
import { finish, keys, reacts, run, sleep, solo } from './game.mjs';

await run({
  async 'pinball3d'() {
    const t = await solo('pinball3d');
    await sleep(60000);
    await reacts(t, () => keys(t, ['Enter']), 'Enter closes the welcome box', 8000);
    await finish('pinball3d', t);
  },
});
