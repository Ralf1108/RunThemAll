// Witch n' Wiz (NES, EmulatorJS): New Game from the menu, the first floor; the witch walks.
// Notes: README.md in this folder.
import { finish, keys, reacts, run, sleep, solo } from './game.mjs';

const SCREEN = { width: 256, height: 240 }; // the NES picture
// The floor left of the witch in room 1-1: nothing moves there (the clock and the flames are elsewhere).
const LEFT_OF_WITCH = [120, 158, 50, 24];
// EmulatorJS: Enter = Start, Z = A, X = B.

await run({
  async 'witchnwiz'() {
    const t = await solo('witchnwiz');
    await sleep(14000); // two pages of credits
    await keys(t, ['Enter']); // -> title
    await sleep(3000);
    await keys(t, ['Enter']); // -> menu, the cursor is on "Continue"
    await sleep(3000);
    await keys(t, ['Up', 'Enter']); // New Game -> "Choose floor"
    await sleep(5000);
    for (let i = 0; i < 3; i++) { await keys(t, ['Z']); await sleep(2000); } // floor 1-1
    await sleep(2000);
    await reacts(t, () => keys(t, ['Left'], 900), 'the witch walks', 1500, LEFT_OF_WITCH, SCREEN);
    await finish('witchnwiz', t);
  },
});
