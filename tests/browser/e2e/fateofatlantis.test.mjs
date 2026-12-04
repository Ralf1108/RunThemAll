// Indiana Jones and the Fate of Atlantis (DOS, js-dos): intro skipped with Esc; the game reacts to a click.
// Notes: README.md in this folder.
import { click, finish, keys, reacts, run, sleep, solo } from './game.mjs';

await run({
  async 'fateofatlantis'() {
    const t = await solo('fateofatlantis');
    await sleep(8000);
    for (const k of ['Space', 'Space', 'Enter', 'Escape']) { await keys(t, [k]); await sleep(3000); }
    await sleep(3000);
    await keys(t, ['Escape']);
    await sleep(6000);
    await reacts(t, () => click(t, 160, 100, { width: 320, height: 200 }), 'a click in the scene');
    await finish('fateofatlantis', t);
  },
});
