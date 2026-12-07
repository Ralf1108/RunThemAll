// Bang! Bang! (Windows 3.x, Boxedwine): a new game, the fire control, one shot.
// Notes: README.md in this folder.
import { click, finish, keys, reacts, run, sleep, solo } from './game.mjs';

await run({
  async 'bangbang'() {
    const t = await solo('bangbang');
    const small = { width: 320, height: 240 }; // positions in a 320 x 240 picture of the screen
    await sleep(35000);
    await click(t, 77, 17, small); // menu Game
    await sleep(2000);
    await click(t, 82, 25, small); // New: only now "Aim!" can be chosen
    await sleep(5000);
    await reacts(t, () => click(t, 92, 17, small), 'Aim!: the fire control opens', 3000);
    // The fire control is on the side of the player whose turn it is, so no click: Enter is "Fire!".
    await reacts(t, () => keys(t, ['Enter']), 'Fire!: the shot', 1500);
    await finish('bangbang', t);
  },
});
