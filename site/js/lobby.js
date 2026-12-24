// Multiplayer: the room panel of the start page (opened with the Multiplayer button at the top
// right). Everybody who enters the same room name and password lands in the same room on the
// relay server; there is no "create" and "join": the first one in makes the room. A wrong
// password is simply another, empty room (the relay knows neither name nor password). While the page is
// in a room, programs start connected to the room: DOS programs with IPX networking (dos.js), PCs (v86) with a network card on the room's LAN (v86.js),
// Windows programs on a virtual LAN (wine-net.js) and console games with their inputs shared
// between the players (ejs-netplay.js).
//
// The members tell each other what they are running ({lobby: 'status'} messages), so the list
// shows who is already on the network in an emulator. Quitting a program reloads the page; the
// room is entered again by itself (sessionStorage, this tab only).

import { cleanRoomName, roomSecrets } from './blindswitch/connect.js';
import { STRONG_NAME_BITS, nameStrength, randomPassword, randomRoomName } from './roomname.js';
import { NetplayClient, jsdosNet } from './netplay.js';
import { wineAddress } from './wine-net.js';

const RELAY_KEY = 'runthemall-netplay-relay';
const NAME_KEY = 'runthemall-netplay-name';
const REJOIN_KEY = 'runthemall-netplay-room'; // sessionStorage: the room of this tab
const SEEN_KEY = 'runthemall-netplay-seen'; // sessionStorage: starts of others this tab was told about
const LAST_ROOM_KEY = 'runthemall-netplay-last-room'; // localStorage: name and password of the last room, for the form
const DIRECT_KEY = 'runthemall-netplay-direct'; // localStorage: "0" when direct connections (WebRTC) are off

/** The public relay (BlindSwitch) of RunThemAll. */
export const PUBLIC_RELAY = 'wss://blindswitch.icyfield-924dbacc.germanywestcentral.azurecontainerapps.io';

/**
 * Public relays that are gone (Sweden, until 19 Dec 2026). Browsers remembered them (before, the
 * form saved the relay even when it was the public one) and old invitation links carry them: they
 * mean the public relay now.
 */
const RETIRED_RELAYS = new Set(['wss://blindswitch.calmbush-df741883.swedencentral.azurecontainerapps.io']);

/** The relay to use for an address: a retired public relay becomes PUBLIC_RELAY. */
export function currentRelay(url) {
  return RETIRED_RELAYS.has(String(url).trim().replace(/\/+$/, '')) ? PUBLIC_RELAY : url;
}

/**
 * localStorage and sessionStorage can be blocked (privacy settings, some embedded views): then
 * nothing is remembered, but the room still works. null as value removes the entry.
 */
function stored(area, key) {
  try { return window[area].getItem(key); } catch { return null; }
}
function store(area, key, value) {
  try {
    if (value === null) window[area].removeItem(key);
    else window[area].setItem(key, value);
  } catch { /* not remembered */ }
}

/** Default relay: the one used last; on a local copy of the site the local relay, else the public one. */
function defaultRelay() {
  const saved = stored('localStorage', RELAY_KEY);
  if (saved) return currentRelay(saved);
  return /^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? 'ws://localhost:8090' : PUBLIC_RELAY;
}

export const client = new NetplayClient();

/**
 * The connection was lost and the page tries to come back (see reconnect in initLobby). Set here,
 * before the listeners of app.js: they must not take it for leaving the room.
 * "gaveup" on the client: it did not work, the page is not in the room any more.
 */
let reconnecting = false;
// "idle": the relay closed the room because nobody used it. Then the page comes back with the player.
client.addEventListener('close', () => { reconnecting = client.closeCode !== 'idle'; });

/** In a room, or on the way back into it after a lost connection. */
export const inRoom = () => client.connected || reconnecting;

/** Waits before the attempts to come back, in seconds; the last one repeats up to RECONNECT_MINUTES. */
const RECONNECT_WAITS = [1, 2, 4, 8, 15, 30];
const RECONNECT_MINUTES = 10;

/** What the members run: peer -> {title, system, net, demo, round, start, running}. */
const activities = new Map();
/** What this page runs, sent to the others. */
let ownActivity = null;
let render = () => {};
/** The relay answered the current attempt to enter (proof of work asked): it is awake. */
let relayAnswered = false;
/** Password of the room (for the invitation link; it travels after the #, never to a server). */
let roomPassword = '';
/** Demo this page runs (id from demos.json), for the invitation link. */
let ownDemo = '';
/** Hooks of app.js, see initLobby. */
let hooks = { startDemo: () => {}, restartDemo: () => {}, memberStarted: () => {}, joinDemo: () => {} };

/**
 * The invitation link: room and relay as parameters, the running demo too when it is a game for
 * several players; the password after the # (browsers never send that part to a server). Opening it
 * enters the room by itself and starts the same demo.
 */
export function inviteLink() {
  const url = new URL(location.pathname, location.origin);
  url.searchParams.set('room', client.room);
  url.searchParams.set('relay', client.relay);
  if (ownDemo && ownActivity?.multiplayer) url.searchParams.set('demo', ownDemo);
  if (roomPassword) url.hash = new URLSearchParams({ pw: roomPassword }).toString();
  return url.href;
}

/**
 * Reads an invitation link (inviteLink above), e.g. pasted into the room panel.
 * @returns {{room:string, relay:string, demo:string, password:string}|null}
 */
export function parseInvite(text) {
  let url;
  try { url = new URL(text.trim()); } catch { return null; }
  const room = url.searchParams.get('room');
  if (!room) return null;
  return {
    room,
    relay: url.searchParams.get('relay') ?? '',
    demo: url.searchParams.get('demo') ?? '',
    password: new URLSearchParams(url.hash.slice(1)).get('pw') ?? '',
  };
}

/** Shares the invitation link (share sheet on phones) or copies it; shows "Link copied" on the button. */
export async function shareInvite(button) {
  const href = inviteLink();
  const text = ownDemo && ownActivity?.multiplayer ? `Play ${ownActivity?.title ?? 'a game'} with me on RunThemAll (room ${client.room})` : `Join my room ${client.room} on RunThemAll`;
  try {
    if (navigator.share && matchMedia('(pointer: coarse)').matches) await navigator.share({ title: 'RunThemAll', text, url: href });
    else {
      await navigator.clipboard.writeText(href);
      const label = button.querySelector('span') ?? button;
      const before = label.textContent;
      label.textContent = 'Link copied';
      setTimeout(() => { label.textContent = before; }, 2000);
    }
  } catch { /* cancelled */ }
}

/**
 * The host starts a multiplayer demo again for everybody in the room (round: random ID of this
 * start, players: how many it is for). Everybody reloads or starts it; see app.js startRound().
 */
export function announceRestart(demo, round, players) {
  if (client.connected && client.isHost) client.sendMessage(0, { lobby: 'restart', demo, round, players });
}

/**
 * A line in the room panel (e.g. "Waiting for the others …"); '' hides it. Opens the panel.
 * @param {string} text
 * @param {{label:string, run:()=>void}} [action] a button after the text
 */
export function lobbyNote(text, action) {
  const note = document.getElementById('np-wait');
  note.textContent = text;
  if (action) {
    const button = Object.assign(document.createElement('button'), { type: 'button', className: 'wx-btn wx-small wx-primary', textContent: action.label });
    button.addEventListener('click', () => action.run());
    note.append(' ', button);
  }
  note.hidden = !text;
  if (text && document.getElementById('multiplayer').hidden) document.getElementById('btn-multiplayer').click();
}

/** The round of the demo the host runs now ('' when none), from its status messages. */
export function hostRound() {
  return (client.isHost ? ownActivity : activities.get(client.host))?.round ?? '';
}

/**
 * What a DOS start needs to join the network, or null when not in a room.
 * @returns {{net:object, isHost:boolean, hostPeer:number}|null}
 */
export function netplayForDos() {
  if (!client.connected) return null;
  return { net: jsdosNet(client), isHost: client.isHost, hostPeer: client.homeOf(client.host) };
}

/**
 * What a PC (v86) needs for its network card, or null when not in a room.
 * @returns {{client:NetplayClient, room:string}|null}
 */
export function netplayForPc() {
  if (!client.connected) return null;
  return { client, room: client.room };
}

/** Windows programs (Boxedwine) get a virtual LAN on the level of sockets (wine-net.js). */
export function netplayForWindows() {
  return client.connected ? { client } : null;
}

/** Console games (EmulatorJS) share their inputs over the room's control connection. */
export function netplayForConsole() {
  return client.connected ? { client } : null;
}

/** Short text for the toolbar while a program runs, e.g. "Room 4711 · host · 2 players". */
export function netplayStatus() {
  if (reconnecting) return 'Connection lost, connecting again …';
  if (!client.connected) return '';
  const n = client.members.length;
  return `Room ${client.room} · ${client.isHost ? 'host' : 'guest'} · ${n} player${n === 1 ? '' : 's'}`;
}

/**
 * Tells the room what this page runs now (null: nothing).
 * @param {{title:string, system:string, kind:'dos'|'pc'|'windows'|'console', demo?:string, multiplayer?:boolean,
 *   round?:string}|null} what  multiplayer: a demo for several players, the others are offered to join
 */
export function setActivity(what) {
  ownActivity = what && { title: what.title, system: what.system, net: networkText(what.kind), round: what.round ?? '',
    demo: what.demo ?? '', multiplayer: Boolean(what.multiplayer), start: Math.random().toString(36).slice(2, 10), running: false };
  ownDemo = what?.demo ?? '';
  sendActivity(0);
  render();
}

/**
 * The program of setActivity runs now (the emulator is loaded): the others are asked whether they
 * join. Not earlier, as their game connects to this one.
 */
export function activityRunning() {
  if (!ownActivity || ownActivity.running) return;
  ownActivity.running = true;
  sendActivity(0);
}

/** What a member runs, or undefined. */
export const memberActivity = (peer) => activities.get(peer);

/**
 * Tells app.js once per start that a member started a program. Not when somebody else runs the
 * same demo already: then this page was told about that one, and the member just joined it.
 */
function noticeStart(from, activity) {
  if (!activity.running || !activity.start) return;
  let seen = [];
  try { seen = JSON.parse(stored('sessionStorage', SEEN_KEY) ?? '[]'); } catch { /* nothing stored */ }
  if (seen.includes(activity.start) || noticed.has(activity.start)) return;
  noticed.add(activity.start);
  store('sessionStorage', SEEN_KEY, JSON.stringify([...seen, activity.start].slice(-50)));
  const joined = activity.demo && [...activities].some(([peer, a]) => peer !== from && a.running && a.demo === activity.demo);
  if (!joined) hooks.memberStarted(from, activity);
}
const noticed = new Set(); // also without sessionStorage

function networkText(kind) {
  switch (kind) {
    case 'dos': return 'IPX network';
    case 'pc': return 'network card (DHCP)';
    case 'windows': return `IP ${wineAddress(client.num)}`;
    case 'console': return 'shared controllers';
    default: return '';
  }
}

function sendActivity(to) {
  if (client.connected) client.sendMessage(to, { lobby: 'status', activity: ownActivity });
}

/**
 * @param {(id:string)=>HTMLElement} $
 * @param {{startDemo:(id:string)=>void, restartDemo:(r:{demo:string, round:string, players:number})=>void,
 *   memberStarted:(peer:number, activity:object)=>void, joinDemo:(id:string)=>void}} appHooks start the
 *   demo of an invitation; the host restarted a demo; a member started a program; Join in the list
 * @returns {Promise<void>} settles once the page has entered its room again (after a reload or
 *   from an invitation link) or knows it will not: a restart waits for it before it starts.
 */
export function initLobby($, appHooks) {
  hooks = appHooks;
  const panel = $('multiplayer');
  const button = $('btn-multiplayer');
  const relay = $('np-relay');
  const name = $('np-name');
  relay.value = defaultRelay();
  name.value = stored('localStorage', NAME_KEY) ?? '';
  // Direct connections (WebRTC, BlindSwitchClient): on unless the player turned them off. Counts from the next enter.
  $('np-direct').checked = stored('localStorage', DIRECT_KEY) !== '0';
  $('np-direct').addEventListener('change', () => store('localStorage', DIRECT_KEY, $('np-direct').checked ? null : '0'));
  $('np-server').open = !relay.value;

  const open = (show) => {
    panel.hidden = !show;
    button.setAttribute('aria-expanded', String(show));
    button.classList.toggle('active', show);
    document.querySelector('.layout')?.classList.toggle('mp-open', show);
    if (!show) return;
    panel.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    if (!client.connected) (name.value ? $('np-code') : name).focus({ preventScroll: true });
  };
  button.addEventListener('click', () => open(panel.hidden));
  // Room name and password that nobody can guess (roomname.js), and a hint for easy ones.
  const checkName = () => {
    const room = $('np-code').value.trim(), password = $('np-password').value;
    $('np-weak').hidden = !room || !password || nameStrength(room) + nameStrength(password) >= STRONG_NAME_BITS;
  };
  const newRoom = () => {
    $('np-code').value = randomRoomName();
    $('np-password').value = randomPassword();
    checkName();
  };
  $('np-code').addEventListener('input', checkName);
  $('np-password').addEventListener('input', checkName);
  $('np-random').addEventListener('click', newRoom);
  // "How is this protected?": the encryption explained for everybody.
  for (const b of document.querySelectorAll('[data-mp-help]')) {
    b.addEventListener('click', () => {
      $('mp-help').showModal();
      $('mp-help').scrollTop = 0; // the focus is on OK at the end: on phones the text would start in the middle
    });
  }
  $('mp-help-close').addEventListener('click', () => $('mp-help').close());
  $('mp-close').addEventListener('click', () => open(false));

  // An invitation link: ?room=NAME&relay=URL[&demo=ID]#pw=PASSWORD. Opening it is the click that
  // enters the room (below); the parameters leave the address bar at once, so a reload or
  // quitting the game does not start anything again.
  const invite = parseInvite(location.href);
  /**
   * Fills the form from an invitation, enters the room and starts the demo of the link. The relay
   * of the link is used for this room only (and for entering it again in this tab); the relay
   * remembered for the form stays, so a link cannot change it unnoticed.
   */
  const useInvite = (inv) => {
    if (entering) return Promise.resolve();
    $('np-code').value = inv.room;
    $('np-password').value = inv.password;
    checkName();
    open(true);
    const relayUrl = inv.relay.trim() || relay.value.trim();
    relayNote(relayUrl !== defaultRelay() ? relayUrl : '');
    if (!inv.password) {
      error('This link has no password: enter the password of the room.');
      $('np-password').focus();
      return Promise.resolve();
    }
    return enter({ relayUrl, room: inv.room, password: inv.password, who: name.value.trim() }).then((ok) => {
      if (ok && inv.demo) hooks.startDemo(inv.demo);
    });
  };
  /** Tells that an invitation uses another relay server than the own one ('' hides it). */
  const relayNote = (url) => {
    const note = $('np-relay-note');
    const insecure = url && !/^wss:\/\//i.test(url) && location.protocol === 'https:';
    note.textContent = !url ? ''
      : `This invitation uses another relay server: ${url}. It is used for this room only, your own setting stays.`
        + (insecure ? ' Its address does not start with wss:// (no TLS): this https page cannot reach it, ask for a link with a wss:// relay.' : '');
    note.hidden = !url;
  };
  // An invitation link pasted into its field works like opening it.
  $('np-link').addEventListener('input', () => {
    const inv = parseInvite($('np-link').value);
    if (!inv || entering) return;
    $('np-link').value = '';
    useInvite(inv);
  });
  if (invite) history.replaceState(null, '', location.pathname);

  const error = (text) => {
    $('np-error').textContent = text;
    $('np-error').hidden = !text;
  };

  render = () => {
    const inRoom = client.connected;
    $('np-setup').hidden = inRoom;
    $('np-room').hidden = !inRoom;
    $('mp-button-room').hidden = !inRoom;
    button.classList.toggle('in-room', inRoom);
    if (!inRoom) {
      button.removeAttribute('aria-label');
      return;
    }
    const members = client.members;
    // On phones only the number of players is shown, next to the icon.
    const roomName = Object.assign(document.createElement('span'), { className: 'mp-button-name', textContent: `${client.room} · ` });
    $('mp-button-room').replaceChildren(roomName, String(members.length));
    button.setAttribute('aria-label', `Multiplayer, in room ${client.room}, players: ${members.length}`);
    $('np-room-code').textContent = client.room;
    $('np-lock').title = 'End-to-end encrypted with keys of this session, protected by room name and password: '
      + 'the relay server cannot read anything.';
    $('np-alone').hidden = members.length !== 1;
    // No code although others are here: the round of the code did not finish (secure.js of BlindSwitchClient).
    $('np-safety').hidden = members.length < 2;
    $('np-safety-code').textContent = client.safetyCode || 'not confirmed yet';
    $('np-count').textContent = `${members.length} in the room`
      + ` · ${members.filter((m) => activityOf(m.peer)).length} on the network`;
    $('np-members').replaceChildren(...members.map((m) => memberItem(m, activityOf(m.peer))));
    $('np-role').textContent = (client.isHost
      ? 'You are the host: start the game first, the others follow. '
      : 'Start the same game as the host, after the host. ')
      + 'Doom, Heretic, Duke Nukem 3D and Quake start their network game by themselves. '
      + 'Other DOS games: choose IPX network play in the game. '
      + (client.isHost ? 'Console games: your game is copied to the others, you are player 1.' : 'Console games: you play as player 2, 3 or 4.')
      + ' Several players on one computer: one tab or browser window each.';
  };
  const activityOf = (peer) => (peer === client.peer ? ownActivity : activities.get(peer));
  // A link moves from the relay to a direct one within a second or so, without any event: look once a second.
  let pathsSeen = '';
  setInterval(() => {
    if (!client.connected) { pathsSeen = ''; return; }
    const now = client.members.map((m) => `${m.peer}:${pathOf(m.peer)[0]}`).join();
    if (now !== pathsSeen) { pathsSeen = now; render(); }
  }, 1000);

  client.addEventListener('members', () => {
    // Somebody new does not know yet what everybody runs.
    const known = new Set(client.members.map((m) => m.peer));
    for (const peer of activities.keys()) if (!known.has(peer)) activities.delete(peer);
    if (ownActivity) sendActivity(0);
    render();
    if (!$('run-netplay').hidden) $('run-netplay').textContent = netplayStatus();
  });
  client.addEventListener('message', (e) => {
    const { from, data } = e.detail;
    if (data?.lobby === 'restart' && from === client.host && typeof data.demo === 'string') {
      hooks.restartDemo({ demo: data.demo, round: String(data.round ?? '').slice(0, 16), players: Number(data.players) || 2 });
      return;
    }
    if (data?.lobby !== 'status') return;
    if (data.activity && typeof data.activity === 'object') {
      activities.set(from, {
        title: String(data.activity.title ?? '').slice(0, 80),
        system: String(data.activity.system ?? '').slice(0, 40),
        net: String(data.activity.net ?? '').slice(0, 40),
        round: String(data.activity.round ?? '').slice(0, 16),
        demo: String(data.activity.demo ?? '').slice(0, 80),
        multiplayer: data.activity.multiplayer === true,
        start: String(data.activity.start ?? '').slice(0, 16),
        running: data.activity.running === true,
      });
      noticeStart(from, activities.get(from));
    } else activities.delete(from);
    render();
  });
  // A new room costs a proof of work (SPECIFICATION.md of BlindSwitch); 18 bits are about a second.
  // More bits: the relay is busy or this address opened many rooms. Each bit doubles the time.
  client.addEventListener('status', (e) => { if (e.detail === 'enter') relayAnswered = true; });
  client.addEventListener('proof', (e) => {
    relayAnswered = true;
    const bits = e.detail;
    $('np-enter').textContent = bits <= 18 ? 'Entering …' : 'Entering … (busy relay, a few seconds)';
  });
  const showStatus = () => { if (!$('run-netplay').hidden) $('run-netplay').textContent = netplayStatus(); };
  client.addEventListener('close', (e) => {
    activities.clear();
    render();
    if (reconnecting) {
      reconnect(e.detail);
      return;
    }
    // Idle: the relay closes rooms nobody uses. In again when the player is back (a key or click).
    error(`${e.detail} The page enters it again when you are back.`);
    if (!$('run-netplay').hidden) $('run-netplay').textContent = 'Room closed (idle)';
    const back = () => {
      for (const type of ['pointerdown', 'keydown']) window.removeEventListener(type, back, true);
      if (client.connected || entering || !lastRoom) return;
      reconnecting = true;
      reconnect(e.detail);
    };
    for (const type of ['pointerdown', 'keydown']) window.addEventListener(type, back, true);
  });

  /** The room of the last successful enter(), null after leaving it. */
  let lastRoom = null;
  /** Ends the waiting of reconnect(); the player enters a room by hand or gives up. */
  let stopWaiting = () => {};
  const stopReconnect = () => {
    reconnecting = false;
    stopWaiting();
  };

  /** The connection was lost: enters the same room again, with growing waits. */
  async function reconnect(why) {
    const until = Date.now() + RECONNECT_MINUTES * 60000;
    $('np-stop').hidden = false;
    showStatus();
    for (let i = 0; reconnecting && lastRoom && Date.now() < until; i++) {
      error(`${why} Connecting again …`);
      // A little random: after a restart of the relay not everybody comes at the same moment.
      const ms = (RECONNECT_WAITS[Math.min(i, RECONNECT_WAITS.length - 1)] + Math.random()) * 1000;
      await new Promise((r) => {
        stopWaiting = r;
        setTimeout(r, ms);
        window.addEventListener('online', r, { once: true });
      });
      if (!reconnecting) break;
      if (await enter({ ...lastRoom, again: true })) {
        $('np-stop').hidden = true;
        return; // enter() has ended the reconnecting
      }
    }
    $('np-stop').hidden = true;
    if (client.connected) return;
    reconnecting = false;
    store('sessionStorage', REJOIN_KEY, null);
    render();
    showStatus();
    $('run-netplay').textContent ||= 'Not connected';
    error(why);
    open(true);
    client.dispatchEvent(new Event('gaveup'));
  }
  $('np-stop').addEventListener('click', () => {
    lastRoom = null;
    stopReconnect();
  });

  /** One attempt to enter at a time: a second one would close the socket of the first. */
  let entering = false;
  /** While entering, the form cannot be changed or sent again. */
  const lockForm = (locked) => {
    for (const input of $('np-setup').querySelectorAll('input, button, select')) input.disabled = locked;
  };

  async function enter({ relayUrl, room, password, who, again = false }) {
    relayUrl = currentRelay(relayUrl); // the form, an invitation or a room entered again after a reload
    if (entering) return false;
    if (!password) {
      error('Enter the password of the room, or press New for a new room.');
      return false;
    }
    if (!relayUrl) {
      $('np-server').open = true;
      error('Enter the address of a relay server first (under Server).');
      return false;
    }
    if (!again) error('');
    entering = true;
    lockForm(true);
    let waking = 0;
    try {
      // End-to-end encryption (BlindSwitchClient, secure.js): the relay gets a room ID made from name and
      // password instead of them, and "Player" instead of the player's name. The keys are derived once here (kept
      // for this page, so open() and every reconnect find them ready).
      $('np-enter').textContent = 'Encrypting …';
      const roomName = cleanRoomName(room).slice(0, 32);
      await roomSecrets(roomName, password);
      $('np-enter').textContent = 'Entering …'; // a new room costs a second or more (proof of work)
      // No answer after a few seconds: the relay is probably waking up (a cold start takes up to 90 s).
      relayAnswered = false;
      waking = setTimeout(() => {
        if (!relayAnswered && !client.connected) $('np-enter').textContent = 'Waking up the relay, up to 2 minutes …';
      }, 4000);
      // A sleeping relay (cold start of a cloud container) can refuse the connection for a while
      // instead of keeping it waiting: try again every few seconds for up to 2.5 minutes. Not on the
      // way back into a room: reconnect() has its own tries.
      client.direct = $('np-direct').checked;
      for (const until = Date.now() + 150000; ;) {
        try {
          await client.open(relayUrl, { room: roomName, password, name: who || 'Player', again });
          break;
        } catch (err) {
          if (again || !err.message.startsWith('Cannot reach the relay') || Date.now() > until) throw err;
          $('np-enter').textContent = 'Waking up the relay, up to 2 minutes …';
          await new Promise((r) => { setTimeout(r, 4000); });
        }
      }
      if (again && !reconnecting) { // stopped meanwhile
        client.close();
        return false;
      }
      reconnecting = false;
      lastRoom = { relayUrl, room, password, who };
      roomPassword = password;
      store('sessionStorage', REJOIN_KEY, JSON.stringify({ relayUrl, room, password, who }));
      // The form shows this room again next time (this browser only; the password stays on this computer).
      store('localStorage', LAST_ROOM_KEY, JSON.stringify({ room, password }));
      error('');
      render();
      return true;
    } catch (err) {
      error(err.message);
      return false;
    } finally {
      clearTimeout(waking);
      entering = false;
      lockForm(false);
      $('np-enter').textContent = 'Enter room';
    }
  }

  $('np-setup').addEventListener('submit', (e) => {
    e.preventDefault();
    const room = $('np-code').value.trim();
    if (!room || !$('np-password').value) {
      error('Enter a room name and a password, or press New for a new room.');
      return;
    }
    if (entering) return;
    stopReconnect();
    const relayUrl = relay.value.trim();
    // Only another relay is remembered: the public one may move, and then the page knows the new one.
    store('localStorage', RELAY_KEY, currentRelay(relayUrl) === PUBLIC_RELAY ? null : relayUrl);
    store('localStorage', NAME_KEY, name.value.trim());
    relayNote('');
    enter({ relayUrl, room, password: $('np-password').value, who: name.value.trim() });
  });
  $('np-leave').addEventListener('click', () => {
    lastRoom = null;
    store('sessionStorage', REJOIN_KEY, null);
    relayNote('');
    lobbyNote('');
    activities.clear();
    client.close();
    render();
  });
  $('np-share').addEventListener('click', () => shareInvite($('np-share')));

  render();
  // Invitation: enter the room and start the demo of the link. Otherwise, back on the page after
  // quitting a program or a restart (the page reloads): enter the room of this tab again.
  if (invite) return useInvite(invite);
  let again = null;
  try { again = JSON.parse(stored('sessionStorage', REJOIN_KEY) ?? 'null'); } catch { /* nothing stored */ }
  if (!again?.password) {
    // The last room of this browser in the form, ready to enter again; the first time a new one.
    let last = null;
    try { last = JSON.parse(stored('localStorage', LAST_ROOM_KEY) ?? 'null'); } catch { /* nothing stored */ }
    if (last?.room && last.password) {
      $('np-code').value = last.room;
      $('np-password').value = last.password;
      checkName();
    } else newRoom();
    return Promise.resolve();
  }
  $('np-code').value = again.room;
  $('np-password').value = again.password;
  return enter(again).then(() => {});
}

/** How the data of a member travels: [short label, explanation]. */
function pathOf(peer) {
  if (client.isLan(peer)) return ['LAN', 'Direct connection inside the local network (WebRTC, end-to-end encrypted)'];
  if (client.isDirect(peer)) return ['direct', 'Direct connection over the internet (WebRTC, end-to-end encrypted)'];
  return ['via server', client.direct
    ? 'Through the relay server, end-to-end encrypted: a direct connection is not possible (yet) between these networks'
    : 'Through the relay server, end-to-end encrypted: direct connections are off (Server)'];
}

/** One line of the member list: name, host/you, and what the member runs on the network. */
function memberItem(m, activity) {
  const li = document.createElement('li');
  li.className = activity ? 'mp-member online' : 'mp-member';
  const avatar = document.createElement('span');
  avatar.className = 'mp-avatar';
  avatar.textContent = [...(m.name || '?')][0].toUpperCase();
  avatar.style.setProperty('--hue', String((m.num * 67) % 360));
  const text = document.createElement('div');
  text.className = 'mp-member-text';
  const line = document.createElement('div');
  line.className = 'mp-member-name';
  const nameEl = document.createElement('span');
  nameEl.textContent = m.name;
  line.append(nameEl);
  const [path, pathTitle] = m.peer === client.peer ? [] : pathOf(m.peer);
  for (const [show, label, cls, title] of [[m.host, 'host', 'mp-tag-host'], [m.peer === client.peer, 'you', 'mp-tag-you'],
    [path, path, path === 'via server' ? 'mp-tag-path' : 'mp-tag-path mp-tag-direct', pathTitle]]) {
    if (!show) continue;
    const tag = document.createElement('span');
    tag.className = `mp-tag ${cls}`;
    tag.textContent = label;
    if (title) tag.title = title;
    line.append(tag);
  }
  const state = document.createElement('div');
  state.className = 'mp-member-state';
  if (activity) {
    state.title = `${activity.title} (${activity.system}) · ${activity.net}`;
    const dot = document.createElement('span');
    dot.className = 'mp-dot';
    state.append(dot, `${activity.title} · ${activity.net}`);
  } else state.textContent = 'in the room, no game started';
  text.append(line, state);
  li.append(avatar, text);
  // Join only for games for several players (demos.json: multiplayer).
  if (activity?.demo && activity.multiplayer && activity.running && m.peer !== client.peer && activity.demo !== ownDemo) {
    const join = Object.assign(document.createElement('button'), { type: 'button', className: 'wx-btn wx-small', textContent: 'Join' });
    join.title = `Start ${activity.title} as well`;
    join.addEventListener('click', () => hooks.joinDemo(activity.demo));
    li.append(join);
  }
  return li;
}
