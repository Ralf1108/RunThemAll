// SkiFree (Windows 32 bit, Boxedwine): the skier starts down the hill.
// Notes: README.md in this folder.
import { finish, keys, reacts, run, sleep, solo } from './game.mjs';

await run({
  async 'skifree'() {
    const t = await solo('skifree');
    await sleep(25000);
    await reacts(t, () => keys(t, ['Down'], 800), 'the skier skis');
    await finish('skifree', t);
  },
});
