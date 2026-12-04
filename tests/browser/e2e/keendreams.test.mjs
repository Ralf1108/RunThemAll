// Keen Dreams (DOS, js-dos): through the start menu (5 = play) into the world map; Keen walks.
// Notes: README.md in this folder.
import { finish, keys, reacts, run, sleep, solo } from './game.mjs';

await run({
  async 'keendreams'() {
    const t = await solo('keendreams');
    await sleep(8000);
    await keys(t, ['5']);
    for (const k of ['Space', 'Space', 'Space', 'Enter', 'Enter']) { await sleep(3000); await keys(t, [k]); }
    await sleep(3000);
    await reacts(t, () => keys(t, ['Right'], 800), 'Keen walks on the map');
    await finish('keendreams', t);
  },
});
