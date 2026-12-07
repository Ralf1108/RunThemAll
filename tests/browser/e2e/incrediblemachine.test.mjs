// The Incredible Machine (DOS, js-dos): a click on the title opens the first puzzle.
// Notes: README.md in this folder.
import { click, finish, reacts, run, sleep, solo } from './game.mjs';

await run({
  async 'incrediblemachine'() {
    const t = await solo('incrediblemachine');
    await sleep(22000); // the title builds up slowly
    await reacts(t, () => click(t, 160, 120, { width: 320, height: 240 }), 'a click opens the first puzzle', 4000);
    await finish('incrediblemachine', t);
  },
});
