// Double Action Blaster Guys (NES, EmulatorJS): two players over the relay. Anna (host) is player 1,
// Ben (guest) player 2; the menu answers both controllers, so Ben moves the arrow of the main menu
// and both screens show it. In the level Ben joins with A+B ("PUSH A+B" at the top), the status of
// player 2 appears on both screens. Notes: README.md in this folder.
import { check, chord, finish, keys, players, run, sleep, still, traffic } from './game.mjs';

const SCREEN = { width: 256, height: 240 }; // the NES picture
const MENU = [0, 120, 256, 80]; // the main menu below the title
const STATUS = [0, 8, 128, 24]; // "PUSH A+B" or the hearts of player 2

await run({
  async 'dabg: player 2 in the menu, then a game for two'() {
    const [a, b] = await players('dabg');
    await sleep(8000);
    await traffic(a, b, 'both run in lockstep over the relay');
    await keys(a, ['Enter']); // title -> main menu
    await sleep(3000);
    const [a0, b0] = [await still(a, MENU, SCREEN), await still(b, MENU, SCREEN)];
    await keys(b, ['Down']); // Ben moves the arrow from "Play Game" to "Level Edit"
    await sleep(1500);
    const [a1, b1] = [await still(a, MENU, SCREEN), await still(b, MENU, SCREEN)];
    check(!!a0 && !!a1 && a0 !== a1, "Ben's key moves the arrow on Anna's screen");
    check(!!b0 && !!b1 && b0 !== b1, 'and on his own');
    // Back up, Play Game -> Player 1 -> Original -> Normal -> level 1
    for (const k of ['Up', 'Z', 'Z', 'Z', 'Z', 'Z']) { await keys(a, [k]); await sleep(1500); }
    await sleep(5000);
    const [s0, t0] = [await still(a, STATUS, SCREEN), await still(b, STATUS, SCREEN)];
    await chord(b, ['Z', 'X']); // A+B: Ben joins
    // Up to 15 s: slower when many tests run at the same time.
    let s1 = s0;
    for (let i = 0; i < 15 && s1 === s0; i++) { await sleep(1000); s1 = await still(a, STATUS, SCREEN); }
    const t1 = await still(b, STATUS, SCREEN);
    check(!!s0 && !!s1 && s0 !== s1, 'Ben joins the level with A+B: Anna sees it');
    check(!!t0 && !!t1 && t0 !== t1, 'and he sees it too');
    await finish('dabg', a, b);
  },
});
