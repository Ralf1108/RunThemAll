// Warcraft II (DOS, js-dos): two players, a game over IPX through the relay. Anna creates the game,
// Ben joins it and ticks "Ready", Anna starts it. The menus only work with the mouse.
// Notes: README.md in this folder.
import { check, click, finish, keys, move, players, run, screen, sleep, traffic } from './game.mjs';

const SCREEN = { width: 320, height: 240 }; // positions below: the 640 x 480 picture, halved

// The game reads the mouse late: move, wait, then click.
async function tap(t, x, y) {
  await move(t, x, y, SCREEN);
  await sleep(1000);
  await click(t, x, y, SCREEN);
}

await run({
  async 'warcraft2: IPX game'() {
    const [a, b] = await players('warcraft2', { touch: true });
    await sleep(8000);
    for (const t of [a, b]) await keys(t, ['Enter']); // Blizzard logo
    await sleep(3000);
    for (const t of [a, b]) await keys(t, ['Enter']); // title -> main menu
    await sleep(8000);
    for (const t of [a, b]) { await move(t, 60, 60, SCREEN); await tap(t, 160, 163); } // Multi Player Game
    await sleep(4000);
    for (const t of [a, b]) await keys(t, ['Enter']); // the name: Ok
    await sleep(6000);
    for (const t of [a, b]) { await tap(t, 60, 160); await sleep(1000); await tap(t, 248, 153); } // IPX network, Connect
    await sleep(8000);
    await tap(a, 248, 153); // Create Game
    await sleep(6000);
    await tap(b, 60, 112); // Anna's game in the list
    await sleep(1000);
    await tap(b, 248, 137); // Join Game
    await sleep(6000);
    await traffic(a, b, 'both are in the game setup over the relay');
    const setup = [await screen(a), await screen(b)];
    await tap(b, 9, 40); // Ready
    await sleep(3000);
    await tap(a, 248, 208); // Start Game
    await sleep(15000);
    const map = [await screen(a, 4000), await screen(b, 4000)];
    check(map[0] !== setup[0] && map[1] !== setup[1], 'the game started for both');
    await traffic(a, b, 'the game runs over the relay');
    await finish('warcraft2', a, b);
  },
});
