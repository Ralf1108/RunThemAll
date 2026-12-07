// Microsoft Return of Arcade, trial (Windows 3.x, Boxedwine): Pac-Man starts with F2.
// Notes: README.md in this folder.
import { finish, keys, reacts, run, sleep, solo } from './game.mjs';

await run({
  async 'arcade'() {
    const t = await solo('arcade');
    await sleep(35000);
    await keys(t, ['Enter']); // the Quick Help box
    await sleep(4000);
    await reacts(t, () => keys(t, ['F2']), 'F2: the maze', 8000);
    await finish('arcade', t);
  },
});
