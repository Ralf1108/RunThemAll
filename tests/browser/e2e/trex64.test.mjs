// T-Rex 64 (Commodore 64, EmulatorJS): loads to the title; Space starts the game.
// Notes: README.md in this folder.
import { finish, keys, reacts, run, sleep, solo } from './game.mjs';

await run({
  async 'trex64'() {
    const t = await solo('trex64');
    await sleep(35000);
    await reacts(t, () => keys(t, ['Space']), 'Space starts the game');
    await finish('trex64', t);
  },
});
