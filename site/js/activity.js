// Activity light next to the emulator's name, like the disk lamp of an old PC: it tells whether
// the emulator still draws pictures. The page cannot look into the program, so the light is a
// hint only: a picture that stands still can be a menu, a long loading time or a hang.

let draws = 0;

/** Counts every picture an emulator draws on the page (2D canvas, bitmap or WebGL). Call once. */
export function countDrawing() {
  const count = (type, names) => {
    if (!type) return;
    for (const name of names) {
      const original = type.prototype[name];
      type.prototype[name] = function counted(...args) { draws++; return original.apply(this, args); };
    }
  };
  count(globalThis.CanvasRenderingContext2D, ['putImageData', 'drawImage']);
  count(globalThis.ImageBitmapRenderingContext, ['transferFromImageBitmap']);
  count(globalThis.WebGLRenderingContext, ['drawArrays', 'drawElements']);
  count(globalThis.WebGL2RenderingContext, ['drawArrays', 'drawElements']);
}

const TICK = 500; // ms between two looks
const STILL_AFTER = 20000; // no picture for this long: grey
const BLOCKED_FROM = 4000; // the page did not get to look for this long: it was blocked
const BLOCKED_SHOWN = 30000; // how long the red light stays after that

const seconds = (ms) => `${Math.round(ms / 1000)} s`;

/**
 * Lets `light` show the state of the running program.
 * @param {HTMLElement} light
 * @param {{running:()=>boolean, paused:()=>boolean, crashed:()=>boolean}} state
 */
export function activityLight(light, state) {
  let seen = draws, lastDraw = Date.now(), lastTick = Date.now(), hiddenSince = 0, blockedFor = 0, blockedAt = 0, wasRunning = false;
  document.addEventListener('visibilitychange', () => { hiddenSince = Date.now(); });

  const show = (kind, text) => {
    if (light.dataset.state !== kind) light.dataset.state = kind;
    if (light.title !== text) { light.title = text; light.setAttribute('aria-label', text); }
  };

  setInterval(() => {
    const now = Date.now(), gap = now - lastTick, drew = draws !== seen;
    lastTick = now;
    seen = draws;
    const running = state.running();
    light.hidden = !running;
    if (!running) { wasRunning = false; return; }
    if (!wasRunning) { wasRunning = true; lastDraw = now; blockedAt = 0; }
    // A hidden tab gets its timers late: that is not a blocked page.
    const wasHidden = document.hidden || now - hiddenSince < gap + TICK;
    if (state.paused() || wasHidden) {
      lastDraw = now;
      if (state.paused()) show('paused', 'Paused.');
      return;
    }
    if (gap > BLOCKED_FROM) { blockedFor = gap; blockedAt = now; }
    if (drew) lastDraw = now;
    light.classList.toggle('beat', drew);

    if (state.crashed()) show('bad', 'The program or the emulator crashed. The console shows the error.');
    else if (blockedAt && now - blockedAt < BLOCKED_SHOWN) {
      show('bad', `The page was blocked for ${seconds(blockedFor)}: the emulator was very busy or hung for a while.`);
    } else if (now - lastDraw >= STILL_AFTER) {
      show('still', `No new picture for ${seconds(now - lastDraw)}: the program loads, waits for you, or hangs.`);
    } else show('ok', 'The emulator runs and draws pictures.');
  }, TICK);
}
