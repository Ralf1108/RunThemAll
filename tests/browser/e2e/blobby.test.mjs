// Blobby Volley 2 (Windows 32 bit, Boxedwine with Wine 11): the main menu, Start: a match; the left blob moves.
// Notes: README.md in this folder.
import { click, finish, keys, reacts, run, sleep, solo } from './game.mjs';

await run({
  async 'blobby'() {
    const t = await solo('blobby');
    await sleep(40000);
    await click(t, 95, 391); // "Start" in the menu (800 x 600 screen)
    await sleep(4000);
    await reacts(t, () => keys(t, ['A'], 800), 'the left blob moves (A)');
    await finish('blobby', t);
  },
});
