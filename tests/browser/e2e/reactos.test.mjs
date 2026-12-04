// ReactOS (operating systems, v86): the live CD boots to its first dialog; Enter goes on to the desktop.
// Notes: README.md in this folder.
import { finish, keys, reacts, run, sleep, solo } from './game.mjs';

await run({
  async 'reactos'() {
    const t = await solo('reactos');
    await sleep(150000);
    await keys(t, ['Enter']); // the first key only brings the dialog to the front
    await sleep(5000);
    await reacts(t, () => keys(t, ['Enter']), 'Enter in the first dialog: the desktop', 25000);
    await finish('reactos', t);
  },
});
