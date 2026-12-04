// RHDE: Furniture Fight (NES, EmulatorJS): a game for two. Anna (host) is player 1, Ben (guest)
// player 2; when Ben picks his race, both screens show it. Notes: README.md in this folder.
import { check, finish, keys, players, run, sleep, spot, traffic } from './game.mjs';

const SCREEN = { width: 256, height: 240 }; // the NES picture
const ALL = [0, 0, 256, 240];
const BLUE = [33, 56, 239]; // the marker "2" of player 2

await run({
  async 'rhde: player 2 picks a race'() {
    const [a, b] = await players('rhde');
    await sleep(8000);
    await traffic(a, b, 'both run in lockstep over the relay');
    // Title -> "2 Players 5 Rounds" -> Select Race
    for (const k of ['Enter', 'Enter']) { await keys(a, [k]); await sleep(3000); }
    const before = await spot(a, ALL, SCREEN, BLUE);
    await keys(b, ['Left']); // Ben's marker "2" goes to the next race
    await sleep(1500);
    const [x, y] = [await spot(a, ALL, SCREEN, BLUE), await spot(b, ALL, SCREEN, BLUE)];
    check(!!before && !!x && x.x < before.x - 10, "Ben's choice shows on Anna's screen", JSON.stringify([before, x]));
    check(!!y && Math.abs(x.x - y.x) < 3, 'and on his own the same', JSON.stringify([x, y]));
    await finish('rhde', a, b);
  },
});
