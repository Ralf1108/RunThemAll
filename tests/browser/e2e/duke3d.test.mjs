// Duke Nukem 3D (DOS, js-dos): two players connect with COMMIT through the relay, the "master"
// starts a DukeMatch, each one fires a shot. Notes: README.md in this folder.
import { check, finish, keys, players, run, shoot, sleep, traffic, untilChanged } from './game.mjs';

// The ammo number (AMMO) right of the weapon list in the status bar, in a 320 x 240 picture.
const AMMO = [194, 214, 26, 20];
// "Credits" and "Quit" in the title menu: they do not pulse like the chosen item ("New game").
const MENU = [120, 128, 80, 36];

await run({
  async 'duke3d: dukematch'() {
    const [a, b] = await players('duke3d');
    await sleep(20000); // COMMIT connects, Duke shows its title
    // Who is the "master" (chooses the level) is up to COMMIT. Both press Enter until the title menu
    // is gone (it takes keys only after its animation): the master gets the network game menu, the
    // other one "Waiting for master". Then Up goes to "Start game" (in the title menu: to "Quit").
    for (const t of [a, b]) check(await untilChanged(t, MENU, ['Enter']), 'the title menu takes Enter');
    for (const t of [a, b]) await keys(t, ['Up', 'Enter']);
    await sleep(15000); // E1L1 loads
    await traffic(a, b, 'both play over the relay');
    await shoot(a, AMMO, 'Anna fires');
    await shoot(b, AMMO, 'Ben fires');
    await traffic(a, b, 'the game goes on after the shots');
    await finish('duke3d', a, b);
  },
});
