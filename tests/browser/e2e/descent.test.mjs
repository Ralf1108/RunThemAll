// Descent (DOS, js-dos): two players, an anarchy game over IPX through the relay, each one fires the laser.
// Notes: README.md in this folder.
import { check, finish, keys, players, run, sleep, still, traffic } from './game.mjs';

// The energy number in the middle of the cockpit, in a 320 x 240 picture: a laser shot costs energy.
const ENERGY = [152, 154, 24, 12];

async function fires(t, what) {
  const before = await still(t, ENERGY);
  await keys(t, ['Control'], 400);
  await sleep(800);
  const after = await still(t, ENERGY);
  check(!!before && !!after && before !== after, what);
}

await run({
  async 'descent: anarchy'() {
    const [a, b] = await players('descent');
    await sleep(22000); // logos, "loading data", then the game asks for a pilot name
    await keys(a, ['A', 'N', 'N', 'A', 'Enter']);
    await keys(b, ['B', 'E', 'N', 'Enter']);
    await sleep(3000);
    for (const t of [a, b]) await keys(t, ['Enter']); // input device: keyboard only
    await sleep(4000);
    for (const t of [a, b]) await keys(t, ['Down', 'Down', 'Enter']); // main menu -> Multiplayer
    await sleep(3000);
    await keys(a, ['Enter']); // Start a network game
    await sleep(3000);
    await keys(a, ['Enter']); // accept the game setup (anarchy, level 1): Anna waits for players
    await sleep(3000);
    await keys(b, ['Down', 'Enter']); // Join a network game: the list of games
    await sleep(5000);
    await keys(b, ['Enter']); // "Anna's game"
    await sleep(5000);
    await keys(a, ['Enter']); // both are in the list: begin
    await sleep(14000);
    await traffic(a, b, 'both play over the relay');
    const got = await a.ev('window.__packets');
    check(got > 100, 'Ben is in the game of Anna', `${got} packets from Ben`);
    await fires(a, 'Anna fires');
    await fires(b, 'Ben fires');
    await traffic(a, b, 'the game goes on after the shots');
    await finish('descent', a, b);
  },
});
