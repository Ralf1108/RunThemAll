// Star Wars: Dark Forces (DOS, js-dos): past the intro into the level; the player walks.
// Notes: README.md in this folder.
import { finish, keys, reacts, run, sleep, solo } from './game.mjs';

await run({
  async 'darkforces'() {
    const t = await solo('darkforces');
    await sleep(8000);
    for (const k of ['Space', 'Space', 'Enter', 'Enter', 'Enter']) { await keys(t, [k]); await sleep(3000); }
    await reacts(t, () => keys(t, ['Up'], 800), 'the player walks');
    await finish('darkforces', t);
  },
});
