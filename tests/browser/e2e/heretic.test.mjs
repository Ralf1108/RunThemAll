// Heretic (DOS, js-dos): two players, deathmatch over IPX through the relay, each one fires a shot.
// Notes: README.md in this folder.
import { finish, players, run, shoot, sleep, traffic } from './game.mjs';

// The ammo number in the middle of the status bar (wand: 50), in a 320 x 240 picture.
const AMMO = [112, 198, 34, 22];

await run({
  async 'heretic: deathmatch'() {
    const [a, b] = await players('heretic');
    await sleep(15000); // IPXSETUP finds the other one, Heretic starts E1M1
    await traffic(a, b, 'both play over the relay');
    await shoot(a, AMMO, 'Anna fires');
    await shoot(b, AMMO, 'Ben fires');
    await traffic(a, b, 'the game goes on after the shots');
    await finish('heretic', a, b);
  },
});
