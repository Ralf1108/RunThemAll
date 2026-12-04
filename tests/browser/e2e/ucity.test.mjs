// µCity (Game Boy Color, EmulatorJS): title, menu, Random Map; the name of the city can be typed.
// Notes: README.md in this folder.
import { finish, keys, reacts, run, sleep, solo } from './game.mjs';

await run({
  async 'ucity'() {
    const t = await solo('ucity');
    await sleep(9000);
    for (const k of ['Enter', 'Down', 'Z']) { await keys(t, [k]); await sleep(2000); }
    await sleep(3000);
    await reacts(t, () => keys(t, ['Z']), 'a letter of the city name');
    await finish('ucity', t);
  },
});
