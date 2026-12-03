// Doom (DOS, js-dos): two players, deathmatch over IPX through the relay, each one fires a shot.
// Notes: README.md in this folder.
import { finish, players, run, shoot, sleep, traffic } from './game.mjs';

// The ammo number at the bottom left of the status bar, in a 320 x 240 picture (Doom's 320 x 200 stretched).
const AMMO = [2, 206, 46, 22];

await run({
  async 'doom: deathmatch'() {
    const [a, b] = await players('doom');
    await sleep(15000); // IPXSETUP finds the other one, Doom starts E1M1
    await traffic(a, b, 'both play over the relay');
    await shoot(a, AMMO, 'Anna fires');
    await shoot(b, AMMO, 'Ben fires');
    await traffic(a, b, 'the game goes on after the shots');
    await finish('doom', a, b);
  },
});
