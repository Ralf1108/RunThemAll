// Code Breaker (Windows 3.x, Boxedwine): the board; a peg from the Peg Box goes into a hole.
// Notes: README.md in this folder.
import { click, finish, reacts, run, sleep, solo } from './game.mjs';

await run({
  async 'codebreaker'() {
    const t = await solo('codebreaker');
    await sleep(30000);
    // The red peg in the Peg Box, then the first hole of the first row (800 x 600 screen).
    await reacts(t, async () => { await click(t, 217, 285); await click(t, 22, 100); }, 'a red peg in the first hole');
    await finish('codebreaker', t);
  },
});
