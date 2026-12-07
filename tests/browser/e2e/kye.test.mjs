// Kye (Windows 3.x, Boxedwine): the first level; Kye moves.
// Notes: README.md in this folder.
import { finish, keys, reacts, run, sleep, solo } from './game.mjs';

await run({
  async 'kye'() {
    const t = await solo('kye');
    await sleep(35000);
    await reacts(t, () => keys(t, ['Enter']), 'Enter closes the charity note: the first level', 5000);
    await reacts(t, () => keys(t, ['Right', 'Right', 'Down']), 'arrow keys: Kye moves', 2000);
    await finish('kye', t);
  },
});
