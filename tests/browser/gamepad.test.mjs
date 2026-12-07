// A real gamepad in a DOS and in a Windows game: its buttons press the keys of the touch gamepad. The gamepad is
// made up here (navigator.getGamepads is replaced); a real one must be tried by hand.
import { check, run } from './lib.mjs';
import { finish, keys, reacts, sleep, solo } from './e2e/game.mjs';

/** Holds buttons (indexes of the "standard" layout) and the left stick of the made-up gamepad. */
const hold = (t, buttons = [], axes = [0, 0]) => t.ev(`(() => {
  const pressed = new Set(${JSON.stringify(buttons)});
  const pad = { connected: true, mapping: 'standard', axes: ${JSON.stringify(axes)},
    buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: pressed.has(i), value: pressed.has(i) ? 1 : 0 })) };
  navigator.getGamepads = () => [pad];
})()`);
const shown = (t, button) => t.ev(`document.querySelector('.gamepad [data-pad="${button}"]').classList.contains('down')`);

await run({
  async 'gamepad: Keen Dreams'() {
    const t = await solo('keendreams');
    await sleep(8000);
    await keys(t, ['5']);
    for (const k of ['Space', 'Space', 'Space']) { await sleep(3000); await keys(t, [k]); }
    // Start (button 9) is Enter: twice through the menu into the world map.
    for (let i = 0; i < 2; i++) { await sleep(3000); await hold(t, [9]); await sleep(200); await hold(t); }
    await sleep(3000);
    const walk = (how, what) => reacts(t, async () => { await how(); await sleep(800); await hold(t); }, what);
    await walk(() => hold(t, [15]), 'D-pad right: Keen walks on the map');
    await walk(() => hold(t, [], [-1, 0]), 'left stick to the left: Keen walks back');
    await hold(t, [0]);
    await sleep(200);
    check(await shown(t, 'a'), 'a held button is marked on the touch gamepad');
    await hold(t);
    await sleep(200);
    check(!(await shown(t, 'a')), 'and not marked any more when let go');
    await finish('gamepad', t);
  },
  async 'gamepad: Kye (Windows)'() {
    const t = await solo('kye');
    await sleep(35000);
    const tap = async (button) => { await hold(t, [button]); await sleep(200); await hold(t); };
    await reacts(t, () => tap(9), 'Start is Enter: the charity note closes', 5000);
    await reacts(t, async () => { await tap(15); await sleep(400); await tap(13); }, 'D-pad: Kye moves', 2000);
    await finish('gamepad-windows', t);
  },
});
