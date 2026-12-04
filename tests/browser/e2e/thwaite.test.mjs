// Thwaite (NES, EmulatorJS): two players defend the town at the same time. Anna (host) is player 1
// with the blue crosshair, Ben (guest) player 2 with the red one; the game runs in lockstep on both.
// Notes: README.md in this folder.
import { check, finish, keys, players, run, sleep, spot, traffic } from './game.mjs';

const SCREEN = { width: 256, height: 240 }; // the NES picture
const BAND = [0, 105, 256, 45]; // the height of the crosshairs at the start (above the houses)
const RED = [222, 40, 0], BLUE = [33, 56, 239];

await run({
  async 'thwaite: two crosshairs'() {
    const [a, b] = await players('thwaite');
    await sleep(8000);
    await traffic(a, b, 'both run in lockstep over the relay');
    // Legal screen -> title: "2 Players" -> two hints of Pino -> the first day
    for (const k of ['Enter', 'Down', 'Enter', 'Enter', 'Enter', 'Enter']) { await keys(a, [k]); await sleep(2500); }
    await sleep(2000);
    const red = await spot(a, BAND, SCREEN, RED);
    await keys(b, ['Left'], 700); // Ben moves his crosshair
    await sleep(1500);
    const [redA, redB] = [await spot(a, BAND, SCREEN, RED), await spot(b, BAND, SCREEN, RED)];
    check(!!red && !!redA && redA.x < red.x - 10, "Ben's crosshair moves on Anna's screen", JSON.stringify([red, redA]));
    check(!!redB && Math.abs(redA.x - redB.x) < 3, 'and on his own the same', JSON.stringify([redA, redB]));
    const blue = await spot(b, BAND, SCREEN, BLUE);
    await keys(a, ['Right'], 700); // Anna moves hers
    await sleep(1500);
    const blueB = await spot(b, BAND, SCREEN, BLUE);
    check(!!blue && !!blueB && blueB.x > blue.x + 10, "Anna's crosshair moves on Ben's screen", JSON.stringify([blue, blueB]));
    await finish('thwaite', a, b);
  },
});
