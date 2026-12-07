// Yoda Stories demo (Windows, Boxedwine): through the notes of the sound library into the game; Luke walks.
// Notes: README.md in this folder.
import { finish, keys, reacts, run, sleep, solo } from './game.mjs';

await run({
  async 'yoda'() {
    const t = await solo('yoda');
    await sleep(40000);
    // WavMix32 tells in a few boxes which sound device it found; Enter closes each.
    for (let i = 0; i < 6; i++) { await keys(t, ['Enter']); await sleep(3000); }
    await sleep(20000); // the title fades, then the first map
    await reacts(t, () => keys(t, ['Down'], 800), 'Down: Luke walks', 2000);
    await finish('yoda', t);
  },
});
