import { hideVisibility, onTabChange, tabHidden } from './background.js'; // first: it replaces the timers of the page
import { audioSuspended, isMuted, setMuted } from './audio.js';
import { fromDataTransfer, fromDirectoryHandle, fromFileList, fromStoredFiles, findPrograms, totalSize } from './workspace.js';
import { clearRestart, saveRestart, takeRestart } from './restart.js';
import { KEY_BY_ID, VIRTUAL_KEYS } from './keys.js';
import { activityLight, countDrawing } from './activity.js';
import { createGamepad, loadMapping, PAD_BUTTONS, saveMapping } from './gamepad.js';
import { activityRunning, announceRestart, client as netplayClient, hostRound, initLobby, inRoom, lobbyNote, memberActivity, netplayForConsole, netplayForDos, netplayForPc, netplayForWindows, netplayStatus, setActivity } from './lobby.js';
import { fetchWithProgress } from './runner.js';
import { WindowsRunner, canUseThreads, clearPersistentStorage } from './emulator.js';
import { DosRunner } from './dos.js';
import { EmulatorJsRunner, findBiosInWorkspace } from './ejs.js';
import { V86Runner } from './v86.js';
import { KIND_LABELS } from './exe.js';
import { SYSTEMS, SYSTEM_BY_ID } from './systems.js';
import { platformStyle, SUPPORTED_GROUPS, supportedItems } from './platforms.js';
import { buildReport, fittingIssueUrl, isCrashError, isCrashLine, MAX_ATTACHMENT, PLATFORMS, sha256, zipFiles } from './report.js';

const $ = (id) => document.getElementById(id);
/** Creates an element with properties and children. */
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

const MAX_LOG_LINES = 2000;
const hasDirectoryPicker = typeof window.showDirectoryPicker === 'function';

/** @type {import('./workspace.js').Workspace|null} */
let workspace = null;
/** @type {import('./workspace.js').Program[]} */
let programs = [];
/** @type {import('./runner.js').Runner|null} */
let emulator = null;
/** BIOS files chosen by the user for the selected game. */
let chosenBios = [];
/** The demo that was opened, or null for the user's own files. */
let currentDemo = null;
/** Players a multiplayer demo was started for (its network setup counts them at the start), 0: none. */
let demoPlayers = 0;
/** Round of a multiplayer demo started again for the whole room (see startRound), '' otherwise. */
let currentRound = '';
/** What is running, for problem reports: { program, opts, crash }. */
let runInfo = null;

const EMULATOR_NAMES = { dos: 'DOSBox', windows: 'Boxedwine', emulatorjs: 'EmulatorJS', v86: 'v86' };

/**
 * A program is being prepared: a demo downloads, files are read, a round waits for the room.
 * Only one emulator runs per page, so while one is prepared or runs, other starts are ignored.
 */
let starting = false;
const busy = () => starting || Boolean(emulator);

/** Runs task (that prepares a program) unless another program is prepared or runs. */
async function exclusively(task) {
  if (busy()) {
    if (!emulator) showError('Please wait: another program is being loaded.');
    return;
  }
  starting = true;
  try {
    await task();
  } finally {
    starting = false;
  }
}

/** localStorage can be blocked (privacy settings): then settings are not remembered, the rest works. */
function storageGet(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}
function storageSet(key, value) {
  try { localStorage.setItem(key, value); } catch { /* not remembered */ }
}

function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1048576).toFixed(1)} MB`;
}

function showError(message) {
  const el = $('pick-error');
  el.textContent = message;
  el.hidden = !message;
}

// ---------------------------------------------------------------------------
// Step 1: picking files

async function openWorkspace(loader, autostart) {
  showError('');
  try {
    const ws = await loader();
    if (!ws || ws.files.length === 0) throw new Error('No files found.');
    const found = await findPrograms(ws);
    if (found.length === 0) throw new Error('No program or game found that can be started.');
    workspace = ws;
    currentDemo = autostart?.demo ?? null;
    programs = found;
    showChooser();
    if (autostart) {
      const radio = [...document.querySelectorAll('input[name="program"]')]
        .find((r) => r.value.toLowerCase() === autostart.program.toLowerCase());
      if (radio) radio.checked = true;
      updateSystemPanel();
      if (autostart.bios?.length) {
        chosenBios = autostart.bios;
        $('bios-chosen').textContent = chosenBios.map((f) => f.name).join(', ');
      }
      if (autostart.system) {
        $('opt-system').value = autostart.system;
        updateBiosInfo();
      }
      // Options of a demo apply only to this start (not saved as general settings).
      start(autostart.options ?? {});
    }
  } catch (err) {
    if (err?.name === 'AbortError') return; // user cancelled a picker
    console.error(err);
    showError(autostart?.restart
      ? `The restart did not work: ${err.message || err} Please open the program again.`
      : err.message || String(err));
    clearRestart(); // a restart that failed is not tried again on the next page load
  }
}

$('btn-files').addEventListener('click', () => $('input-files').click());
$('input-files').addEventListener('change', (e) => {
  const files = e.target.files;
  if (files.length) exclusively(() => openWorkspace(() => fromFileList(files)));
  e.target.value = '';
});

$('btn-folder').addEventListener('click', async () => {
  if (hasDirectoryPicker) {
    exclusively(() => openWorkspace(async () => fromDirectoryHandle(await window.showDirectoryPicker({ mode: 'readwrite' }))));
  } else {
    $('input-folder').click();
  }
});
$('input-folder').addEventListener('change', (e) => {
  const files = e.target.files;
  if (files.length) exclusively(() => openWorkspace(() => fromFileList(files)));
  e.target.value = '';
});

// Start tiles: the line below them explains the tile under the mouse or with the focus (data-tip),
// otherwise it invites to drop a file. Phones have no hover: there the tiles speak for themselves.
$('btn-folder').dataset.tip += hasDirectoryPicker
  ? ' Changed files (e.g. save games) can be written back into the folder.'
  : ' Changed files (e.g. save games) can be saved as a ZIP after playing.';
{
  const tip = $('start-tip');
  // Nothing can be dropped with a finger.
  if (matchMedia('(hover: none) and (pointer: coarse)').matches) tip.textContent = 'Your files stay on your computer.';
  const idle = tip.textContent;
  for (const tile of document.querySelectorAll('.start-tile')) {
    const show = () => { tip.textContent = tile.dataset.tip; tip.classList.add('on'); };
    const hide = () => { tip.textContent = idle; tip.classList.remove('on'); };
    tile.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') show(); });
    tile.addEventListener('pointerleave', hide);
    tile.addEventListener('focus', () => { if (tile.matches(':focus-visible')) show(); });
    tile.addEventListener('blur', hide);
  }
}
// "Run a demo" jumps to the demo list and makes it flash once.
$('btn-demos').addEventListener('click', () => {
  const demos = $('demos');
  demos.scrollIntoView({ behavior: 'smooth', block: 'start' });
  demos.classList.remove('flash');
  requestAnimationFrame(() => demos.classList.add('flash'));
  demos.querySelector('.demo-tile')?.focus({ preventScroll: true });
});
// The button is there exactly while the demo list is.
new MutationObserver(() => { $('btn-demos').hidden = $('demos').hidden; }).observe($('demos'), { attributes: true, attributeFilter: ['hidden'] });

const dropzone = $('dropzone');
dropzone.addEventListener('dragover', (e) => { e.preventDefault(); dropzone.classList.add('over'); });
dropzone.addEventListener('dragleave', () => dropzone.classList.remove('over'));
dropzone.addEventListener('drop', (e) => {
  e.preventDefault();
  dropzone.classList.remove('over');
  const promise = fromDataTransfer(e.dataTransfer); // must read the DataTransfer synchronously
  exclusively(() => openWorkspace(() => promise));
});
// Avoid the browser opening a file dropped next to the drop zone.
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => e.preventDefault());

// ---------------------------------------------------------------------------
// Step 2: choosing the program and options

function showChooser() {
  $('ws-summary').textContent =
    `${workspace.name}: ${workspace.files.length} file(s), ${formatSize(totalSize(workspace))}`;

  const list = $('program-list');
  list.replaceChildren(...programs.map((p, i) => {
    const li = document.createElement('li');
    const label = document.createElement('label');
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'program';
    radio.value = p.path;
    radio.checked = i === 0;
    const name = document.createElement('span');
    name.className = 'prog-name';
    name.textContent = p.path;
    const size = document.createElement('span');
    size.className = 'prog-size';
    size.textContent = formatSize(p.size);
    const kind = document.createElement('span');
    kind.className = `kind ${p.emulator}`;
    if (p.kind === 'game') {
      kind.textContent = SYSTEM_BY_ID.get(p.systems[0]).label + (p.systems.length > 1 ? ' ?' : '');
    } else if (p.kind === 'bat' || p.kind === 'unknown') {
      kind.textContent = `${KIND_LABELS[p.kind]} (${p.emulator === 'dos' ? 'DOS' : 'Windows'})`;
    } else {
      kind.textContent = KIND_LABELS[p.kind];
    }
    kind.title = `Runs with ${EMULATOR_NAMES[p.emulator]}`;
    label.append(radio, name, kind, size);
    label.addEventListener('dblclick', () => { if (!starting) start(); });
    radio.addEventListener('change', updateSystemPanel);
    li.append(label);
    return li;
  }));

  $('pick').hidden = true;
  $('choose').hidden = false;
  hideDemoDetail();
  $('demos').hidden = true; // the demos would only distract from choosing the program
  updateSystemPanel();
  $('btn-start').focus();
}

function selectedProgram() {
  const selected = document.querySelector('input[name="program"]:checked');
  return programs.find((p) => p.path === selected?.value);
}

/** Shows system choice and BIOS hints for console/home computer games. */
function updateSystemPanel() {
  const program = selectedProgram();
  const panel = $('system-panel');
  panel.hidden = program?.kind !== 'game';
  if (panel.hidden) return;

  chosenBios = [];
  $('bios-chosen').textContent = '';
  const select = $('opt-system');
  const candidates = program.systems.map((id) => SYSTEM_BY_ID.get(id));
  const others = SYSTEMS.filter((s) => !program.systems.includes(s.id));
  const option = (s) => Object.assign(document.createElement('option'), { value: s.id, textContent: s.label });
  const group = Object.assign(document.createElement('optgroup'), { label: 'Other systems' });
  group.append(...others.map(option));
  select.replaceChildren(...candidates.map(option), group);
  select.value = candidates[0].id;
  updateBiosInfo();
}

function updateBiosInfo() {
  const system = SYSTEM_BY_ID.get($('opt-system').value);
  const bios = system.bios;
  const info = $('bios-info');
  const found = findBiosInWorkspace(system, workspace).map((f) => f.path.split('/').pop());
  const have = [...found, ...chosenBios.map((f) => f.name)];
  let text;
  let warn = false;
  if (!bios || (bios.files.length === 0 && !bios.builtin)) {
    text = 'No BIOS needed.';
  } else if (have.length) {
    text = `BIOS: ${have.join(', ')}`;
  } else if (bios.required) {
    text = `Needs a BIOS file: ${bios.files.join(', ')}. Put it into the ZIP/folder or add it here.`;
    warn = true;
  } else {
    text = [bios.builtin ? `No BIOS needed (${bios.builtin}).` : 'No BIOS needed.',
      bios.note, bios.files.length ? `Optional: ${bios.files.join(', ')}` : ''].filter(Boolean).join(' ');
  }
  info.textContent = text;
  info.classList.toggle('warn', warn);
  $('btn-bios').hidden = !bios || bios.files.length === 0;
}

$('opt-system').addEventListener('change', updateBiosInfo);
$('btn-bios').addEventListener('click', () => $('input-bios').click());
$('input-bios').addEventListener('change', (e) => {
  chosenBios = [...e.target.files];
  $('bios-chosen').textContent = chosenBios.map((f) => f.name).join(', ');
  e.target.value = '';
  updateBiosInfo();
});

$('btn-reset').addEventListener('click', () => {
  workspace = null;
  $('choose').hidden = true;
  $('pick').hidden = false;
  $('demos').hidden = carousel.childElementCount === 0;
});

const threadsAvailable = canUseThreads();
$('thread-info').textContent = threadsAvailable
  ? 'Multithreading is available, "Automatic" uses the faster version.'
  : 'Multithreading is not available here (page is not "cross-origin isolated"). The single-threaded version is used.';
if (!threadsAvailable) $('opt-threads').querySelector('option[value="mt"]').disabled = true;

// Remember options between visits.
const OPTION_IDS = ['opt-wine', 'opt-threads', 'opt-resolution', 'opt-bpp', 'opt-sound', 'opt-persistent', 'opt-cycles', 'opt-memory'];
try {
  const saved = JSON.parse(storageGet('runthemall-options') || '{}');
  for (const id of OPTION_IDS) {
    const el = $(id);
    if (!(id in saved)) continue;
    if (el.type === 'checkbox') el.checked = saved[id];
    else if ([...el.options].some((o) => o.value === saved[id] && !o.disabled)) el.value = saved[id];
  }
} catch { /* ignore broken settings */ }

function readOptions() {
  const saved = {};
  for (const id of OPTION_IDS) saved[id] = $(id).type === 'checkbox' ? $(id).checked : $(id).value;
  storageSet('runthemall-options', JSON.stringify(saved));
  return readCurrentOptions();
}

/** The general settings from the options form, without saving them. */
function readCurrentOptions() {
  return {
    wine: $('opt-wine').value,
    threads: $('opt-threads').value,
    resolution: $('opt-resolution').value,
    bpp: Number($('opt-bpp').value),
    sound: $('opt-sound').checked,
    persistent: $('opt-persistent').checked,
    cycles: $('opt-cycles').value,
    memory: Number($('opt-memory').value),
  };
}

// ---------------------------------------------------------------------------
// Step 3: running

const consoleOut = $('console-output');
function log(line, isError) {
  const div = document.createElement('div');
  div.textContent = line;
  if (isError) div.className = 'err';
  consoleOut.append(div);
  while (consoleOut.childElementCount > MAX_LOG_LINES) consoleOut.firstElementChild.remove();
  consoleOut.scrollTop = consoleOut.scrollHeight;
  if (isCrashLine(line)) markCrash(line);
}

/**
 * The program or the emulator crashed: open the console so the error is visible
 * and turn the Report button red. Only the first crash counts.
 * @param {string} reason
 */
function markCrash(reason) {
  if (!runInfo || runInfo.crash) return;
  runInfo.crash = reason.split('\n').slice(0, 6).join('\n');
  setConsoleOpen(true);
  $('btn-console').classList.add('wx-toggle', 'state-off');
  const button = $('btn-report');
  button.classList.add('wx-toggle', 'state-off');
  button.querySelector('span').textContent = 'Report crash';
  button.title = 'The program crashed – report it on GitHub with the details collected so far';
  message('The program seems to have crashed. The console below shows the error; "Report crash" prepares a GitHub issue with the details.');
  // Keep the picture of the moment of the crash for the report.
  const info = runInfo;
  emulator?.screenshot().then((blob) => { info.crashShot = blob; }, () => {});
}

// Errors the page did not catch (e.g. inside the emulator) go into the console; real crashes are marked.
function onPageError(error) {
  if (!runInfo) return;
  const text = String(error?.stack || error?.message || error);
  if (isCrashError(error)) {
    log(text, true);
    markCrash(text);
  } else if (!(error instanceof DOMException)) {
    log(text, true);
  }
}
window.addEventListener('error', (e) => onPageError(e.error ?? e.message));
window.addEventListener('unhandledrejection', (e) => onPageError(e.reason));

/**
 * Status of the emulator while it loads: shown in the loading screen (its steps show
 * the progress). Once it runs, the Play/Pause button shows the state.
 */
function status(text) {
  if (!$('loader').hidden && text) $('loader-detail').textContent = text;
}

function message(text) {
  $('run-message').textContent = text;
}

// Loading screen with steps and a progress bar
let loaderSteps = [];
function setSteps(labels) {
  loaderSteps = labels.map((label) => Object.assign(document.createElement('li'), { textContent: label }));
  $('loader-steps').replaceChildren(...loaderSteps);
}
function setStep(index, detail = '') {
  loaderSteps.forEach((li, i) => {
    li.classList.toggle('done', i < index);
    li.classList.toggle('active', i === index);
  });
  $('loader-progress').hidden = true;
  $('loader-detail').textContent = detail;
}
const mb = (n) => (n / 1048576).toFixed(1);
function setProgress(loaded, total) {
  const bar = $('loader-progress');
  bar.hidden = false;
  if (total > 0) {
    bar.value = Math.min(1, loaded / total);
    $('loader-detail').textContent = `${mb(loaded)} of ${mb(total)} MB`;
  } else {
    bar.removeAttribute('value');
    $('loader-detail').textContent = `${mb(loaded)} MB`;
  }
}
function hideLoader() {
  loaderSteps.forEach((li) => { li.classList.remove('active'); li.classList.add('done'); });
  $('loader').hidden = true;
  $('btn-pause').disabled = false; // the emulator is ready now
  updateTabPause(); // it may have started in a hidden tab
  activityRunning(); // the others in the room are asked whether they join
  clearRestart(); // files kept for "Options → Restart" are no longer needed
  // The browser may hold back the sound until the next click or key press (see audio.js).
  setTimeout(() => {
    if (isMuted() || !audioSuspended()) return;
    message('No sound? Click into the picture or press a key once, then the browser allows sound.');
    const clear = () => setTimeout(() => { if (!audioSuspended()) message(''); }, 300);
    window.addEventListener('pointerdown', clear, { once: true, capture: true });
    window.addEventListener('keydown', clear, { once: true, capture: true });
  }, 2000);
}

/** @param {object} [overrides] options a demo needs, e.g. a Wine version (not saved as user setting) */
async function start(overrides = {}) {
  const program = selectedProgram();
  if (!workspace || !program || emulator) return; // one emulator per page
  hideVisibility(); // no emulator pauses by itself, updateTabPause decides
  const opts = { ...readOptions(), ...overrides };
  if (program.kind === 'game') {
    opts.system = $('opt-system').value;
    opts.biosFiles = chosenBios;
  }

  $('choose').hidden = true;
  hideDemoDetail();
  $('demos').hidden = true;
  $('multiplayer').hidden = true; // the room panel covers the side panels
  $('btn-multiplayer').setAttribute('aria-expanded', 'false');
  $('btn-multiplayer').classList.remove('active');
  document.querySelector('.layout').classList.remove('mp-open');
  $('platforms').hidden = true; // the emulator gets the full width
  $('emulators').hidden = true;
  $('run').hidden = false;
  document.body.classList.add('program-open'); // small header: the picture needs the space
  window.scrollTo({ top: 0 }); // the demos may have been scrolled into view
  const what = program.kind === 'game' ? SYSTEM_BY_ID.get(opts.system).label : EMULATOR_NAMES[program.emulator];
  $('run-title').textContent = `${program.path} (${what})`;
  $('run-title').title = $('run-title').textContent; // cut off on small screens
  showRun();

  const ui = {
    screen: $('screen'), canvas: $('canvas'), dosContainer: $('dos-container'), ejsContainer: $('ejs-container'), v86Container: $('v86-container'), status, log,
    steps: setSteps, step: setStep, progress: setProgress, ready: hideLoader,
    emulatorInfo: (text) => { $('run-emulator').textContent = text; },
    hint: message,
  };
  $('loader').hidden = false;
  if (program.kind === 'win16' && opts.wine === 'wine11') {
    // The Wine 11 file system of the web release has no 16-bit Windows support.
    opts.wine = 'wine6';
    log('16-bit program: Wine 11 has no Win16 support here, using Wine 6.', false);
  }
  const Runner = opts.system && SYSTEM_BY_ID.get(opts.system).emulator === 'v86'
    ? V86Runner
    : { dos: DosRunner, windows: WindowsRunner, emulatorjs: EmulatorJsRunner }[program.emulator];
  emulator = new Runner(ui);
  runInfo = { program, opts, crash: null };
  // Netplay: in a room, DOS programs get IPX networking over the relay, PCs a network card on
  // the room's LAN and console games shared inputs.
  if (emulator instanceof DosRunner) emulator.netplay = netplayForDos();
  else if (emulator instanceof V86Runner) emulator.netplay = netplayForPc();
  else if (emulator instanceof EmulatorJsRunner) emulator.netplay = netplayForConsole();
  else if (emulator instanceof WindowsRunner) emulator.netplay = netplayForWindows();
  $('run-netplay').hidden = !emulator.netplay;
  $('run-netplay').textContent = netplayStatus();
  updateRestartHint();
  if (emulator.netplay) {
    log(`Netplay: ${netplayStatus()}`, false);
    const kind = emulator instanceof DosRunner ? 'dos' : emulator instanceof V86Runner ? 'pc' : emulator instanceof WindowsRunner ? 'windows' : 'console';
    setActivity({ title: currentDemo?.title ?? program.path.split('/').pop(), system: what, kind, demo: currentDemo?.id,
      multiplayer: Boolean(currentDemo?.multiplayer), round: currentRound });
  }
  // Touch gamepad and real gamepads: DOS and Windows programs (EmulatorJS has its own); shown at once on touch screens.
  const padFits = ['dos', 'windows'].includes(runningKind(program, opts));
  $('btn-pad').hidden = !padFits;
  gamepad.setMapping(padMapping());
  // Many Windows programs are used with the mouse: there the touch gamepad only comes with "Pad".
  setPad(runningKind(program, opts) === 'dos' && matchMedia('(pointer: coarse)').matches);
  gamepad.setReal(padFits);
  if (padFits && [...(navigator.getGamepads?.() ?? [])].some(Boolean)) log(REAL_PAD_HINT, false);
  $('btn-changes').hidden = !emulator.supportsFileSync;
  $('btn-pause').hidden = !emulator.supportsPause;
  setPaused(false);
  setSound(opts.sound);
  try {
    await emulator.start(workspace, program.path, opts);
  } catch (err) {
    console.error(err);
    // Nothing runs: no "Leave site?" prompt, "Reset" in the footer works, and a restart that
    // failed is not tried again when the page is reloaded.
    emulator.running = false;
    clearRestart();
    status(`Error: ${err.message || err}`);
    $('loader-detail').textContent = `Error: ${err.message || err}`;
    log(String(err?.stack || err), true);
    markCrash(`Could not start: ${err.message || err}`);
  }
}

$('btn-start').addEventListener('click', () => { if (!starting) start(); });

/**
 * Message box (modal dialog) with a title, text, an optional list of files and buttons.
 * Without actions it has a single OK button. An action's handler runs after the dialog closed.
 * @param {string} title
 * @param {string} text
 * @param {string[]} [files]
 * @param {boolean} [error]
 * @param {{label:string, primary?:boolean, run?:()=>void}[]} [actions]
 * @param {Node|null} [body] extra content below the text (makes the dialog wider)
 */
function showDialog(title, text, files = [], error = false, actions = [{ label: 'OK', primary: true }], body = null) {
  const dialog = $('msg-dialog');
  $('msg-title').textContent = title;
  $('msg-text').textContent = text;
  const max = 20;
  $('msg-files').replaceChildren(...files.slice(0, max).map((f) => Object.assign(document.createElement('li'), { textContent: f })),
    ...(files.length > max ? [Object.assign(document.createElement('li'), { className: 'more', textContent: `… and ${files.length - max} more` })] : []));
  $('msg-files').hidden = files.length === 0;
  dialog.classList.toggle('error', error);
  dialog.classList.toggle('wide', Boolean(body));
  $('msg-body').replaceChildren(...(body ? [body] : []));
  const buttons = actions.map((a) => {
    const b = el('button', { type: 'button', className: a.primary ? 'wx-btn wx-primary wx-small' : 'wx-btn wx-small', textContent: a.label });
    b.addEventListener('click', () => { dialog.close(); a.run?.(); });
    return b;
  });
  $('msg-actions').replaceChildren(...buttons);
  dialog.showModal();
  (buttons.find((b) => b.classList.contains('wx-primary')) ?? buttons[0]).focus();
}

const NOTHING_CHANGED = 'The program has not changed or created any files since it started. '
  + 'Save games usually only appear after you save in the program.';

// Changed files: first an overview, then download as ZIP or write back into the opened folder.
const fileCount = (n) => (n === 1 ? 'One file was' : `${n} files were`);
$('btn-changes').addEventListener('click', async () => {
  let files;
  try {
    files = (await emulator?.changedFiles()) ?? [];
  } catch (err) {
    showDialog('Reading the files failed', String(err.message || err), [], true);
    return;
  }
  message('');
  if (!files.length) {
    showDialog('Save – nothing changed', NOTHING_CHANGED);
    return;
  }
  const paths = files.map((f) => f.path);
  const download = async () => {
    try {
      await emulator.downloadChanges(files);
      showDialog('Downloaded', `${fileCount(files.length)} saved as a ZIP to your downloads.`);
    } catch (err) {
      showDialog('Download failed', String(err.message || err), [], true);
    }
  };
  const apply = async () => {
    try {
      await emulator.writeBack(files);
      showDialog('Changes applied', `${fileCount(files.length)} written to the opened folder "${workspace.name}".`);
    } catch (err) {
      showDialog('Applying failed', String(err.message || err), [], true);
    }
  };
  const canApply = Boolean(workspace?.dirHandle);
  const them = files.length === 1 ? 'it' : 'them';
  showDialog('Save – changed files',
    `${fileCount(files.length)} changed or created since the program started.`
      + (canApply ? ` Apply ${them} to the opened folder "${workspace.name}" or download them as a ZIP.`
        : ` Download ${them} as a ZIP to keep ${them}.`),
    paths, false, [
      { label: 'Cancel' },
      { label: 'Download as ZIP', primary: !canApply, run: download },
      ...(canApply ? [{ label: 'Apply to folder', primary: true, run: apply }] : []),
    ]);
});

// Sound on/off for every emulator (master gain in audio.js).
const SPEAKER_ON = '<path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/>';
const SPEAKER_OFF = '<path d="M11 5 6 9H3v6h3l5 4z"/><path d="m16 9 6 6M22 9l-6 6"/>';
function setSound(on) {
  setMuted(!on);
  const button = $('btn-sound');
  button.setAttribute('aria-pressed', String(on));
  button.classList.toggle('state-on', on);
  button.classList.toggle('state-off', !on);
  button.title = on ? 'Sound is on – click to switch it off' : 'Sound is off – click to switch it on';
  button.querySelector('svg').innerHTML = on ? SPEAKER_ON : SPEAKER_OFF;
  button.querySelector('span').textContent = on ? 'Sound on' : 'Sound off';
}
$('btn-sound').addEventListener('click', () => setSound(isMuted()));

// Pause/resume the emulation (each emulator has its own way, see the runners).
let paused = false;

// Activity light: does the emulator still draw? A click (or tap: phones have no tooltips) says it in words.
countDrawing();
activityLight($('run-light'), {
  running: () => Boolean(runInfo) && !$('run').hidden && $('loader').hidden,
  paused: () => paused || tabPaused,
  crashed: () => Boolean(runInfo?.crash),
});
$('run-light').addEventListener('click', () => message($('run-light').title));
function setPaused(value) {
  paused = value;
  const button = $('btn-pause');
  button.setAttribute('aria-pressed', String(paused));
  button.classList.toggle('state-on', !paused);
  button.classList.toggle('state-off', paused);
  button.title = paused ? 'Paused – click to continue' : 'Running – click to pause';
  button.querySelector('svg').innerHTML = paused ? '<path d="M9 5v14M15 5v14"/>' : '<path d="M7 5v14l12-7z"/>';
  button.querySelector('span').textContent = paused ? 'Paused' : 'Running';
}
$('btn-pause').addEventListener('click', () => {
  if (!emulator) return;
  setPaused(!paused);
  if (!tabPaused) emulator.setPaused(paused);
  status(paused ? 'Paused' : 'Running');
});

// A hidden tab pauses its program, but not in a multiplayer room: there the others wait for its
// answers. The Play/Pause button keeps showing what the user chose.
let tabPaused = false;
function updateTabPause() {
  const value = Boolean(emulator) && !$('btn-pause').disabled && tabHidden() && !inRoom();
  if (value === tabPaused) return;
  if (value && emulator.pausedInside) return; // the user paused with the emulator's own button
  tabPaused = value;
  if (!paused) emulator.setPaused(value);
}
onTabChange(updateTabPause);
// The room can be entered or lost while the tab is hidden.
netplayClient.addEventListener('members', updateTabPause);
netplayClient.addEventListener('close', updateTabPause);
netplayClient.addEventListener('gaveup', updateTabPause);

// Console: messages of the emulator below the picture.
function setConsoleOpen(open) {
  const button = $('btn-console');
  if ($('console').hidden !== open) return;
  $('console').hidden = !open;
  button.setAttribute('aria-expanded', String(open));
  button.title = open ? 'Hide the messages of the emulator' : 'Show the messages of the emulator';
  if (open) {
    consoleOut.scrollTop = consoleOut.scrollHeight;
    requestAnimationFrame(() => $('console').scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
  }
}
$('btn-console').addEventListener('click', () => setConsoleOpen($('console').hidden));

// Options while running: change the settings of this emulator and restart the program with them.
/** Which emulator runs the program: windows, dos, v86 or emulatorjs. */
function runningKind(program, opts) {
  if (program.kind === 'game') return SYSTEM_BY_ID.get(opts.system)?.emulator === 'v86' ? 'v86' : 'emulatorjs';
  return program.emulator;
}

/** A restart is being prepared (the page reloads right after): a second one is ignored. */
let restarting = false;

/** Keeps what savePlan stores for the next page load, then reloads (once, also on a double click). */
async function reloadWith(savePlan) {
  if (restarting) return;
  restarting = true;
  $('np-restart-btn').disabled = true;
  try {
    await savePlan();
  } catch (err) {
    restarting = false;
    $('np-restart-btn').disabled = false;
    showDialog('Restart failed', `The files could not be kept for the restart: ${err.message || err}`, [], true);
    return;
  }
  if (emulator) emulator.running = false; // skip the beforeunload prompt
  location.reload();
}

/**
 * Restarts the running program with other options: keeps the files for one reload, then reloads.
 * @param {object} options only the options the user changed (a demo remembers them as its own)
 */
function restartWith(options, { round = null } = {}) {
  const { program, opts } = runInfo;
  const { biosFiles, ...rest } = { ...opts, ...options };
  return reloadWith(async () => {
    if (currentDemo) {
      for (const [key, value] of Object.entries(options)) storeDemoOption(currentDemo, key, value);
      await saveRestart({ demoId: currentDemo.id, program: program.path, options: {}, round });
    } else {
      const files = [];
      // Plain bytes, not Blobs: some browsers (e.g. Brave) cannot read Blobs from IndexedDB after a reload.
      for (const f of workspace.files) files.push({ path: f.path, data: await f.load() });
      const bios = [];
      for (const b of biosFiles ?? []) bios.push({ name: b.name, data: new Uint8Array(await b.arrayBuffer()) });
      await saveRestart({ program: program.path, system: opts.system, options: rest, name: workspace.name,
        files, dirHandle: workspace.dirHandle, bios });
    }
  });
}

$('btn-options').addEventListener('click', () => {
  if (!runInfo) return;
  const { program, opts } = runInfo;
  const kind = runningKind(program, opts);
  const inputs = {};
  // A multiplayer demo started for the room gets its start parameters from the room (e.g.
  // "-nodes 2"): they are not the demo's own and must not be remembered as such.
  const fields = (DEMO_OPTION_FIELDS[kind] ?? []).filter(([key]) => !(currentDemo && demoPlayers && key === 'args'));
  const rows = fields.map(([key, label, sourceId]) => {
    let input;
    if (sourceId) {
      input = $(sourceId).cloneNode(true);
      input.removeAttribute('id');
      input.value = String(opts[key] ?? '');
    } else {
      input = el('input', { type: 'text', value: opts[key] ?? '', placeholder: 'e.g. s for Sound Blaster', spellcheck: false });
    }
    inputs[key] = input;
    return el('label', {}, label, input);
  });
  if (kind === 'windows') {
    const keep = el('input', { type: 'checkbox', checked: opts.persistent });
    inputs.persistent = keep;
    rows.push(el('label', { className: 'check' }, keep, ' Keep the virtual environment in the browser'));
  }
  const valueOf = (key, input) => {
    if (input.type === 'checkbox') return input.checked;
    const value = input.value.trim();
    return ['bpp', 'memory'].includes(key) ? Number(value) : value;
  };
  const before = Object.fromEntries(Object.entries(inputs).map(([key, input]) => [key, valueOf(key, input)]));
  const body = rows.length
    ? el('div', { className: 'demo-options run-options' }, ...rows)
    : el('p', { className: 'hint', textContent: 'This emulator has no settings here. Restart starts the game again from the beginning.' });
  const canSave = !$('btn-changes').hidden;
  showDialog('Options',
    `Restart starts ${program.path} again with these settings, without opening it again.`
      + (canSave ? ' Changed files that are not saved are lost.' : ''),
    [], false, [
      { label: 'Cancel' },
      ...(canSave ? [{ label: 'Save first …', run: () => $('btn-changes').click() }] : []),
      { label: 'Restart', primary: true, run: () => {
        // Only what the user changed (a demo remembers it as its own option).
        const chosen = Object.fromEntries(Object.entries(inputs).map(([key, input]) => [key, valueOf(key, input)])
          .filter(([key, value]) => value !== before[key]));
        restartWith(chosen);
      } },
    ], body);
});

// Report: a prefilled GitHub issue with what is known about the running program.
/** Option of the "Platform" dropdown of the issue form for the running program. */
function reportPlatform(program, opts) {
  if (program.kind !== 'game') {
    if (program.emulator === 'windows') return program.kind === 'win16' ? 'Windows 3.x' : 'Windows 95 – XP';
    return 'DOS';
  }
  if (opts.system === 'pc') return 'Operating system (CD, floppy or hard disk image)';
  const group = SUPPORTED_GROUPS.find((g) => g.ids?.includes(opts.system))?.title;
  return { 'Home computers': 'Home computer', Consoles: 'Console or handheld', Handhelds: 'Console or handheld', Arcade: 'Arcade' }[group] ?? 'Not sure';
}

/** Where the files came from, in one sentence. */
function reportSource() {
  if (currentDemo) return `Started the demo "${currentDemo.title}" on ${location.origin}${location.pathname}`;
  const n = workspace.files.length;
  const kind = workspace.dirHandle ? 'a folder' : /\.zip$/i.test(workspace.name) ? 'a ZIP file' : n === 1 ? 'a file' : 'files';
  return `Opened ${kind} (${n} file${n === 1 ? '' : 's'}, ${formatSize(totalSize(workspace))}) on ${location.origin}${location.pathname}`;
}

$('btn-report').addEventListener('click', async () => {
  if (!runInfo || !workspace) return;
  const { program, opts, crash } = runInfo;
  let hash;
  if (!program.remote) {
    try { hash = await sha256(await program.load()); } catch { /* e.g. image loaded in parts */ }
  }
  const { biosFiles, ...options } = opts;
  if (biosFiles?.length) options.bios = biosFiles.map((f) => f.name ?? f.path);
  const report = buildReport({
    program: program.path,
    platform: reportPlatform(program, opts),
    what: currentDemo ? `${currentDemo.title} (demo)` : `My own file ${program.path}`,
    emulator: $('run-emulator').textContent || EMULATOR_NAMES[program.emulator],
    source: reportSource(),
    hash,
    size: program.size,
    options,
    crash: crash ?? undefined,
    log: [...consoleOut.children].map((d) => d.textContent),
    browser: navigator.userAgent,
  });

  // Screenshot: the one taken at the crash, otherwise the picture right now.
  let shot = runInfo.crashShot ?? null;
  if (!shot) {
    try { shot = await emulator?.screenshot(); } catch { shot = null; }
  }

  // The fields of the issue form, editable before GitHub opens.
  const f = report.fields;
  const field = (label, input) => el('label', { className: 'report-field' }, el('span', { textContent: label }), input);
  const inputs = {
    title: el('input', { type: 'text', value: f.title }),
    what: el('input', { type: 'text', value: f.what }),
    platform: el('select', {}, ...PLATFORMS.map((p) => el('option', { value: p, textContent: p, selected: p === f.platform }))),
    problem: el('textarea', { rows: 10, value: f.problem }),
    steps: el('textarea', { rows: 5, value: f.steps }),
    browser: el('input', { type: 'text', value: f.browser }),
  };
  const checkbox = (text, checked, disabled) => {
    const box = el('input', { type: 'checkbox', checked, disabled });
    const label = el('label', { className: 'report-attach' }, box, el('span', { textContent: text }));
    label.hidden = disabled;
    return box;
  };
  const shotUrl = shot ? URL.createObjectURL(shot) : null;
  const attachShot = checkbox('Also download this screenshot to attach it to the issue.', Boolean(shot), !shot);
  const attach = checkbox(`Also download the program as a ZIP (${workspace.files.length} file${workspace.files.length === 1 ? '' : 's'}, ${formatSize(totalSize(workspace))} before packing) to attach it to the issue. Only for programs you are allowed to share.`,
    false, Boolean(currentDemo) || program.remote !== undefined); // demos are known, nothing to attach
  const body = el('div', { className: 'report-form' },
    field('Title', inputs.title),
    field('What did you try to run?', inputs.what),
    field('Platform', inputs.platform),
    field('What happened? Please add what you did and what went wrong.', inputs.problem),
    field('How can we see it ourselves?', inputs.steps),
    field('Browser and system', inputs.browser),
    ...(shotUrl ? [el('img', { className: 'report-shot', src: shotUrl, alt: 'Screenshot of the emulator' })] : []),
    attachShot.parentElement,
    attach.parentElement,
    el('p', { className: 'report-note', textContent: 'GitHub opens in a new tab with this filled in. Check it there and send it; you need a GitHub account.'
      + (shot || !attach.disabled ? ' Downloaded files are attached by dragging them into the "What happened?" field on GitHub (up to 25 MB).' : '') }));

  const download = (blob, name) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  };
  const baseName = (workspace.name || 'program').replace(/[^\w.-]+/g, '_');

  showDialog(crash ? 'Report the crash on GitHub' : 'Report a problem on GitHub',
    'You can change everything below before it goes to GitHub.', [], false, [
      { label: 'Cancel', run: () => shotUrl && URL.revokeObjectURL(shotUrl) },
      { label: 'Open GitHub issue', primary: true, run: async () => {
        const edited = Object.fromEntries(Object.entries(inputs).map(([k, input]) => [k, input.value]));
        window.open(fittingIssueUrl(edited), '_blank', 'noopener');
        if (shotUrl) URL.revokeObjectURL(shotUrl);
        if (attachShot.checked && shot) download(shot, `${baseName}-screenshot.png`);
        if (!attach.checked) return;
        try {
          const blob = await zipFiles(workspace.files);
          if (blob.size > MAX_ATTACHMENT) {
            showDialog('ZIP too large for GitHub', `The packed program has ${formatSize(blob.size)}; GitHub accepts up to 25 MB. Please describe where it can be downloaded instead.`, [], true);
            return;
          }
          download(blob, `${baseName}-report.zip`);
        } catch (err) {
          showDialog('Packing failed', String(err.message || err), [], true);
        }
      } },
    ], body);
});

// Fullscreen: the whole emulator area (canvas or player) covers the screen. In Chrome and Edge
// the Esc key is then given to the program (Keyboard Lock); holding Esc leaves fullscreen.
// Where the browser has no fullscreen for a part of the page (iPhone), the area fills the window.
$('btn-fullscreen').addEventListener('click', async () => {
  try {
    await $('screen').requestFullscreen();
  } catch {
    fillWindow(true);
    return;
  }
  try { await navigator.keyboard?.lock?.(['Escape']); } catch { /* Esc leaves fullscreen */ }
});
function fillWindow(on) {
  $('screen').classList.toggle('fill', on);
  $('btn-unfill').hidden = !on;
}
$('btn-unfill').addEventListener('click', () => fillWindow(false));
document.addEventListener('fullscreenchange', () => {
  if (!document.fullscreenElement) navigator.keyboard?.unlock?.();
});

// Virtual keyboard: keys the browser keeps for itself (Esc releases the mouse) or that are
// hard to type. Ctrl, Alt and Shift stay pressed for the next key.
{
  const panel = $('keys-panel');
  const held = new Set();
  const button = (label, title, onPress, extra = '') => {
    const b = el('button', { type: 'button', className: `key ${extra}`.trim(), textContent: label, title });
    b.addEventListener('pointerdown', (e) => e.preventDefault()); // keep the focus in the emulator
    b.addEventListener('click', onPress);
    return b;
  };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function press(keys) {
    if (!emulator) return;
    for (const key of keys) emulator.sendKey(key, true);
    await sleep(80);
    for (const key of [...keys].reverse()) emulator.sendKey(key, false);
  }
  async function pressWithHeld(key) {
    const mods = [...held].map((id) => KEY_BY_ID.get(id));
    held.clear();
    panel.querySelectorAll('.hold[aria-pressed="true"]').forEach((b) => b.setAttribute('aria-pressed', 'false'));
    await press([...mods, key]);
  }
  const add = (parent, key, extra = '') => parent.append(button(key.label, `Send ${key.id}`, () => pressWithHeld(key), extra));
  const separator = () => el('span', { className: 'sep' });

  // Letters, digits and signs: phones do not open their own keyboard for an emulator.
  const letters = el('div', { className: 'keys-letters', hidden: true });
  for (const [chars, signs] of [['1234567890', []], ['QWERTYUIOP', []],
    ['ASDFGHJKL', ['Minus', 'Semicolon']], ['ZXCVBNM', ['Comma', 'Period', 'Slash', 'Backslash']]]) {
    const row = el('div', {});
    for (const id of [...[...chars].map((c) => (/\d/.test(c) ? `Digit${c}` : `Key${c}`)), ...signs]) add(row, KEY_BY_ID.get(id));
    letters.append(row);
  }

  // The other keys: they wrap, on phones they are a strip to push sideways.
  const strip = el('div', { className: 'keys-strip' });
  const abc = button('ABC', 'Show letters and digits', () => {
    letters.hidden = !letters.hidden;
    abc.setAttribute('aria-pressed', String(!letters.hidden));
  }, 'wide');
  abc.setAttribute('aria-pressed', 'false');
  strip.append(abc);
  for (const id of ['Enter', 'Space', 'Backspace', 'Escape', 'Tab']) add(strip, KEY_BY_ID.get(id), id === 'Tab' ? '' : 'wide');
  for (const key of VIRTUAL_KEYS.filter((k) => k.modifier).reverse()) {
    const b = button(key.label, `Hold ${key.label} for the next key`, () => {
      const on = !held.has(key.id);
      if (on) held.add(key.id); else held.delete(key.id);
      b.setAttribute('aria-pressed', String(on));
    }, 'wide hold');
    b.setAttribute('aria-pressed', 'false');
    strip.append(b);
  }
  const groups = [
    ['ArrowLeft', 'ArrowUp', 'ArrowDown', 'ArrowRight'],
    VIRTUAL_KEYS.filter((key) => /^F\d+$/.test(key.id)).map((key) => key.id),
    ['Insert', 'Delete', 'Home', 'End', 'PageUp', 'PageDown'],
  ];
  for (const group of groups) {
    strip.append(separator());
    for (const id of group) add(strip, KEY_BY_ID.get(id));
  }
  strip.append(separator(), button('Ctrl+Alt+Del', 'Send Ctrl+Alt+Del', () => press(['Control', 'Alt', 'Delete'].map((id) => KEY_BY_ID.get(id))), 'wide'));
  panel.append(letters, strip, el('p', { className: 'hint', textContent: 'Ctrl, Alt and Shift stay pressed for the next key. '
    + 'In fullscreen (Chrome, Edge) the real Esc key goes to the program; hold Esc to leave fullscreen.' }));

  $('btn-keys').addEventListener('click', () => {
    panel.hidden = !panel.hidden;
    $('btn-keys').setAttribute('aria-expanded', String(!panel.hidden));
  });
}

// Touch gamepad over the picture (js/gamepad.js); which key each button sends is set per program.
const gamepad = createGamepad($('screen'), {
  send: (key, pressed) => emulator?.sendKey(key, pressed),
  onSettings: () => showPadMapping(),
});
/** Name under which the gamepad mapping of the running program is remembered. */
function padProgramKey() {
  return currentDemo ? `demo:${currentDemo.id}` : `file:${runInfo?.program.path ?? ''}`;
}
/** The mapping of the running program: saved by the user, else from the demo list, else the defaults. */
const padMapping = () => loadMapping(padProgramKey(), currentDemo?.pad);
const REAL_PAD_HINT = 'Gamepad found: its buttons press keys of the program. Which ones: "Pad", then the gear.';
window.addEventListener('gamepadconnected', () => {
  if (runInfo && !$('btn-pad').hidden) log(REAL_PAD_HINT, false);
});
function setPad(on) {
  gamepad.setVisible(on);
  $('btn-pad').setAttribute('aria-pressed', String(on));
  $('btn-pad').title = on ? 'Hide the touch gamepad' : 'Touch gamepad over the picture (for phones and tablets); a real gamepad presses the same keys';
}
$('btn-pad').addEventListener('click', () => setPad(!gamepad.visible));
window.addEventListener('blur', () => gamepad.releaseAll()); // no key may stay pressed

/** Display name of a key in the mapping choice, e.g. "Esc (Escape)", "A". */
const keyChoiceName = (key) => (key.label === key.id || /^(Key|Digit)/.test(key.id) ? key.label : `${key.label} (${key.id.replace(/([a-z])([A-Z])/g, '$1 $2')})`);

function showPadMapping() {
  if (!runInfo) return;
  const mapping = padMapping();
  const selects = {};
  const rows = PAD_BUTTONS.map(([id, name]) => {
    const select = el('select', {});
    select.append(el('option', { value: '', textContent: '– nothing –' }),
      ...VIRTUAL_KEYS.map((key) => el('option', { value: key.id, textContent: keyChoiceName(key) })));
    select.value = mapping[id] ?? '';
    selects[id] = select;
    return el('label', {}, name, select);
  });
  const body = el('div', { className: 'demo-options run-options pad-map' }, ...rows);
  const apply = (next) => {
    saveMapping(padProgramKey(), next);
    gamepad.setMapping(padMapping());
  };
  showDialog('Gamepad keys',
    `Which key each gamepad button sends to ${currentDemo ? currentDemo.title : runInfo.program.path}. `
      + 'For the buttons on the screen and for a real gamepad (Bluetooth or USB). Remembered in your browser for this program. '
      + 'Look into the help or the setup of the game for its keys.',
    [], false, [
      { label: 'Cancel' },
      { label: 'Reset to defaults', run: () => apply(null) },
      { label: 'Save', primary: true, run: () => apply(Object.fromEntries(Object.entries(selects).map(([id, s]) => [id, s.value]))) },
    ], body);
}

$('btn-restart').addEventListener('click', () => {
  const quit = async () => {
    if (emulator) emulator.running = false; // skip the beforeunload prompt
    await clearRestart(); // quitting while a restarted program loads: do not start it again
    location.reload();
  };
  const canSave = !$('btn-changes').hidden;
  showDialog('Quit the program?',
    canSave ? 'Files the program changed are lost unless you save them first.' : 'The program is stopped and you go back to the start page.',
    [], false, [
      { label: 'Cancel' },
      ...(canSave ? [{ label: 'Save first …', run: () => $('btn-changes').click() }] : []),
      { label: 'Quit', primary: true, run: quit },
    ]);
});

// While a program runs, keys that games use must not scroll the page
// (arrow keys, space, page up/down, home/end). The emulators still get them.
const SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' ', 'Spacebar', 'PageUp', 'PageDown', 'Home', 'End']);
/**
 * Keys for the page itself: everything inside a dialog, and Space/Enter on a button or link of
 * the page that was reached with the keyboard (Tab, it shows a focus ring). They are not passed
 * on to the emulators, which listen on the window and would swallow them (js-dos cancels them).
 * A button that was only clicked with the mouse keeps no keys from the game.
 */
function pageKey(e) {
  const t = e.target;
  if (!(t instanceof Element)) return false;
  if (t.closest('dialog')) return true;
  return (e.key === ' ' || e.key === 'Enter') && !t.closest('#screen')
    && t.matches('button:focus-visible, a[href]:focus-visible, summary:focus-visible');
}
for (const type of ['keydown', 'keyup']) {
  window.addEventListener(type, (e) => {
    if (!emulator?.running || $('run').hidden) return;
    if (pageKey(e)) {
      e.stopPropagation(); // the default action (pressing the button) still happens
      return;
    }
    if (type !== 'keydown' || !SCROLL_KEYS.has(e.key)) return;
    const t = e.target;
    if (t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    e.preventDefault();
  }, { capture: true });
}

window.addEventListener('beforeunload', (e) => {
  if (emulator?.running) e.preventDefault();
});

// ---------------------------------------------------------------------------
// Demo launcher: free programs/games fetched at build time (see demos/demos.json)

/** Downloads and starts a demo, unless another program is prepared or runs. */
function launchDemo(demo, button) {
  return exclusively(() => loadDemo(demo, button));
}

async function loadDemo(demo, button = el('button')) {
  const label = button.textContent;
  button.disabled = true;
  try {
    if (demo.image) {
      // Large disk image in parts: v86 downloads only the parts the system reads.
      const name = demo.file.split('/').pop();
      const remote = { url: new URL(`demos/${demo.file}.zst`, document.baseURI).href, ...demo.image };
      const ws = { name, files: [{ path: name, size: demo.image.size, remote,
        read: async () => new Uint8Array(0), load: async () => { throw new Error('The image is loaded in parts.'); } }] };
      await openWorkspace(async () => ws, { demo, system: demo.system, ...demoStart(demo) });
      return;
    }
    const data = await fetchWithProgress(`demos/${demo.file}`, (loaded, total) => {
      button.textContent = total ? `Loading … ${Math.round((loaded / total) * 100)} %` : 'Loading …';
    });
    const file = new File([data], demo.file.split('/').pop());
    await openWorkspace(() => fromFileList([file]), { demo, system: demo.system, ...demoStart(demo) });
  } catch (err) {
    showError(`Could not load the demo: ${err.message || err}`);
    clearRestart(); // a restart that failed is not tried again on the next page load
  } finally {
    button.disabled = false;
    button.textContent = label;
  }
}


let demoAnchor = null; // tree entry the detail popover belongs to

// ---------------------------------------------------------------------------
// Options per demo: shown in the info popover, remembered per demo.

const DEMO_OPTIONS_KEY = 'runthemall-demo-options';

/** Which emulator runs a demo. */
function demoEmulator(demo) {
  if (demo.system) return SYSTEM_BY_ID.get(demo.system)?.emulator === 'v86' ? 'v86' : 'emulatorjs';
  return /windows/i.test(demo.platform) ? 'windows' : 'dos';
}

/**
 * Option fields per emulator: [option key, label, id of the general setting it copies its choices from].
 * Start parameters (args) are a text field.
 */
const DEMO_OPTION_FIELDS = {
  windows: [['wine', 'Wine version', 'opt-wine'], ['threads', 'Threads', 'opt-threads'],
    ['resolution', 'Resolution', 'opt-resolution'], ['bpp', 'Colour depth', 'opt-bpp'], ['args', 'Start parameters', null]],
  dos: [['cycles', 'CPU speed', 'opt-cycles'], ['args', 'Start parameters', null]],
  v86: [['memory', 'Memory', 'opt-memory']],
  emulatorjs: [],
};

function savedDemoOptions() {
  try { return JSON.parse(storageGet(DEMO_OPTIONS_KEY) || '{}'); } catch { return {}; }
}

/** Options for starting a demo: general settings < what the demo needs < what the user chose for it. */
function demoOptions(demo) {
  const own = savedDemoOptions()[demo.id] ?? {};
  const fromDemo = Object.fromEntries(['wine', 'args', 'cycles', 'memory', 'bpp'].filter((k) => demo[k]).map((k) => [k, demo[k]]));
  const merged = { ...fromDemo, ...own };
  if ('bpp' in merged) merged.bpp = Number(merged.bpp);
  if ('memory' in merged) merged.memory = Number(merged.memory);
  return merged;
}

/**
 * What a demo starts. In a multiplayer room with at least two players, demos with `netplay`
 * (demos.json) start the game's network setup instead, e.g. Doom's IPXSETUP.EXE; "{players}" in
 * its arguments and DOS commands becomes the number of players in the room. A game with one server
 * (Quake) gives the others their own arguments (`guestArgs`): the host of the room is the server.
 */
function demoStart(demo) {
  const options = demoOptions(demo);
  const np = demo.netplay;
  const players = netplayClient.connected ? netplayClient.members.length : 0;
  demoPlayers = np && players >= 2 ? players : 0;
  if (!np || players < 2) return { program: demo.start, options };
  const fill = (s) => s.replaceAll('{players}', String(players));
  return {
    program: np.start ?? demo.start,
    options: { ...options, args: fill((netplayClient.isHost ? null : np.guestArgs) ?? np.args ?? ''), prelude: (np.prelude ?? []).map(fill) },
  };
}

function storeDemoOption(demo, key, value) {
  const all = savedDemoOptions();
  all[demo.id] = { ...all[demo.id], [key]: value };
  storageSet(DEMO_OPTIONS_KEY, JSON.stringify(all));
}

/** Builds the option form of a demo inside the popover. */
function demoOptionsForm(demo) {
  const current = { ...readCurrentOptions(), ...demoOptions(demo) };
  const fields = [...DEMO_OPTION_FIELDS[demoEmulator(demo)]];
  const rows = fields.map(([key, label, sourceId]) => {
    let input;
    if (sourceId) {
      input = $(sourceId).cloneNode(true);
      input.removeAttribute('id');
      input.value = String(current[key]);
      input.querySelectorAll('option').forEach((o) => { o.selected = o.value === String(current[key]); });
    } else {
      input = el('input', { type: 'text', value: current[key] ?? '', placeholder: 'e.g. s for Sound Blaster', spellcheck: false });
    }
    input.addEventListener('change', () => storeDemoOption(demo, key, input.value.trim()));
    return el('label', {}, label, input);
  });
  const sound = el('input', { type: 'checkbox', checked: current.sound });
  sound.addEventListener('change', () => storeDemoOption(demo, 'sound', sound.checked));
  rows.push(el('label', { className: 'check' }, sound, ' Sound'));
  const reset = el('button', { type: 'button', className: 'linklike', textContent: 'Reset to defaults' });
  reset.addEventListener('click', () => {
    const all = savedDemoOptions();
    delete all[demo.id];
    storageSet(DEMO_OPTIONS_KEY, JSON.stringify(all));
    showDemoDetail(demo, demoAnchor, true);
  });
  return el('div', { className: 'demo-options' }, ...rows,
    el('p', { className: 'hint' }, 'Only for this demo, remembered in your browser. ', reset));
}

/** The "Multiplayer" badge of a demo that can be played together in a room (demos.json: multiplayer). */
function multiplayerBadge() {
  const badge = el('span', { className: 'mp-badge', title: 'Can be played together: open Multiplayer, enter a room, then start it' });
  badge.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="3.2"/><path d="M3 19.5c.6-3.2 3-5 6-5s5.4 1.8 6 5"/><circle cx="17" cy="9" r="2.6"/><path d="M16.2 14.6c2.6.1 4.3 1.7 4.8 4.4"/></svg>';
  badge.append('Multiplayer');
  return badge;
}

/** Shows description, credits and the start button of a demo below the carousel. */
function showDemoDetail(demo, anchor, optionsOpen = false) {
  const start = el('button', { type: 'button', className: 'wx-btn wx-go wx-small', textContent: 'Start' });
  start.addEventListener('click', () => launchDemo(demo, start));
  const optionsButton = el('button', { type: 'button', className: 'wx-btn wx-small', textContent: 'Options' });
  optionsButton.setAttribute('aria-expanded', String(optionsOpen));
  const form = demoOptionsForm(demo);
  form.hidden = !optionsOpen;
  optionsButton.addEventListener('click', () => {
    form.hidden = !form.hidden;
    optionsButton.setAttribute('aria-expanded', String(!form.hidden));
    placeDemoDetail();
    revealDemoDetail();
  });
  const close = el('button', { type: 'button', className: 'demo-close', title: 'Close', textContent: '×' });
  close.setAttribute('aria-label', 'Close');
  close.addEventListener('click', hideDemoDetail);
  const link = el('a', { href: demo.homepage, textContent: demo.author, rel: 'noopener' });
  $('demo-detail').replaceChildren(
    close,
    el('div', { className: 'demo-info' },
      el('h3', { textContent: demo.title }),
      el('p', { className: 'demo-meta' }, `${demo.platform} · ${demo.emulator} · ${demo.start}`, ...(demo.multiplayer ? [' ', multiplayerBadge()] : [])),
      el('p', { textContent: demo.description }),
      el('p', { className: 'demo-meta' }, 'by ', link, ` · ${demo.license}`)),
    el('div', { className: 'demo-actions' }, start, optionsButton),
    form,
  );
  $('demo-detail').style.setProperty('--tile', platformStyle(demo.platform).color);
  $('demo-tree').querySelectorAll('[aria-current]').forEach((b) => b.removeAttribute('aria-current'));
  anchor.setAttribute('aria-current', 'true');
  demoAnchor = anchor;
  $('demo-detail').hidden = false;
  placeDemoDetail();
  return start;
}

function hideDemoDetail() {
  $('demo-detail').hidden = true;
  demoAnchor?.removeAttribute('aria-current');
  demoAnchor = null;
}

/** Scrolls the carousel sideways (not the page) so that a tile is fully visible. */
function showTile(tile) {
  const c = carousel.getBoundingClientRect();
  const t = tile.getBoundingClientRect();
  if (t.left < c.left) carousel.scrollBy({ left: t.left - c.left - 4, behavior: 'smooth' });
  else if (t.right > c.right) carousel.scrollBy({ left: t.right - c.right + 4, behavior: 'smooth' });
}

/** Scrolls the page just enough to show the whole demo info with its Start button. */
function revealDemoDetail() {
  requestAnimationFrame(() => $('demo-detail').scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
}

/** Points the arrows of the demo list at its category tile and of the info panel at the selected demo. */
function placeDemoDetail() {
  const point = (panel, target) => {
    if (panel.hidden || !target) return;
    const t = target.getBoundingClientRect();
    const p = panel.getBoundingClientRect();
    panel.style.setProperty('--arrow', `${Math.min(Math.max(t.left + t.width / 2 - p.left, 24), p.width - 24)}px`);
  };
  point($('demo-list'), carousel.querySelector('.demo-tile[aria-expanded="true"]'));
  point($('demo-detail'), demoAnchor);
}

// Carousel: arrow buttons scroll by about one view, fading edges show there is more.
const carousel = $('demo-tree');
function updateCarousel() {
  const max = carousel.scrollWidth - carousel.clientWidth;
  const atStart = carousel.scrollLeft <= 2;
  const atEnd = carousel.scrollLeft >= max - 2;
  $('demo-prev').disabled = atStart;
  $('demo-next').disabled = atEnd;
  $('demo-prev').parentElement.hidden = max <= 2;
  // Own scroll bar: thumb size = visible part, position = scroll position.
  const bar = $('demo-bar');
  bar.hidden = max <= 2;
  if (!bar.hidden) {
    const thumb = bar.firstElementChild;
    const width = Math.max(40, bar.clientWidth * (carousel.clientWidth / carousel.scrollWidth));
    thumb.style.width = `${width}px`;
    thumb.style.left = `${(bar.clientWidth - width) * (carousel.scrollLeft / max)}px`;
  }
  carousel.parentElement.classList.toggle('more-left', !atStart);
  carousel.parentElement.classList.toggle('more-right', !atEnd);
  placeDemoDetail();
}
const scrollCarousel = (dir) => {
  const tile = carousel.querySelector('.demo-tile');
  const step = tile ? tile.offsetWidth + parseFloat(getComputedStyle(carousel).columnGap || '0') : 260;
  const tiles = Math.max(1, Math.floor(carousel.clientWidth / step));
  carousel.scrollBy({ left: dir * tiles * step, behavior: 'smooth' });
};
$('demo-prev').addEventListener('click', () => scrollCarousel(-1));

/** Ends a drag: snapping is switched on again and the carousel glides to the nearest tile. */
function snapCarousel() {
  const left = carousel.scrollLeft;
  carousel.classList.remove('dragging');
  carousel.scrollLeft = left;
  const gap = parseFloat(getComputedStyle(carousel).columnGap) || 0;
  const step = (carousel.querySelector('.demo-tile')?.offsetWidth ?? 250) + gap;
  carousel.scrollTo({ left: Math.round(left / step) * step, behavior: 'smooth' });
}

// Own scroll bar: drag the thumb, or click the track to jump there.
{
  const bar = $('demo-bar');
  const thumb = bar.firstElementChild;
  let drag = null; // { x, left }
  const ratio = () => (carousel.scrollWidth - carousel.clientWidth) / Math.max(1, bar.clientWidth - thumb.offsetWidth);
  bar.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    if (e.target !== thumb) {
      // Jump so that the thumb is centred under the pointer.
      const x = e.clientX - bar.getBoundingClientRect().left - thumb.offsetWidth / 2;
      carousel.scrollLeft = x * ratio();
    }
    drag = { x: e.clientX, left: carousel.scrollLeft };
    bar.setPointerCapture(e.pointerId);
    bar.classList.add('dragging');
    carousel.classList.add('dragging');
  });
  bar.addEventListener('pointermove', (e) => {
    if (drag) carousel.scrollLeft = drag.left + (e.clientX - drag.x) * ratio();
  });
  const end = () => {
    if (!drag) return;
    drag = null;
    bar.classList.remove('dragging');
    snapCarousel();
  };
  bar.addEventListener('pointerup', end);
  bar.addEventListener('pointercancel', end);
}

// Drag the carousel sideways with the mouse (touch and trackpads scroll natively).
{
  let drag = null; // { x, left, moved }
  carousel.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    drag = { x: e.clientX, left: carousel.scrollLeft, moved: false };
  });
  window.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    if (!drag.moved && Math.abs(dx) < 5) return; // a small wobble is still a click
    if (!drag.moved) {
      drag.moved = true;
      carousel.classList.add('dragging');
    }
    carousel.scrollLeft = drag.left - dx;
  });
  window.addEventListener('pointerup', () => {
    if (!drag) return;
    if (drag.moved) {
      snapCarousel();
      // The click right after releasing belongs to the drag, not to a demo.
      const swallow = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
      window.addEventListener('click', swallow, { capture: true });
      setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 0);
    }
    drag = null;
  });
  carousel.addEventListener('dragstart', (e) => e.preventDefault()); // no ghost images of the logos
}
$('demo-next').addEventListener('click', () => scrollCarousel(1));
carousel.addEventListener('scroll', updateCarousel, { passive: true });
new ResizeObserver(updateCarousel).observe(carousel);
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (!$('demo-detail').hidden) {
    demoAnchor?.focus();
    hideDemoDetail();
  } else if (!$('demo-list').hidden) {
    const tile = carousel.querySelector('.demo-tile[aria-expanded="true"]');
    tile?.focus();
    tile?.click();
  }
});

/** Opens the list of demos of one category below the carousel (or closes it when it is already open). */
function openCategory(tile, platform, demos) {
  const list = $('demo-list');
  const wasOpen = tile.getAttribute('aria-expanded') === 'true';
  carousel.querySelectorAll('.demo-tile[aria-expanded="true"]').forEach((t) => t.setAttribute('aria-expanded', 'false'));
  hideDemoDetail();
  if (wasOpen) {
    list.hidden = true;
    return;
  }
  tile.setAttribute('aria-expanded', 'true');
  const items = demos.map((demo) => {
    // Cover, logo or title screen of the demo (demos/pictures, see demos/pictures/README.md), if there is one.
    const picture = demo.picture
      ? el('img', { className: 'demo-picture', src: `demos/${demo.picture}`, alt: '', loading: 'lazy', decoding: 'async' })
      : el('span', { className: 'demo-picture' });
    const button = el('button', { type: 'button', className: 'demo-item', title: demo.description },
      picture,
      el('span', { className: 'demo-text' },
        el('span', { className: 'demo-name', textContent: demo.title }),
        el('span', { className: 'demo-file' }, demo.start, ...(demo.multiplayer ? [multiplayerBadge()] : []))));
    button.addEventListener('click', () => {
      if (demoAnchor === button) hideDemoDetail();
      else {
        showDemoDetail(demo, button);
        revealDemoDetail();
      }
    });
    button.addEventListener('dblclick', () => showDemoDetail(demo, button).click());
    return el('li', {}, button);
  });
  list.replaceChildren(
    el('h3', { textContent: `${platform} – ${demos.length === 1 ? '1 demo' : `${demos.length} demos`}` }),
    el('ul', {}, ...items));
  list.style.setProperty('--tile', platformStyle(platform).color);
  list.hidden = false;
  showTile(tile);
  placeDemoDetail();
  requestAnimationFrame(() => list.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
}

/** Builds the carousel: one tile per platform (in order of first appearance); a click opens its demos. */
function renderDemoTree(list) {
  const groups = new Map();
  for (const demo of list) {
    if (!groups.has(demo.platform)) groups.set(demo.platform, []);
    groups.get(demo.platform).push(demo);
  }
  // The platforms in the order of demos.json, the demos of each platform by name.
  for (const demos of groups.values()) demos.sort((x, y) => x.title.localeCompare(y.title, 'en'));
  $('demo-list').hidden = true;
  hideDemoDetail();
  carousel.replaceChildren(...[...groups].map(([platform, demos]) => {
    const { logo, icon, color } = platformStyle(platform);
    const iconBox = el('span', { className: logo ? 'tile-icon logo' : 'tile-icon' });
    if (logo) iconBox.append(el('img', { src: logo, alt: '', width: 56, height: 56, decoding: 'async' }));
    else iconBox.innerHTML = icon; // own static SVG markup from platforms.js
    const tile = el('button', { type: 'button', className: 'demo-tile', title: `Show the ${platform} demos` },
      iconBox,
      el('span', { className: 'tile-name', textContent: platform }),
      el('span', { className: 'tile-count', textContent: demos.length === 1 ? '1 demo' : `${demos.length} demos` }));
    tile.setAttribute('aria-expanded', 'false');
    tile.setAttribute('aria-controls', 'demo-list');
    tile.style.setProperty('--tile', color);
    tile.addEventListener('click', () => openCategory(tile, platform, demos));
    return tile;
  }));
  updateCarousel();
}

/** Sidebar: all supported platforms, grouped, with logo or icon. */
function renderPlatforms() {
  $('platform-list').replaceChildren(...SUPPORTED_GROUPS.map((group) => el('section', { className: 'platform-group' },
    el('h3', { textContent: group.title }),
    el('ul', {}, ...supportedItems(group, SYSTEM_BY_ID).map((item) => {
      const icon = el('span', { className: item.logo ? 'platform-icon logo' : 'platform-icon' });
      if (item.logo) icon.append(el('img', { src: item.logo, alt: '', width: 22, height: 22, decoding: 'async' }));
      else icon.innerHTML = item.icon; // own static SVG markup from platforms.js
      const li = el('li', { title: item.tooltip }, icon, el('span', { className: 'platform-name', textContent: item.label }));
      // Hovering a platform highlights its emulator in the right sidebar.
      const card = () => document.querySelector(`.emu-card[data-emulator="${item.emulator}"]`);
      li.addEventListener('mouseenter', () => card()?.classList.add('highlight'));
      li.addEventListener('mouseleave', () => card()?.classList.remove('highlight'));
      if (item.bios) li.append(el('span', { className: 'bios-tag', textContent: 'BIOS', title: 'Needs an original BIOS file' }));
      return li;
    })))));
}
renderPlatforms();

// Phones: the platforms and emulators are folded, so that the page is short. Elsewhere they are always open.
const phone = matchMedia('(max-width: 600px)');
function foldPanels() {
  for (const fold of document.querySelectorAll('details.fold')) {
    fold.open = !phone.matches;
    fold.querySelector('summary').tabIndex = phone.matches ? 0 : -1;
  }
}
phone.addEventListener('change', foldPanels);
foldPanels();

// Phone held sideways: toolbar and picture fill the screen, the page header is above it.
const sideways = matchMedia('(max-height: 500px) and (min-width: 601px)');
const showRun = () => { if (sideways.matches && !$('run').hidden) $('run').scrollIntoView({ block: 'start' }); };
sideways.addEventListener('change', () => requestAnimationFrame(showRun));

// Own operating system: any disk image boots as a complete PC (v86).
$('btn-own-os').addEventListener('click', () => $('input-own-os').click());
$('input-own-os').addEventListener('change', (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (file) exclusively(() => openWorkspace(() => fromFileList([file]), { program: file.name, system: 'pc' }));
});

// In a multiplayer room the list shows only the demos to play together (`multiplayer` in demos.json);
// a link below the heading shows all of them again (a PC or a Windows program also has a network there).
let allDemos = [];
let roomShowsAll = false;
let shownDemos = ''; // what the carousel shows now: 'all' or 'multiplayer'
function updateDemoFilter() {
  if (!allDemos.length) return;
  const room = inRoom();
  if (!room) roomShowsAll = false;
  const only = room && !roomShowsAll;
  $('demos-room').hidden = !room;
  $('demos-room-text').textContent = only
    ? 'You are in a room: only the demos to play together are shown.'
    : 'You are in a room: all demos are shown.';
  $('demos-room-toggle').textContent = only ? 'Show all demos' : 'Only multiplayer demos';
  const want = only ? 'multiplayer' : 'all';
  if (want === shownDemos) return; // do not close an open list when only the members change
  shownDemos = want;
  renderDemoTree(only ? allDemos.filter((d) => d.multiplayer) : allDemos);
}
$('demos-room-toggle').addEventListener('click', () => {
  roomShowsAll = !roomShowsAll;
  updateDemoFilter();
});
netplayClient.addEventListener('members', updateDemoFilter);
netplayClient.addEventListener('close', updateDemoFilter);
// Leaving with the button sends no event; lobby.js closes the room in its own click handler.
$('np-leave').addEventListener('click', () => setTimeout(updateDemoFilter));

const demoList = fetch('demos/demos.json')
  .then((r) => (r.ok ? r.json() : null))
  .then((list) => {
    if (!list?.length) return [];
    allDemos = list;
    updateDemoFilter();
    $('demos').hidden = !$('run').hidden || !$('choose').hidden;
    return list;
  })
  .catch(() => []);

// Netplay lobby (js/lobby.js). An invitation link starts its demo once the page is in the room;
// when the host restarts a multiplayer demo for more players, the others restart it as well.
const lobbyReady = initLobby($, {
  startDemo: async (id) => {
    const demo = (await demoList).find((d) => d.id === id);
    if (demo && !emulator) launchDemo(demo);
  },
  restartDemo: (r) => {
    if (emulator && currentDemo?.id === r.demo) restartWith({}, { round: r }); // reload, then startRound
    else if (!busy()) startRound(r);
    else offerRound(r); // another program: only when the member wants to
  },
  memberStarted,
  joinDemo,
});

/**
 * The host started a demo for the room while this page runs (or loads) another program: that
 * program is not stopped without asking; a note in the room panel lets the member join the round.
 * @param {{demo:string, round:string, players:number}} r
 */
async function offerRound(r) {
  const demo = (await demoList).find((d) => d.id === r.demo);
  if (!demo) return;
  lobbyNote(`The host starts ${demo.title} for ${r.players} players.`, { label: 'Join', run: () => {
    if (!emulator) {
      lobbyNote('');
      startRound(r);
      return;
    }
    confirmSwitch(demo, () => r);
  } });
}

/** Asks before the running program is stopped for a demo of the room; makeRound gives its round or null. */
function confirmSwitch(demo, makeRound) {
  const canSave = !$('btn-changes').hidden;
  showDialog(`Join ${demo.title}?`,
    `The running program is stopped and ${demo.title} starts with the room.`
      + (canSave ? ' Files the program changed are lost unless you save them first.' : ''),
    [], false, [
      { label: 'Cancel' },
      ...(canSave ? [{ label: 'Save first …', run: () => $('btn-changes').click() }] : []),
      { label: 'Join', primary: true, run: () => {
        const round = makeRound();
        reloadWith(() => saveRestart({ demoId: demo.id, program: demo.start, options: {}, round }));
      } },
    ]);
}

/**
 * A member started a program: ask whether to start it as well. Only demos can be started from
 * here, the files of others stay with them; then the dialog just tells what was started.
 * @param {number} peer
 * @param {{title:string, system:string, net:string, demo:string, start:string}} activity
 */
async function memberStarted(peer, activity) {
  const demo = (await demoList).find((d) => d.id === activity.demo);
  // Only games for several players are offered; a demo for one player is nothing to join.
  if (demo && !demo.multiplayer) return;
  await lobbyReady;
  // An invitation or a restart may be about to start something on this page.
  await new Promise((t) => setTimeout(t, 800));
  while ($('msg-dialog').open) await new Promise((t) => setTimeout(t, 500)); // one question at a time
  if (memberActivity(peer)?.start !== activity.start) return; // stopped meanwhile
  const who = netplayClient.members.find((m) => m.peer === peer)?.name || 'Somebody';
  if (busy()) {
    // Never in the way of a running program: a line below the picture, Join is in the room panel.
    const same = demo ? currentDemo?.id === demo.id : !currentDemo && runInfo?.program.path.split('/').pop() === activity.title;
    if (emulator && !same) message(`${who} started ${demo?.title ?? activity.title}.${demo ? ' To join: Multiplayer, then Join next to the name.' : ''}`);
    return;
  }
  if (demo) {
    showDialog(`Join ${demo.title}?`, `${who} started ${demo.title} in your room. Start it as well and play together?`, [], false, [
      { label: 'Not now' },
      { label: 'Join', primary: true, run: () => joinDemo(demo.id) },
    ]);
  } else {
    showDialog(`${who} started a program`, `${activity.title} (${activity.system})${activity.net ? ` · ${activity.net}` : ''}. `
      + 'It is from their own files: to play together, open the same program on your computer and start it.');
  }
}

/**
 * Starts the demo another member runs. The network game of the multiplayer demos needs the host of
 * the room to start first: when the host joins somebody, it starts again for the whole room.
 */
async function joinDemo(id) {
  const demo = (await demoList).find((d) => d.id === id);
  if (!demo) return;
  const makeRound = () => {
    if (!demo.netplay || !netplayClient.isHost || netplayClient.members.length < 2) return null;
    const r = newRound(demo);
    announceRestart(r.demo, r.round, r.players);
    return r;
  };
  if (emulator) {
    confirmSwitch(demo, makeRound);
    return;
  }
  if (busy()) return;
  const r = makeRound();
  if (r) startRound(r);
  else launchDemo(demo);
}

/** A new start of a multiplayer demo for everybody who is in the room now. */
function newRound(demo) {
  return { demo: demo.id, round: Math.random().toString(36).slice(2, 10), players: netplayClient.members.length };
}

/**
 * Starts a multiplayer demo again for the whole room. Everybody reloads (or starts from the start
 * page). Reloading means leaving and entering the room, so the host may change on the way: the
 * page that is host once the room is full again starts first (its game runs the IPX server),
 * the others when the host's status shows this round.
 * @param {{demo:string, round:string, players:number}} r
 */
async function startRound(r) {
  const demo = (await demoList).find((d) => d.id === r.demo);
  if (!demo) {
    clearRestart();
    return;
  }
  // Nothing else starts while the round waits for the room (also not the same round twice).
  await exclusively(async () => {
    const until = Date.now() + 45000;
    lobbyNote(`${demo.title} starts again for ${r.players} players: waiting for the others …`);
    const ready = () => netplayClient.connected
      && (netplayClient.isHost ? netplayClient.members.length >= r.players : hostRound() === r.round);
    while (Date.now() < until && !ready()) await new Promise((t) => setTimeout(t, 300));
    if (!ready()) {
      // The others did not come back in time: start only when the player wants to.
      clearRestart();
      lobbyNote(`${demo.title} did not start: the others did not come back in time.`, { label: 'Start now', run: () => {
        lobbyNote('');
        currentRound = r.round;
        launchDemo(demo);
      } });
      return;
    }
    if (!netplayClient.isHost) await new Promise((t) => setTimeout(t, 1500)); // the host's game first
    lobbyNote('');
    currentRound = r.round;
    await loadDemo(demo);
  });
}

// Multiplayer demos count the players when they start (e.g. "IPXSETUP -nodes 2"). When the room
// grows or shrinks while one runs, the host gets a button to start it again for everybody.
function updateRestartHint() {
  const n = netplayClient.connected ? netplayClient.members.length : 0;
  const show = Boolean(emulator && currentDemo?.netplay && netplayClient.isHost && n >= 2 && n !== demoPlayers);
  $('np-restart').hidden = !show;
  if (show) {
    $('np-restart-text').textContent = `${n} players are in the room now, ${currentDemo.title} was started for ${demoPlayers || 1}.`;
    $('np-restart-btn').textContent = `Restart for ${n} players`;
  }
}
netplayClient.addEventListener('members', updateRestartHint);
$('np-restart-btn').addEventListener('click', () => {
  if (restarting || !emulator || !currentDemo) return; // a double click sends one round only
  const r = newRound(currentDemo);
  announceRestart(r.demo, r.round, r.players);
  restartWith({}, { round: r });
});

// After "Options → Restart": start the same program again with the new settings. A demo in a
// multiplayer room waits until the page is back in the room.
takeRestart().then(async (plan) => {
  if (!plan) return;
  if (plan.demoId) {
    await lobbyReady;
    if (plan.round) { startRound(plan.round); return; }
    const demo = (await demoList).find((d) => d.id === plan.demoId);
    if (demo) launchDemo(demo);
    else clearRestart();
    return;
  }
  const bios = (plan.bios ?? []).map((b) => new File([b.data], b.name));
  const autostart = { program: plan.program, system: plan.system, options: plan.options, bios, restart: true };
  let handle = plan.dirHandle;
  if (handle && (await handle.queryPermission?.({ mode: 'readwrite' })) !== 'granted') handle = null;
  exclusively(() => openWorkspace(async () => (handle ? fromDirectoryHandle(handle) : fromStoredFiles(plan.name, plan.files)), autostart));
});

// ---------------------------------------------------------------------------
// Footer

$('btn-clear').addEventListener('click', async () => {
  if (emulator?.running) {
    showDialog('Program still running', 'Please quit the running program first.');
    return;
  }
  showDialog('Reset the virtual environment?',
    'This only affects data that Windows programs stored here in the browser: settings, programs installed '
      + 'there and save games. Files on your computer are not touched. The environment is set up again on the next start.',
    [], false, [
      { label: 'Cancel' },
      { label: 'Reset', primary: true, run: async () => {
        await clearPersistentStorage();
        showDialog('Reset done', 'The virtual environment was reset. It is set up again when you next start a Windows program.');
      } },
    ]);
});

/** Writes an emulator version into the right sidebar. */
function showVersion(id, version) {
  for (const node of document.querySelectorAll(`[data-version="${id}"]`)) node.textContent = version;
}

fetch('jsdos/version.json')
  .then((r) => (r.ok ? r.json() : null))
  .then((v) => {
    if (!v) return;
    $('jsdos-version').textContent = v.jsdos;
    showVersion('jsdos', v.jsdos);
    $('jsdos-sources').replaceChildren(...v.sources.flatMap((src, i) => {
      const a = document.createElement('a');
      a.href = `jsdos/${src}`;
      a.textContent = src.replace(/^source\//, '').replace(/-source\.tar\.gz$/, '');
      return i ? [', ', a] : [a];
    }));
  })
  .catch(() => {});

fetch('emulatorjs/version.json')
  .then((r) => (r.ok ? r.json() : null))
  .then((v) => {
    if (!v) return;
    $('ejs-version').textContent = v.version;
    showVersion('emulatorjs', v.version);
    $('ejs-source').href = `emulatorjs/source/EmulatorJS-${v.version}-source.tar.gz`;
  })
  .catch(() => {});

fetch('boxedwine/version.json')
  .then((r) => (r.ok ? r.json() : null))
  .then((v) => {
    if (!v) return;
    $('bw-version').textContent = v.tag;
    showVersion('boxedwine', v.tag);
    $('bw-source').href = `boxedwine/source/Boxedwine-${v.tag}-source.tar.gz`;
  })
  .catch(() => {});

fetch('v86/version.json')
  .then((r) => (r.ok ? r.json() : null))
  .then((v) => {
    if (!v) return;
    $('v86-version').textContent = v.v86;
    showVersion('v86', v.v86);
    $('v86-sources').replaceChildren(...v.sources.flatMap((src, i) => {
      const a = document.createElement('a');
      a.href = `v86/${src}`;
      a.textContent = src.replace(/^source\//, '').replace(/-source\.tar\.gz$/, '');
      return i ? [', ', a] : [a];
    }));
  })
  .catch(() => {});
