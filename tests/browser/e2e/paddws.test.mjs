// PADD WS (Commodore 64, EmulatorJS, EasyFlash cartridge): two players over the relay. Anna (host)
// is the left player (joystick port 2), Ben (guest) the right one (port 1). The main menu answers
// both joysticks: Ben moves its cursor, both screens show it. Keys of EmulatorJS for the joystick:
// arrows, X = fire. Notes: README.md in this folder.
import { check, finish, keys, players, run, sleep, still, traffic } from './game.mjs';

const MENU = [0, 0, 320, 240];

await run({
  async 'paddws: player 2 in the menu'() {
    const [a, b] = await players('paddws');
    await sleep(35000); // the lockstep starts 30 s after the start (ejs-netplay.js)
    await traffic(a, b, 'both run in lockstep over the relay');
    await keys(a, ['X']); // attract mode -> main menu
    await sleep(3000);
    const [a0, b0] = [await still(a, MENU), await still(b, MENU)];
    await keys(b, ['Down']); // Ben moves the cursor
    await sleep(2000);
    const [a1, b1] = [await still(a, MENU), await still(b, MENU)];
    check(!!a0 && !!a1 && a0 !== a1, "Ben's joystick moves the cursor on Anna's screen");
    check(!!b0 && !!b1 && b0 !== b1, 'and on his own');
    await finish('paddws', a, b);
  },
});
