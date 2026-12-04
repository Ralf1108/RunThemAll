// DOSBox (operating systems, js-dos): the DOS prompt answers a command.
// Notes: README.md in this folder.
import { finish, keys, reacts, run, sleep, solo } from './game.mjs';

await run({
  async 'dosbox'() {
    const t = await solo('dosbox');
    await sleep(5000);
    await reacts(t, () => keys(t, ['V', 'E', 'R', 'Enter']), 'DOS answers VER');
    await finish('dosbox', t);
  },
});
