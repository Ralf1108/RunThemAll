// Programs can keep running while their tab is hidden. Whether they do is decided in app.js: in a
// multiplayer room they go on (the others wait for answers), alone they are paused.
// Browsers stop requestAnimationFrame in hidden tabs and slow down timers to one per second or
// even one per minute; the emulators also pause by themselves when they see that the page is
// hidden. The timers of workers are not slowed down. So this module
//
// - replaces requestAnimationFrame, setTimeout and setInterval of the page: while the tab is
//   visible they are the browser's own, while it is hidden a small worker does the waiting;
// - hides from the emulators that the tab is hidden (hideVisibility, once a program starts).
//
// Import it before everything else, so that all timers of the page go through it.

const native = {
  raf: window.requestAnimationFrame.bind(window),
  cancelRaf: window.cancelAnimationFrame.bind(window),
  setTimeout: window.setTimeout.bind(window),
  clearTimeout: window.clearTimeout.bind(window),
  setInterval: window.setInterval.bind(window),
  clearInterval: window.clearInterval.bind(window),
};
const hiddenGetter = Object.getOwnPropertyDescriptor(Document.prototype, 'hidden').get;
const reallyHidden = () => hiddenGetter.call(document);

const FRAME = 1000 / 60;
let hidden = reallyHidden();
let nextId = 1e9; // far away from the browser's own IDs

// --- waiting in a worker --------------------------------------------------------------------

/** The worker that waits while the tab is hidden; made when it is needed, null: not possible. */
let worker;
const waits = new Map(); // ticket -> function
let nextTicket = 1;

function getWorker() {
  if (worker !== undefined) return worker;
  try {
    const url = URL.createObjectURL(new Blob(
      ['onmessage = (e) => setTimeout(() => postMessage(e.data[0]), e.data[1]);'], { type: 'text/javascript' }));
    worker = new Worker(url);
    worker.onmessage = (e) => {
      const run = waits.get(e.data);
      waits.delete(e.data);
      run?.();
    };
  } catch {
    worker = null; // the browser's slow timers are better than none
  }
  return worker;
}

/** Calls run after ms, also in a hidden tab. Returns a function that cancels it. */
function wait(run, ms) {
  const w = hidden ? getWorker() : null;
  if (!w) {
    const id = native.setTimeout(run, ms);
    return () => native.clearTimeout(id);
  }
  const ticket = nextTicket++;
  waits.set(ticket, run);
  w.postMessage([ticket, ms]);
  return () => waits.delete(ticket);
}

/** An error in one callback goes to window.onerror and does not stop the others. */
function call(fn, args) {
  try { fn.apply(window, args); } catch (err) { reportError(err); }
}

// --- setTimeout and setInterval -------------------------------------------------------------

const timers = new Map(); // id -> {fn, args, delay, repeat, due, cancel}

function arm(id, timer) {
  timer.cancel = wait(() => {
    if (timer.repeat) {
      timer.due = Math.max(timer.due + timer.delay, performance.now());
      arm(id, timer);
    } else timers.delete(id);
    call(timer.fn, timer.args);
  }, Math.max(0, timer.due - performance.now()));
}

function addTimer(fn, delay, args, repeat) {
  const id = nextId++;
  const ms = Math.max(repeat ? 4 : 0, Number(delay) || 0);
  const timer = { fn, args, delay: ms, repeat, due: performance.now() + ms, cancel: null };
  timers.set(id, timer);
  arm(id, timer);
  return id;
}

function clearTimer(id) {
  const timer = timers.get(id);
  if (!timer) {
    native.clearTimeout(id);
    return;
  }
  timer.cancel();
  timers.delete(id);
}

window.setTimeout = (fn, delay, ...args) => (typeof fn === 'function' ? addTimer(fn, delay, args, false) : native.setTimeout(fn, delay));
window.setInterval = (fn, delay, ...args) => (typeof fn === 'function' ? addTimer(fn, delay, args, true) : native.setInterval(fn, delay));
window.clearTimeout = clearTimer;
window.clearInterval = clearTimer;

// --- requestAnimationFrame ------------------------------------------------------------------

const frames = new Map(); // id -> {fn, native}
let cancelFrame = null; // the next frame of a hidden tab
let lastFrame = 0;

function nativeFrame(id, frame) {
  frame.native = native.raf((time) => {
    frames.delete(id);
    frame.fn.call(window, time);
  });
}

/** Hidden tab: runs the waiting callbacks about 60 times a second. */
function hiddenFrame() {
  if (cancelFrame || !frames.size) return;
  const now = performance.now();
  lastFrame = Math.max(lastFrame + FRAME, now - FRAME);
  cancelFrame = wait(() => {
    cancelFrame = null;
    const due = [...frames];
    for (const [id, frame] of due) {
      if (!frames.delete(id)) continue; // cancelled by a callback before it
      if (frame.native) native.cancelRaf(frame.native);
      call(frame.fn, [performance.now()]);
    }
    if (hidden) hiddenFrame();
  }, Math.max(0, lastFrame - now));
}

window.requestAnimationFrame = (fn) => {
  const id = nextId++;
  const frame = { fn, native: 0 };
  frames.set(id, frame);
  if (hidden) hiddenFrame();
  else nativeFrame(id, frame);
  return id;
};
window.cancelAnimationFrame = (id) => {
  const frame = frames.get(id);
  if (frame?.native) native.cancelRaf(frame.native);
  frames.delete(id);
};

// --- the tab is hidden or shown -------------------------------------------------------------

let pretendVisible = false;
const listeners = [];

/** True while the tab is really hidden, also after hideVisibility(). */
export const tabHidden = () => hidden;

/** Calls fn when the tab is hidden or shown, also after hideVisibility(). */
export function onTabChange(fn) {
  listeners.push(fn);
}

// Capturing on window: runs before all listeners on the document.
window.addEventListener('visibilitychange', (e) => {
  if (pretendVisible) e.stopImmediatePropagation();
  if (hidden === reallyHidden()) return;
  hidden = !hidden;
  // What waits already goes on with the other kind of timer.
  for (const [id, timer] of timers) {
    timer.cancel();
    arm(id, timer);
  }
  if (hidden) hiddenFrame();
  else {
    cancelFrame?.();
    cancelFrame = null;
    for (const [id, frame] of frames) if (!frame.native) nativeFrame(id, frame);
  }
  for (const fn of listeners) call(fn, []);
}, true);

/**
 * From now on the page always looks visible to scripts, so no emulator pauses by itself. Called
 * when a program starts (not before: the page view counter looks at the visibility, too).
 */
export function hideVisibility() {
  if (pretendVisible) return;
  pretendVisible = true;
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
}
