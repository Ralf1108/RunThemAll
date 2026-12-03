// Nova the Squirrel (NES, EmulatorJS): two players run the game in lockstep through the relay.
// Nova is a game for one player: only player 1 (Anna) moves Nova; Ben is player 2. The proof that
// both run the same game: after Anna's shot both screens show the same picture.
// Notes: README.md in this folder.
import { check, finish, keys, players, run, sleep, still, traffic } from './game.mjs';

const SCREEN = { width: 256, height: 240 }; // the NES picture
const ALL = [0, 0, 256, 240];
// EmulatorJS: Enter = Start, Z = A, X = B.

await run({
  async 'nova: lockstep'() {
    const [a, b] = await players('nova');
    await sleep(8000);
    await traffic(a, b, 'both run in lockstep over the relay');
    // Title -> main menu -> "Start the game!" -> level select -> level 1-1 -> "Start!"
    await keys(a, ['Enter']);
    await sleep(2000);
    await keys(a, ['Enter']);
    await sleep(2000);
    await keys(a, ['Z']);
    await sleep(3000);
    await keys(a, ['Down', 'Z']);
    await sleep(4000);
    const before = await still(a, ALL, SCREEN);
    await keys(a, ['X'], 250); // B: Nova throws an acorn (it flies away again)
    await keys(a, ['Right'], 700); // and walks a little: a change that stays on the screen
    await sleep(1500);
    const [x, y] = [await still(a, ALL, SCREEN), await still(b, ALL, SCREEN)];
    check(!!before && !!x && before !== x, 'Anna plays (Nova moved)');
    check(!!x && x === y, 'Ben sees the same picture');
    await keys(b, ['X'], 250); // player 2: no effect in Nova, but it goes through the lockstep
    await sleep(2000);
    await traffic(a, b, 'the game goes on');
    await finish('nova', a, b);
  },
});
