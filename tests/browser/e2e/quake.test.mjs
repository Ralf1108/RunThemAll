// Quake (DOS, js-dos): two players, deathmatch over IPX through the relay, each one fires a shot.
// Notes: README.md in this folder.
import { check, finish, players, run, shoot, sleep, traffic } from './game.mjs';

// The big ammo number at the bottom right of the status bar, in a 320 x 240 picture (Quake's 320 x 200 stretched).
const AMMO = [250, 214, 68, 24];

await run({
  async 'quake: deathmatch'() {
    const [a, b] = await players('quake');
    await sleep(25000); // the host loads E1M1 as a server, the guest finds it and comes in
    await traffic(a, b, 'both play over the relay');
    // A guest that did not find the server would only have sent a few search packets.
    const got = await a.ev('window.__packets');
    check(got > 100, 'the guest is in the game of the host', `${got} packets from the guest`);
    await shoot(a, AMMO, 'Anna fires');
    await shoot(b, AMMO, 'Ben fires');
    await traffic(a, b, 'the game goes on after the shots');
    await finish('quake', a, b);
  },
});
