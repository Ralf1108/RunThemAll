// Hugo's Horrific Adventure (Windows 3.x, Boxedwine): the About box closes, the house is shown.
// Notes: README.md in this folder.
import { finish, keys, reacts, run, sleep, solo } from './game.mjs';

await run({
  async 'hugo'() {
    const t = await solo('hugo');
    await sleep(35000);
    await reacts(t, () => keys(t, ['Enter']), 'Enter closes the About box: the house', 8000);
    await finish('hugo', t);
  },
});
