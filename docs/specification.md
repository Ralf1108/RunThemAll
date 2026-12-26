# Specification

[← Back to the README](../README.md)

How RunThemAll works inside. As of December 2026.

## 1. Goal

- A static website that starts old software and games right in the browser.
- The user does as little as possible: no installation, no settings, no account.
- RunThemAll is an **aggregator**. All emulation comes from other open source projects, included
  unchanged except for small patches to Boxedwine. RunThemAll only adds:
  - one interface to open, pick and start,
  - automatic detection of the right emulator,
  - the glue to the emulators (files in, changed files out),
  - a build script that downloads the emulators from their official releases.

## 2. Principles

| Principle | How |
|---|---|
| Everything runs locally | User files are never uploaded. They are read in the browser and copied into the emulator's memory. |
| No backend | Plain static site, runs on GitHub Pages. |
| No third-party binaries in the repository | Emulators are downloaded at build time (`scripts/fetch-runtimes.mjs`). |
| Upstream unchanged | Emulator files are not modified, only missing parts are added (e.g. the Wine 16-bit overlay). The exception is Boxedwine: an own build with small patches (pause, clock, screen size; 5.1 and [development.md](development.md)). |
| Respect licences | For every component, its licence text and the source code (or a link to it) of the used version are published too. |
| No data to third parties | Emulators load their files from this site and send no user data anywhere. The only outside requests: an anonymous page-view count (GoatCounter, no cookies) and the EmulatorJS version check (5.3). |
| No copyrighted BIOS files | Free replacement BIOS files are used where they exist. |
| No dependencies | No framework, no build step for the site. Node.js is only needed for the scripts. |

## 3. User flow

The start page has three columns: the start panel and the demo carousel (3.2) on the left, then side by
side the supported platforms and the emulators (3.3). The interface is in English.

1. **Open**: the start panel is one row of four tiles (two by two on phones): *Run a demo* (jumps to the demo
   list, which flashes once; only there while the list is), *Open file / ZIP*, *Open folder* and *Boot your own
   OS*; a file can also be dropped on the panel. One line below the tiles explains the tile under the mouse or
   with the keyboard focus (`data-tip`), otherwise it invites to drop a file; each tile also has a tooltip.
   - A single ZIP is unpacked in the browser.
   - A common root folder is removed (`Game/GAME.EXE` → `GAME.EXE`).
   - Chrome/Edge open folders with write access (File System Access API), other browsers read only.
2. **Pick**: list of all startable files with their type. The most likely one is on top
   (short paths first, `.exe` and games recognised by their content before `.com` before `.bat`;
   files only guessed from an ambiguous extension (`.bin`, `.iso`, `.cue`, `.chd`, `.zip`, `.7z`)
   after that; setup and uninstall programs last).
   For games a panel shows the system (changeable) and the BIOS status; a BIOS file can be added there.
3. **Options** (saved in `localStorage`):
   - Windows: Wine version, single/multithreaded, resolution, colour depth, keep the virtual environment
   - DOS: CPU speed (cycles)
   - Complete PC: RAM
   - All: sound
4. **Start**: the right emulator is loaded. Then:
   - *Save*: a dialog *Save – changed files* first lists the new and changed files, then *Download as ZIP* or, for folders with
     write access, *Apply to folder* (writes them back; nothing is ever deleted).
   - *Sound on/off*: mutes every emulator the same way: `js/audio.js` routes everything sent to the
     speakers through one master gain per audio context. The emulators always start with sound;
     the option "Sound" only decides whether the button starts as on or off.
   - *Play/Pause*: EmulatorJS `pause()`/`play()`, js-dos `ci.pause()`/`ci.resume()`, v86 `stop()`/`run()`,
     Boxedwine `Module.pauseMainLoop()`/`resumeMainLoop()` (checked: the program does not run on while paused).
   - All toolbar buttons have an icon. *Sound* and *Play/Pause* show the current state: green with
     *Sound on* / *Running*, red with *Sound off* / *Paused* after a click.
   - *Fullscreen*: the emulator area goes fullscreen. Where the browser cannot do that for a part of the page
     (iPhone), the area fills the window instead, with a × to leave.
   - Toolbar order: *Save*, *Fullscreen*, *Sound*, *Play/Pause*, *Options*, *Keys*, *Pad* (DOS and Windows), *Console*, *Report*, *Quit* (red).
     While a program is open the header shows no intro text, and on phones the buttons are two rows of icons with a
     small label, so that the picture is visible without scrolling. Held sideways, title and buttons are one row and
     the picture fills the rest of the screen.
   - *Keys*: a virtual keyboard row (Enter, Space, Backspace, Esc, Tab, sticky Shift/Alt/Ctrl, arrows,
     F1–F12, Ins/Del/Home/End/PgUp/PgDn, Ctrl+Alt+Del; *ABC* adds letters, digits and signs, because phones do not
     open their own keyboard for an emulator; on phones the row is pushed sideways) for keys the browser keeps (Esc releases the mouse and
     cannot be changed by a page) – also the way to send Esc in Firefox. `js/keys.js` holds the key table;
     js-dos gets `ci.sendKeyEvent` (GLFW codes), v86 scancodes, Boxedwine and EmulatorJS a keyboard event
     on the picture with `keyCode` set. Tested with all four (DOS prompt F3, KolibriOS Ctrl+Alt+Del,
     SkiFree arrows, EmulatorJS Start/arrow input).
   - Activity light next to the emulator's name (`js/activity.js`), like the disk lamp of an old PC. The page
     counts the pictures the emulator draws (canvas and WebGL drawing calls) and looks twice a second:
     green = pictures come (it flickers with them); grey = none for 20 s; hollow = paused; red = the program
     crashed, or the page itself was blocked for more than 4 s (shown for 30 s). The tooltip says it in
     words, a click writes it below the picture (phones have no tooltips). It is a hint only: js-dos draws
     only when the picture changes, so a still menu turns it grey too; Boxedwine, EmulatorJS and v86 draw all
     the time, there grey means that the emulator itself stopped, and a program that hangs inside a running
     emulator (e.g. at a loading screen) stays green. A page that is blocked for good cannot show anything.
   - *Pad* (DOS and Windows programs): a touch gamepad over the picture (`js/gamepad.js`), inside the emulator
     area so it also shows in fullscreen. D-pad with 8 directions (the finger may slide), A/B/X/Y, Select,
     Start; keys stay pressed while touched, several fingers at once. In DOS programs shown by itself when the device has a
     coarse pointer (touch screen), otherwise switched on with *Pad*. Defaults: arrows, A = Ctrl, B = Alt,
     X = Space, Y = Shift, Select = Esc, Start = Enter. The ⚙ button opens a dialog to choose the key of every
     button (keys of `js/keys.js`, also letters and digits); saved in localStorage `runthemall-gamepad` per
     demo id or file path; a demo can bring its own defaults (`pad` in demos.json). A real gamepad presses
     the same buttons while a DOS or Windows program runs: `navigator.getGamepads()` is read before every picture
     ("standard" layout: buttons 0 to 3 = A, B, X, Y, 8 = Select, 9 = Start, 12 to 15 and the left stick =
     D-pad). The program only gets keys, so DOS and Windows need no joystick driver. EmulatorJS reads gamepads itself;
     v86 gets none. All keys are released when the pad is hidden, the mapping changes or the window
     loses the focus.
   - *Fullscreen* in Chrome/Edge also locks the Esc key (Keyboard Lock API): Esc goes to the program,
     holding Esc leaves fullscreen.
   - *Console*: shows the messages of the emulator below the picture; it turns red when a crash was recognised.
   - *Options*: the settings of the running emulator (Wine version, threads, resolution, colour depth,
     virtual environment / CPU speed, start parameters / memory; EmulatorJS has none) and *Restart*.
     The emulators cannot be stopped and started again cleanly in one page, so the page reloads:
     a demo is started again with the new settings (only settings the user changed are saved as
     its demo options; a multiplayer demo started for the room does not show its start parameters,
     they come from the room); for own files
     `js/restart.js` keeps the files, start options, BIOS files and the folder handle in IndexedDB for
     this one reload. They are deleted as soon as the program runs again. They are not deleted earlier
     because coi-serviceworker may reload the page once more by itself (page not cross-origin isolated,
     or a new service worker after an update). A restart older than 10 minutes or tried on 3 page loads
     is deleted unused, and so is a restart whose start fails or that the user quits while it loads.
     A folder is used directly again if the browser still
     allows writing to it, otherwise the kept copy is used (then without writing back).
   - *Report*: prepares a GitHub issue (form `bug_report.yml`, fields filled through the address) with the
     program, platform, emulator and version, start options, SHA-256 of the started file and the last console
     lines (as many as fit into the address). The dialog shows all fields of the form editable (title, what,
     platform, what happened, steps, browser); GitHub then opens in a new tab where the user sends it.
     A screenshot of the emulator (taken at the crash, otherwise when *Report* is clicked) is shown and can be
     downloaded as PNG; for own files the program can also be downloaded as a compressed ZIP
     (CompressionStream). Both are attached by dragging them into the issue (GitHub allows 25 MB).
     Nothing is sent by the page itself.
   - Screenshots: js-dos `ci.screenshot()`, v86 `screen_make_screenshot()`, EmulatorJS its own canvas screenshot,
     Boxedwine the canvas. EmulatorJS's WebGL contexts are created with `preserveDrawingBuffer` (otherwise the
     canvas reads back black).
   - Crash detection (`js/report.js`): console lines with clear signs (Wine "Unhandled page fault/exception",
     Emscripten "Aborted(", WebAssembly RuntimeError, DOSBox "E_Exit", "Kernel panic" …), uncaught
     WebAssembly errors and a failed start open the console and turn *Console* and *Report* red (*Report crash*).
     DOM exceptions of the browser (e.g. pointer lock refused) do not count.
   - There is no status line: while loading, the loading screen shows the steps and progress; afterwards
     the *Play/Pause* button shows the state. Hints (no sound yet, mouse in v86, crash) appear below the picture.
   - Hidden tab: outside a multiplayer room the program is paused and goes on when the tab is shown
     (`updateTabPause` in `js/app.js`; a pause by the user stays). In a room it keeps running, as the
     others wait for its answers; entering or losing the room while hidden changes it at once.
   - Keeping it running is the work of `js/background.js`. Browsers stop `requestAnimationFrame`
     and slow down timers in hidden tabs, so the page's
     `requestAnimationFrame`, `setTimeout` and `setInterval` are replaced: visible they are the browser's
     own, hidden a worker does the waiting (its timers are not slowed down; ~60 frames/s). From the start
     of a program on `document.hidden` is always false and `visibilitychange` does not reach the
     emulators; js-dos also gets `runInBackground`. Phones may still freeze the whole browser.
     Every audio context gets a constant signal of -120 dB (`js/audio.js`): after 30 s of silence Chrome and
     Edge replace the sound output by a timer that is too slow in a hidden tab on Windows (EmulatorJS fell
     to 39 frames/s).
   - *Play/Pause* of multithreaded Boxedwine: its threads are workers, `pauseMainLoop` does nothing there.
     `mt/boxedwine.js` is patched (`BOXEDWINE_PAUSE_PATCHES`): while a shared flag is set, every thread waits
     at its next look at the clock (each system call reads it). The page holds back its own calls into
     Boxedwine meanwhile (`threadPause` in `js/emulator.js`), as a waiting thread may own a lock: network
     notifications and released buttons come afterwards, other input is dropped. A thread that only
     computes, without any system call, runs on until its next one.
   - Boxedwine's clock (both builds of the own build): the counters (`GetTickCount`, `CLOCK_MONOTONIC`) stand
     still while the program is paused, so a game sees no jump (`pausableClock` in `js/emulator.js`,
     `BOXEDWINE_CLOCK_PATCHES`, and `PATCHES` in `scripts/build-boxedwine.mjs`, as Boxedwine took its
     counters from the date). Date and time inside Windows stay right. A program connected to a room is different: its time goes on
     during *Pause*, as it does for the other players.
   - Keys that games use (arrows, space, page up/down, home/end) do not scroll the page while a program runs.
   - *Multiplayer* (beta): a prominent button at the top right opens the room panel in place of the
     two side panels (on phones above the main column). Name, room name (up to 32 characters,
     case does not matter) and password, both required, *Enter room*: whoever enters the same
     room name and password lands in the same room; there is no "create" and "join", the first
     one makes the room, and a wrong password is another, empty room. The panel starts with a
     random name and password filled in (*New* makes another pair, `js/roomname.js`). A field
     *Got an invitation link?* takes a pasted link and enters its room. The relay address is
     under *Server* (remembered only when it is not the public relay; by default the public relay `wss://blindswitch.icyfield-924dbacc.germanywestcentral.azurecontainerapps.io`,
     `ws://localhost:8090` on localhost; open when empty). An invitation link's relay is used for
     that room only (and for re-entering in this tab), it does not replace the remembered relay; if
     it differs, the panel says so, and warns when it is not `wss://` on an https page. While
     entering, the form is locked.
     Everything in the room is end-to-end encrypted, the relay server cannot read it (section 5.6),
     with a link *How is this protected?*.
     In the room: room name, lock with "Encrypted" (tooltip explains) and a *?* button, the
     safety code (12 digits, the same for everybody when nobody sits in between; "not confirmed
     yet" until its round is finished), a hint while nobody else is there (check name and
     password, or send the link),
     *Share link*, *Leave room*, and the members with host/you and what they run:
     every page sends `{lobby: 'status', activity: {title, system, net, round, demo, start, running}}` to the room when it starts
     a program and when members change, so the list shows who is on the network in an emulator
     (e.g. "SkiFree · IP 192.168.78.2"). The button turns green and shows room and number of members.
     **Join question**: once the program of a member runs (`running`, sent when the emulator is loaded, so that
     the others do not start before it), everybody else is told once per start (`start`, a random ID,
     remembered in sessionStorage). For a demo for several players (`multiplayer` in demos.json: Doom,
     Heretic, Duke Nukem 3D, Quake, Descent, Warcraft II, OpenTTD, PADD WS, Thwaite, Double Action Blaster Guys, RHDE; marked *Multiplayer* in the demo list; in a room the demo list shows only these, with a link *Show all demos*) the page asks *Join …?* and
     starts the same demo; a demo for one player is not offered (no question, no *Join*, the invitation
     link has no demo); for own files it only tells the file name. A page that runs another program gets a line below the picture
     instead of a dialog. *Join* next to a member in the list does the same later. The network game of
     demos with `netplay` needs the host of the room to start first: when the host joins a guest, the demo
     starts again for the whole room (a round as with *Restart for N players*, below; it also starts
     members who run nothing, without asking them).
     Quitting a program reloads the page; the tab enters the room again by itself (sessionStorage).
   - Connection to the relay lost (network, relay restarted): the page enters the room again by itself
     (option `retry` of BlindSwitchClient: after 1, 2, 4, 8, 15, then every 30 s, for 10 minutes; *Stop connecting*
     ends it). The program keeps running meanwhile, also in a hidden tab. The relay gives a new peer ID and
     perhaps another number; every player keeps its first ID ("home" ID) and number and tells the others in
     an encrypted `was` message (`NetplayClient` in `js/netplay.js`). DOS games (IPX) go on; Windows
     programs keep their IP address, open TCP connections are reset (data was lost); a
     PC keeps its address; console games get the state of the host again. When the relay
     closed the room because nobody used it (`idle`), the page comes back with the next key or click.
     A new tab or a later visit shows name and password of the last room in the form, ready to
     enter (localStorage of this browser).
     **Invitation link** (*Share link* in the room; Web Share API on touch devices, else clipboard): `?room=NAME&relay=URL[&demo=ID]#pw=PASSWORD`
     (`js/lobby.js` `inviteLink`). The demo is the one running, if it is a demo for several players; the password sits in the fragment,
     which browsers never send to a server. Opening the link is the click that enters the room: the
     page removes the parameters from the address bar (no repeat after a reload), enters the room
     with the stored name and starts the demo. **Restart for N players**: multiplayer demos count the
     players at their start; when the room has more (or fewer) players than that, the host sees a bar
     above the picture with this button. It sends `{lobby: 'restart', demo, round, players}` and
     reloads; every other member running the same demo reloads too (or starts it from the start
     page when nothing runs). A member running another program is not stopped: the room panel
     shows a note with *Join* (asks first, *Save first …* possible). As reloading means
     leaving and entering the room, the host may change on the way: the page that is host once
     `players` members are back starts first (its game runs the IPX server), the others when the host's
     status shows the same `round` (`app.js` `startRound`, at most 45 s of waiting, shown in the room;
     if the others do not come back in time, the panel offers *Start now* instead of starting by
     itself). Only one program is prepared or runs at a time; further starts are refused with a note.
     Demos with `netplay` in demos.json (Doom, Heretic, Duke Nukem 3D, Quake) start their network setup in a room
     with 2+ players (e.g. `IPXSETUP.EXE -nodes <players> -deathmatch`; Quake: the host starts a server,
     the others get `guestArgs` and connect to it). While in a
     room, DOS programs start with IPX over the relay: the host with `startIpxServer`, guests with
     `connectIpxAddress` = host peer ID, js-dos' network replaced by `sharedNet` (`js/netplay.js`).
     Operating systems (v86) get an NE2000 network card whose cable is the room: BlindSwitchClient's `ethernet.js`
     (`v86Ethernet` in `js/v86.js`) sends the frames over the room's connection (sealed, directly where possible) and is the switch (MAC address -> player,
     broadcasts to everybody); it also answers DHCP itself: 192.168.77.<9 + number in the room>, no internet.
     Console games (EmulatorJS) share the inputs in lockstep (`js/ejs-netplay.js`): the host's save
     state is copied to everybody whose game runs, each local input takes effect 4 frames later on
     every player, a frame only runs when the inputs of all players for it have arrived (Emscripten
     `preMainLoop`), and every 300 frames a checksum of the state is compared (different: the host
     sends its state again). State parts are only accepted from the host; a guest that gets no part
     for 8 s asks for the state again, and the host stops waiting for a receiver that left or does
     not answer for 10 s; inputs are kept for at most 600 frames ahead. On home computers (C64, Amiga, ZX
     Spectrum, …) the host takes its first state only 30 s after the start: a state taken while the
     machine still loads the program (the C64 types LOAD and RUN itself, in warp speed) stops the loading
     (seen with .prg and .d64 files of the C64; a cartridge is not affected). The host is player 1, the others 2–4 in join order. Save states,
     cheats and restart are hidden in the EmulatorJS menu while in a room.
     Windows programs (Boxedwine, experimental) get a virtual LAN on the level of sockets
     (`js/wine-net.js`, hooked into the patched `boxedwine.js`): address 192.168.78.n, TCP and UDP
     to the other players, no internet. Windows programs can get start parameters like DOS programs.
     The toolbar shows "Room … · host/guest · n players". Relay: [BlindSwitch](https://github.com/Ralf1108/Blindswitch) (Go), with rate limits per
     player and address and temporary bans of addresses that overdo it (limits hit, broken handshakes,
     flooding; its `guard.go`); a banned page shows the relay's message with the end of the ban.
   - Touch on the emulator area (`.screen`, `touch-action: none`) goes to the emulator as mouse or touch input;
     it does not scroll or zoom the page.
   - *Quit*: reloads the page.
   - A badge shows which emulator runs (e.g. "Boxedwine master 0fa70a84 · Wine 6 · Multithreaded").
   - A message box tells what was saved, or that nothing changed.
   - EmulatorJS and v86 have no save/write back; EmulatorJS handles saves in its own menu.

### 3.1 Loading the emulators

- The page only loads the interface. An emulator is downloaded when it is started, and only that one.
- A loading screen shows the steps and a progress bar in megabytes. `prefetch()` (in `runner.js`)
  downloads the files first; the emulator then gets them from the HTTP cache (tested: ~300 bytes on the
  second request).
- The loading screen disappears when the emulator reports that it runs
  (Boxedwine `Running...`, js-dos `ci-ready`, EmulatorJS `EJS_onGameStart`, v86 `emulator-started`).

### 3.2 Demos

- `demos/demos.json` lists free programs (source, author, licence, start file, system, options).
- The build script downloads them into `site/demos/`.
- The start page shows them in a carousel: one tile per platform with logo, name and number of demos.
  Clicking a tile opens the list of its demos below the carousel; clicking it again (or `Esc`) closes it.
  It scrolls with the arrow buttons, an always visible scroll bar, by dragging with the mouse,
  or natively with touch and trackpad; it snaps to whole tiles.
  The demos of a platform are listed by name. Each demo in the list has a small picture on the left: the box cover of an old commercial game, the
  logo or icon of a program or system, or the title screen (`demos/pictures/`, sources and licences in
  [demos/pictures/README.md](../demos/pictures/README.md)). The pictures are local files, because the
  site is cross-origin isolated and cannot show pictures from other servers.
  Clicking a demo shows its info with *Start* and *Options* (per-demo options, saved in `localStorage`)
  and scrolls the page so that the whole info with the Start button is visible.
- *Start* opens the file like a user file, preselects program and system and starts at once.
- Sources and licences: [demos/README.md](../demos/README.md).

### 3.3 Supported platforms and emulators

- A sidebar right of the main column lists every supported platform, grouped
  (PC, home computers, consoles, handhelds, arcade), each with the normal logo of the platform on a white
  box (`site/img/platforms/`, only free logos; sources in THIRD_PARTY_NOTICES.md).
- It is built from `SUPPORTED_GROUPS` in `js/platforms.js` and the system table in `js/systems.js`,
  so it matches what the detection supports. Systems that need an original BIOS are marked "BIOS".
- Hovering a platform shows a tooltip with its emulator (e.g. "Runs with EmulatorJS (core snes9x)") and
  highlights that emulator in the sidebar next to it.
- The sidebar on the far right (*Powered by*) lists the emulators (v86, Boxedwine, js-dos, EmulatorJS) with version (from the
  `version.json` files), what they run, licence and link.
- Below 960 px both sidebars move side by side below the demos; below 600 px they stack and are
  folded (`details.fold`, `foldPanels` in `app.js`): a tap on the heading opens them. While a program runs both are hidden.

### 3.4 Picture and sound

- The emulator area has a fixed height (75 % of the window, max. 720 px).
- `js/fit.js` scales the picture to the largest size that fits and keeps the aspect ratio of the
  emulated screen: low PC resolutions (320×200, 640×400, text mode) are shown as 4:3 like on a real
  monitor, js-dos uses `renderAspect: '4/3'`, EmulatorJS cores keep their system's ratio.
- `js/audio.js` resumes audio that the browser held back until the first click; a hint asks
  for a click if sound is still blocked.
- Boxedwine opens the sound only after a mouse button event. `enableSound` in `js/emulator.js` sends
  the release of a button nobody pressed after the first picture, so keyboard players hear sound, too.

## 4. Detection

### 4.1 DOS and Windows programs (`site/js/exe.js`, file header only)

| Header | Type | Emulator |
|---|---|---|
| extension `.com`, or no `MZ` header | DOS | js-dos |
| `MZ`, relocation table before `0x40` | DOS | js-dos |
| `MZ` + `PE\0\0` at `e_lfanew` | Windows 32 bit | Boxedwine |
| `MZ` + `NE` at `e_lfanew` | Windows 16 bit | Boxedwine (always Wine 6) |
| `MZ` + `LE`/`LX` or unknown | DOS (DOS extender like DOS/4GW) | js-dos |
| extension `.bat` | Windows if Windows programs are in the folder, otherwise DOS | |

### 4.2 Consoles and home computers (`site/js/systems.js`)

Only files with a known or ambiguous extension are checked, reading the first 64 KB.
Known BIOS files are not listed as games. Order:

1. Clear magic bytes, e.g. `NES\x1A`, `C64 CARTRIDGE`, `GCR-1541`, `DMS!`/`CAPS`/`RDSK` (Amiga),
   `LYNX`, `ATARI7800`, CPC/Spectrum disk and tape headers, `CISO` (PSP), N64 byte orders,
   Nintendo logo (Game Boy, GBA, DS), `SEGA` headers.
2. CD images: IDs in the first sectors (`SEGADISCSYSTEM`, `SEGA SEGASATURN`, `PSP GAME`, `PLAYSTATION`, 3DO).
3. `TMR SEGA` (the region code tells Master System from Game Gear).
4. Content and size of disks (ADF with `DOS` boot block, D64 sizes).
5. Extension.
6. Ambiguous extensions without a match give several candidates (e.g. `.cue` → PlayStation, Mega-CD,
   Saturn, PC Engine, 3DO, PC-FX); the user picks one.

CD tracks next to a `.cue` are not listed; the `.cue` is started with all its tracks as one ZIP.

### 4.3 Operating system images

- `.iso` with an El Torito boot record (`CD001` at `0x8801`) → complete PC (v86), as CD-ROM.
- `.img`/`.ima`/`.vfd`/`.flp`/`.vhd`/`.raw` with a boot sector (`0x55AA`) → complete PC,
  as floppy (standard floppy sizes) or hard disk.
- *Boot your own OS* always starts the chosen image as a complete PC.

## 5. Emulators

### 5.1 Windows: Boxedwine

- Emulator: own build of a fixed commit of Boxedwine's master branch (`scripts/build-boxedwine.mjs`,
  Emscripten 5.0.7, Boxedwine's makefile), because netplay needs its browser networking.
  File systems: Wine 6 from GitHub release `26R1.0` of danoon2/Boxedwine (`Boxedwine26R1Web.zip`),
  Wine 11 the web file system v50 from boxedwine.org (`TinyCore15Wine11.0-web.zip`, SHA-256 checked),
  which belongs to the built commit.
- Boxedwine's own page is not used; `js/emulator.js` sets up `Module` (arguments, file system,
  the functions that show frames on a second canvas `boxedwine-webgl-canvas-0`, networking).
- Single- and multithreaded builds. "Automatic" uses multithreaded when the page is *cross-origin isolated*.
- File systems: Wine 6.0 (37 MB) and Wine 11.0 (v50, 97 MB, no 16-bit support).
- **OpenGL / 3D:** Boxedwine passes OpenGL on to WebGL 2 and reports itself as OpenGL 3.0
  ("BoxedWine WebGL"); shaders go to WebGL unchanged. Direct3D works through Wine's WineD3D, which
  Boxedwine sets up to write WebGL shaders (`WINE_D3D_CONFIG=webgl=1,webgl_glsl_es=1` and the DLLs in
  `drive_c/webgl`); only the Wine 11 file system has them and the guest `libGL.so.1`. With Wine 6
  there is no OpenGL at all: Wine logs "Failed to load libGL: libGL.so.1 ... OpenGL support is
  disabled" (Boxedwine removes `/lib/libGL.so.1` from file systems older than version 10; ours is
  version 3). OpenTTD's hardware acceleration needs OpenGL 3.2 on Windows ("Need at least OpenGL
  version 3.2 on Windows", seen with `-d driver=5` under Wine 11) and desktop GLSL shaders, so it
  cannot work in the browser; the demo starts with `-v win32` (software drawing, as before) so that
  the message "no compatible GPU found" does not come.
- **Win16 overlay**: the web Wine 6 file system lacks 34 16-bit modules (WinG, toolhelp, lzexpand, ole2, …).
  The build script takes them unchanged from the full Boxedwine file system `TinyCore15Wine6.0.zip`
  and stores them as `wine6/win16-extras.zip` (~385 KB), mounted with `-zip`. A few more missing modules
  that demos need are added the same way (`winhttp`, `jsproxy` for OpenTTD; list `EXTRA_MODULES`).
- User files: drive D: (`/d_drive`). The virtual environment (Wine prefix, drive C:) is optionally kept in IndexedDB.

### 5.2 DOS: js-dos

- Source: npm package `js-dos@8.5.4` (with emulators 8.5.3 and DOSBox).
- Started with `Dos(element, { dosboxConf, initFs, pathPrefix, kiosk: true, autoStart: true })`.
  `pathPrefix` points to this site, so nothing is loaded from the js-dos CDN; `fsChanges: { local: false }`
  disables storage in the browser.
- User files become drive C:. Names that do not fit DOS 8.3 get short names (`Long folder` → `LONGFO~1`)
  and are translated back when saving. Changed files are read with `ci.fsTree()` and `ci.fsReadFile()`.
- Demos can pass command line arguments (`args`, e.g. the sound card) and a fixed speed (`cycles`).

### 5.3 Consoles and home computers: EmulatorJS

- Source: npm package `@emulatorjs/emulatorjs` in its **newest stable version** (`latest`, currently 4.2.3)
  and one package `@emulatorjs/core-<name>` per core in the same version (35 cores, ~200 MB).
- The npm package has no minified files, so the build script joins the sources in `loader.js` order
  into `emulator.min.js` (content unchanged).
- Started by setting the global `EJS_*` variables and loading `data/loader.js`
  (`EJS_gameUrl` = the game's `File`, `EJS_biosUrl` = blob URL of a ZIP with all BIOS files).
- BIOS files with a matching name in the ZIP/folder are used automatically. If a *required* BIOS is
  missing, the game does not start and a hint is shown.
- VICE systems use `vice_autoloadwarp: enabled`; without it, loading a C64 disk takes minutes.
- `emulatorjs/cores.html` lists all cores with version, source repository and licence (generated at build time).
- EmulatorJS checks `cdn.emulatorjs.org/stable/data/version.json` at start (no user data).

### 5.4 Complete PCs: v86

- Source: npm package `v86@0.5.494` and the SeaBIOS/VGA BIOS images from the same v86 commit.
- The disk image is attached as CD-ROM, floppy or hard disk (see 4.3). RAM is set in the options
  (default 128 MB, demos can set their own, e.g. ReactOS 512 MB).
- Large demo images (field `chunk` in `demos.json`, e.g. ReactOS) are split into zstd-compressed parts
  that v86 loads on demand. This keeps every file under the 100 MB limit of GitHub Pages.
- Images are only kept in memory; nothing is written back.

### 5.5 Shared logic (`site/js/runner.js`)

- Remembers size and CRC32 of every user file at start.
- `changedFiles()` compares the current state in the emulator with it.
- `downloadChanges()` creates a ZIP (`zip.js`), `writeBack()` writes into the original folder.
- ZIP files (`zip.js`): the page unpacks them itself and gives the files to the emulator. It reads
  "stored", "deflate" (the browser's `DecompressionStream`) and the old "shrink" and "implode" of
  PKZIP 1.x (`zip-old.js`, own code; the CRC-32 of every such file is checked). "Implode" of PKZIP 1.01
  and 1.02 differs in the shortest copy: the reader tries the usual form first, the checksum decides.
- `supportsFileSync` tells whether saving/writing back is possible.

### 5.6 Multiplayer: relay and encryption

Browsers cannot connect to each other directly, so all players of a room talk through a relay
server ([BlindSwitch](https://github.com/Ralf1108/Blindswitch), Go, a pure switch without game logic, in its own repository with
README, SPECIFICATION.md and release workflows; until 30 Nov 2026 in this repository). The relay must
not be able to read anything: everything is end-to-end encrypted in the browser with the Web
Crypto API (`secure.js` of [BlindSwitchClient](https://github.com/Ralf1108/BlindSwitchClient) 1.9.0, used by `site/js/netplay.js`), comparable to TLS
with a pre-shared key and ECDHE, with room name and password in place of a certificate. Details:
[multiplayer-encryption.md](multiplayer-encryption.md).

- **What the relay gets.** Never the room name, the password or the player names: one room ID
  (PBKDF2-SHA256 with 600,000 rounds of the room name in upper case, first 32 characters, again with the
  password, then HKDF; derived once per page, name and password) and "Player" for every player. The real names travel encrypted. The relay knows no
  passwords and has one operation, `enter`: whoever asks for a room ID gets in, the first one
  makes the room. A wrong password is another ID, i.e. another room.
- **Guessing.** Name and password can be tested offline against the room ID (and the handshake);
  nothing computed from them can prevent that. So guesses are slow (2 × 600,000 rounds), must hit
  both at once, and *New* makes a name and a password nobody can guess (`site/js/roomname.js`:
  four and three of 256 words and a number each, ~38 + 30 bits). A pair that is easy to guess
  (rough estimate below 36 bits) gets a hint under the fields.
- **Room key.** HKDF of the PBKDF2 bits of password and name. It only seals the handshake: hello
  messages `{pub, know}`, key messages and the rounds of the safety code.
- **Session keys.** Every connection makes an ECDH key pair (P-256) and a random sending key. Each
  pair of players derives a pair key (ECDH, HKDF with a salt from the room secret and both sessions)
  and hands its sending key and name over with it. All packets, messages and Ethernet frames are sealed with
  the sender's sending key (AES-256-GCM; the nonce is the sender's 8-byte sequence number, which
  travels in front; sender, receiver and kind as additional data; 25 bytes more per packet):
  forward secrecy. When a member leaves or joins, everybody makes a new sending key, so who left cannot
  read on and who joins cannot open what was sent before. The sending key goes only to a member the relay lists in the room whose hello knows the
  own session (never to a session that only sent a hello); a session that left never counts again
  on the same connection. A lost hello or key message is asked for again (`hello?`, `key?`, at
  most every 3 s per member), since the relay drops data over its limits.
- **Safety code.** 12 digits, made in a round of commit and reveal for every set of members
  (each player sends the hash of a random number, then the number once it has all hashes; the
  code is the hash of all numbers and keys): the same for everybody exactly when nobody replaced
  keys, and nobody in between can try keys until the codes match. Everybody who holds the own
  sending key is part of the round. Shown in the room ("not confirmed yet" until the round ends). A member
  shows up in the room panel once the keys are exchanged both ways.
- **Direct links (WebRTC).** [BlindSwitchClient](https://github.com/Ralf1108/BlindSwitchClient)
  (`site/js/blindswitch/`: `connect.js`, `relay.js`, `direct.js`, `secure.js`, `ethernet.js`, copied unchanged, version in
  `connect.js`) is the whole connection: `connect({ url, room, password, name, direct, pack: false })` in
  `netplay.js`. Its relay part speaks the relay's protocol (tag byte, receiver, proof of work, the relay's
  reasons for closing), `secure.js` the encryption above. Every pair of players opens a WebRTC data channel
  (same network, or across the internet with a STUN server of Google or Cloudflare); the offer, answer
  and candidates go as plain `{"$rtc": …}` messages through the relay. Once the channel stands, the
  data between those two switches over without loss or overtaking; if it breaks, it goes via the relay
  again. Everything is sealed before it goes on either way, so the encryption and the replay
  protection are the same on both ways. While all go direct the relay would close the room after 15 minutes:
  after 4 minutes without anything over the relay a sign of life goes there. The room panel
  shows the way per member (*LAN*, *direct*, *via server*; checked once a second); *Direct
  connections between players* under *Server* turns them off (localStorage, from the next enter).
  What `netplay.js` adds: the events of the page, players who come back after a lost connection (home ID and
  number, `was` message), and one byte in front of binary data (0: packets of emulators, 1: Ethernet frames).
  Until Dec 2026 RunThemAll had its own relay code and encryption (`netcrypt.js`, protocol "RunThemAll netplay
  v3") and the PCs used the relay's Ethernet port `/v1/eth`.
- **Connecting.** The page waits up to 2 minutes for the relay's first answer: the public relay
  runs in a cloud container that sleeps when nobody uses it and needs up to 90 s to wake up
  (cold start). After 4 s without an answer the button says "Waking up the relay, up to 2
  minutes …". A relay that refuses the connection while it starts (seen on Azure) is tried again
  every 4 s for up to 2.5 minutes (`enter()` in `lobby.js`); only then the error shows. A wrong relay address therefore also takes that long to fail.
  A new room costs a proof of work after that (`proof` message, about a second).
- **Replay protection.** Data counts only from a session that proved to be live (its hello lists
  the receiver's own fresh session) and only with a higher sequence number than before.
- **PCs (v86).** The frames go through BlindSwitchClient's `ethernet.js` (`v86Ethernet` in `v86.js`) over the room's connection, sealed whole, directly where
  the players are linked directly. The browser is the switch: it learns which MAC address belongs to which
  player from the frames that arrive, sends a frame for a known address to that player only, broadcasts and
  unknown addresses to everybody. DHCP and ARP for 192.168.77.1 are answered in the browser
  (192.168.77.<9 + number in the room>).
- **For everybody.** The *?* in the room and *How is this protected?* at the password open a
  dialog in plain words: the relay as a post office that passes on locked boxes, the browser locks
  everything before sending, new keys every time, what a password changes, how to compare the
  safety code, what the relay still sees (who, when, how much; not what).
- **Limits.** A weak name and password can be guessed offline; with them a relay can sit in
  between actively (shown by the safety code). All members can read everything. The relay can
  drop or delay data. The page itself has to be trusted (whoever delivers it could change it).
- **Relay rules** (defaults; all settings in the relay's `config.json`): 8 players per room (RunThemAll also asks for 8 itself: `MAX_MEMBERS` in `js/netplay.js`, option `maxMembers` of BlindSwitchClient, so it stays 8 on a relay that allows more), 1000 rooms, a room closes
  after 12 h, or after 15 minutes in which nothing was sent; per player 600 messages/s and 64 KB/s counted as delivered (size × recipients), with
  8 MB in reserve for save states, messages up to 16 KB (more is dropped); per address 200 MB per
  hour (more: banned at once); for the whole relay 1 GB per day (more: nobody new until midnight
  UTC, running games go on); measured need: Doom/Heretic 3.3 KB/s per player (2 players), NES and
  SNES 1.2–1.9 KB/s, Duke Nukem 3D 0.8 KB/s; `js/wine-net.js` paces itself to 48 KB/s (4 MB
  reserve) so TCP streams are not cut, with at most 4 MB waiting to be sent (TCP `send()` then
  returns EAGAIN, UDP datagrams are dropped) and 4 MB of unread data per TCP connection (1 MB
  before it is accepted; more resets it); per
  address (IPv4, IPv6 /64) 10 new rooms, 30 entries and 60 connections per minute, 20 open
  connections, 20 open rooms; at most 2000 connections for the whole relay; a connection must be
  in a room within 1 minute; at most 1 MB waiting for a slow receiver, 256 MB for all together; a
  new room costs a proof of work (18 bits, about a second in the browser: `solveProof` in
  `js/blindswitch/relay.js`, asked for by the relay's `proof` message when the room does not exist yet; up
  to 3 bits more when the relay makes many rooms per minute or the address made several);
  strikes for limits hit, broken handshakes, missing proof of work, unknown Ethernet tokens and
  flooding; 20 strikes in 10 minutes ban the address for 10 minutes (three
  times as long per further ban within a day: 30 min, 90 min … at most 24 h), open connections are closed, the page shows the end
  of the ban (`guard.go` and [docs/protection.md](https://github.com/Ralf1108/Blindswitch/blob/main/docs/protection.md) of BlindSwitch); four banned IPv6 /64 networks of one
  /48 ban the /48. Every ban is written to a ban list
  (`bans.jsonl`, read again at a restart, entries removed after 24 hours); more than 10 bans
  within an hour switch the relay off (auto-off, soft by default: running games go on, nobody new
  gets in; kept over restarts until the operator switches it on again). Before the relay closes a
  connection itself (idle room, old room, restart) it says why (`bye`), the page shows it.
- **Tests.** `npm run test:wine`: the sockets of `js/wine-net.js` between two made-up players. `npm run test:netplay` against a running relay: `tests/netplay/netplay.test.mjs`
  (names, order, safety codes, a member that leaves, wrong password, the relay sees no plain text, the PCs'
  network with DHCP and the switch). The attacks on the encryption (a relay that swaps keys, replays, reading on
  after leaving) are tested in BlindSwitchClient (`test/secure.test.js`). The relay itself: `go test ./...` in BlindSwitch.
  Direct links: `tests/browser/direct.test.mjs` (two tabs switch to a data channel, messages and
  packets arrive once and in order, the same safety code; with the setting off everything stays on the
  relay). Node has no WebRTC, so `test:netplay` covers the relay way.

## 6. Build and delivery

- `scripts/fetch-runtimes.mjs` downloads everything into `site/` (not in git): `boxedwine/`, `jsdos/`,
  `emulatorjs/`, `v86/`, `demos/`, `coi-serviceworker.js`. Downloads are cached in `vendor/`, each file
  named after its URL (short hash of the URL first). ZIP and tar are unpacked in Node without external
  tools; tar entries with pax or GNU long names, and entries that would land outside the target
  folder, stop the script.
- Every download with a fixed version is checked against its SHA-256 (constants in the scripts,
  `sha256` in `demos/demos.json`); EmulatorJS (npm `latest`) only against the npm integrity value.
- Every emulator gets its licence text and source archives (`*/LICENSE-*.txt`, `*/source/`), linked in
  the footer. For the Wine file systems, the EmulatorJS cores and the demos,
  [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md) links the exact upstream source.
- `.github/workflows/pages.yml` first runs the short tests (`test:lobby`, `test:wine`, `test:zip`, and `test:netplay` against
  a fixed BlindSwitch release with `tests/relay.config.json`); a failed one stops the publishing. It runs the script (`--require-build`: stop if the own Boxedwine build is
  missing) on every push to `main` and publishes `site/`. Before that it calls
  `.github/workflows/boxedwine.yml`, which builds Boxedwine when the release for `BUILD_NAME` is
  missing (a published release is never replaced). Only the deploy job may write to Pages; the
  actions are pinned to commit SHAs.
- Boxedwine, js-dos and v86 are pinned; `scripts/update-runtimes.mjs` checks for new versions (for
  Boxedwine only the release; `BOXEDWINE_COMMIT` and `WINE11_FS` are updated by hand)
  (see [development.md](development.md#update-the-emulators)). The version labels on the page read the
  `version.json` files written by the fetch script.
- Size of the published site: ~440 MB (EmulatorJS ~206 MB, demos ~120 MB, Boxedwine ~107 MB, js-dos ~6 MB,
  v86 ~5 MB, source archives). GitHub Pages allows 1 GB.
- The README screenshots are in `docs/images/` (WebP, taken from the running site at 1440 px width).
- Multithreading needs cross-origin isolation; on GitHub Pages `coi-serviceworker` provides it
  (see [development.md](development.md#why-a-service-worker)). `scripts/serve.mjs` is a local server
  with the headers (`--no-coi` without).

## 7. Tested

| Case | Result |
|---|---|
| SkiFree (Win32) from ZIP, Wine 6 and 11, single- and multithreaded | runs |
| Program from a folder with subfolders | runs |
| Server without COOP/COEP (like GitHub Pages) | service worker enables multithreading |
| Colonization for Windows (Win16, WinG) | runs with Wine 6 + Win16 overlay |
| Own DOS COM and EXE in a long folder name | run, `SAVE.TXT` is saved with its original path |
| ZIP with DOS and Windows programs mixed | types detected correctly |
| Great Giana Sisters (`.d64`, C64) | runs, intro after ~45–90 s |
| Dogs of War (`.adf`, Amiga) | title screen with the free AROS Kickstart |
| All demos | start from the demo carousel |
| Loading screen on a slow connection (5 MB/s) | steps and "x of 38.5 MB" visible |
| Picture scaling, normal and fullscreen | fills the area with the right aspect ratio for all four emulators |
| Horizontal Shooter and Pink Wall (`.sfc`, SNES) | run with Snes9x; Pink Wall with music, Horizontal Shooter has no sound by design |
| *Sound on/off* (audio level measured at the speakers) | js-dos and EmulatorJS go silent and come back |
| *Play/Pause* (picture and audio compared) | all four emulators stop and continue; Boxedwine does not run on while paused |
| Arrow keys, space, page down while a program runs | page does not scroll, the emulator still gets the keys |
| Carousel: drag with the mouse, scroll bar, arrow buttons | scrolls and snaps; a drag never opens a platform |
| Platform tile → demo list → demo info → *Start* (1440 and 400 px wide) | list and info open below, clicking the tile again closes both |
| Invitation link with Doom running: guest opens it | guest enters the room with the password from the link and starts Doom for 2 players; host gets *Restart for 2 players*; after it both play deathmatch (the host changed on the way) |
| Multiplayer room, three browsers (local relay) | same room for any case of the name, names and "SkiFree · IP 192.168.78.2" in the list, rejoin after reload; a wrong password is an empty room with a hint |
| Doom and Heretic (shareware), two browser windows in one room | deathmatch over IPX |
| Hidden tab, no room (Edge, headless): Doom, SkiFree, Nova the Squirrel, KolibriOS | no new picture while hidden, goes on when shown; also when hidden while loading; a pause by the user stays |
| Hidden tab, in a room: the same four | keep running at full speed, also while a lost connection is restored |
| Connection lost and back (a proxy cuts it): guest, host, both | Doom waits and goes on; NES lockstep starts again; two KolibriOS PCs exchange frames before and after; same numbers as before |
| UDP program in Boxedwine (both tabs send and receive): 8 s pause, lost connection | page reacts, both receive each other again afterwards |
| Nova the Squirrel, 48 s hidden, sound on and off | 60 frames/s all the time |
| Multithreaded Boxedwine, *Play/Pause*: SkiFree (also two tabs in a room), OpenTTD | no new picture while paused, page reacts to mouse, keys and *Save*; goes on, also after 20 quick pauses |
| Boxedwine with sound (a tiny EXE that loops a tone, Wine 6, both builds) | sound without a click into the picture; silent while paused or hidden, comes back, also after 15 quick pauses |
| Boxedwine's clock (a tiny EXE that writes `GetTickCount` and the system time, both builds) | alone: a pause or hidden tab does not count; in a room the time goes on; the date and time stay right |
| Two tabs of one browser window, host or guest starts Doom, the other one presses *Join* (local relay) | both play deathmatch; the host joining a guest starts a round |
| Join question: own file, demo for one player (Nova), *Not now* and *Join* in the list (Doom), other program running, invitation link | name only; nothing offered; plays with the other one; a line instead of a dialog; no question |
| End-to-end tests (`npm run test:e2e`, headless Edge, local relay): Doom, Heretic, Duke Nukem 3D, Nova, OpenTTD | both connect over the relay, each player fires once (ammo display changes), NES pictures the same on both, OpenTTD client joins |
| End-to-end tests of the other demos for one player (one tab each; `npm run test:e2e` runs one game per platform, `--all` every demo) | each gets into the game or to the desktop and answers an input (its picture changes) |
| End-to-end tests of the NES games for two (Thwaite, Double Action Blaster Guys, RHDE) and the Game Boy games (Libbet, Geometrix, Big2Small) | the input of player 2 (the guest) shows on both screens; the Game Boy games answer an input |
| OpenTTD (Wine 6, multithreaded), two tabs in a room (local relay, Boxedwine build 3) | *Start server* in one, *Search LAN* in the other finds it; the client loads the map (256 x 256) and stays in the game (45 s seen) |
| Duke Nukem 3D (shareware), two browsers | COMMIT connects; the "master" picks *New Game*, both in E1L1 |
| Quake (shareware), two browsers (end-to-end test, 6 Dec 2026) | the host is a server in E1M1, the guest finds it over IPX and comes in; both fire |
| Windows 3.x games (7 Dec 2026, Wine 6, one end-to-end test each): Lode Runner: The Legend Returns, Hugo's Horrific Adventure, Kye, Bang! Bang!, Dare to Dream, Hyperoid, Return of Arcade; 32 bit: 3D Ultra Pinball | each starts and answers an input; Lode Runner shows its menu after about 50 s |
| ZIP files packed with "shrink" and "implode" (`npm run test:zip`: the original ZIPs of Kye, Bang! Bang!, Dare to Dream, Hyperoid) | 17 and 59 files unpack with the right size and checksum; the four games start from them |
| Gamepad made up in the browser (`tests/browser/gamepad.test.mjs`): Keen Dreams (DOS), Kye (Windows) | D-pad, left stick and Start press the keys of the mapping; a held button is marked on the touch gamepad |
| Descent and Warcraft II (shareware), two tabs (end-to-end tests, 7 Dec 2026) | set up in the menus of the game: one starts a network game over IPX, the other one finds and joins it; both are in the game and packets flow |
| Warcraft: Orcs & Humans (demo), two tabs, *Network Game* (7 Dec 2026) | both connect, but about every second start ends in "demo failure 32/37" on both sides: not marked as multiplayer |
| Tiny Core in two browsers, encrypted room | DHCP 192.168.77.10 / .11, ping ~1.9 ms |
| NES game, two browsers, encrypted room | lockstep runs, frames advance on both |
| Encryption with a malicious relay (now in BlindSwitchClient's tests) | all ok; a malicious relay that knows the password reads along but the safety codes differ, without the password it reads nothing |
| The same: invisible member, member that "left" played back, lost key message | no key for a member that is not listed; the relay cannot replay a member that left; a lost key is asked for again (all four fail with the code before 1 Dec 2026) |
| Doom, two browsers entering room name and password by hand, *Restart for 2 players* (local relay) | both stay in the room, both run `IPXSETUP.EXE -nodes 2 -deathmatch`, same safety code |
| Reload and new tab after entering a room | reload: back in the room; new tab: name and password of the last room in the form |
| Relay cold start simulated (TCP proxy that waits 20, 75 and 95 s) | hint on the button after 4 s; in the room after the delay (95 s: after 101 s) |
| Relay `go test ./...` | rooms, proof of work, limits, bans (flooding, connection limits, IPv6 networks), day budget, idle rooms, proxy IP |

Not tested yet: a long multiplayer session, more than two players in a game, multiplayer on phones, drag & drop of files, writing back into a folder, DOS/4GW programs, most consoles and
home computers, BIOS files, CD images with `.cue`, muting Boxedwine and v86 with the sound button (their demos make no sound).

## 8. Open points

State on 24 Dec 2026, for whoever continues (also a new session):

- **C64 keyboard:** only the joystick reaches VICE (EmulatorJS: arrows, X = fire); keys of the C64
  keyboard like F1 or Space do not (seen 4 Dec 2026 with Snake64 and The Uni Games, which need them).
  Not looked into yet; until then only C64 programs that work with the joystick alone are demos.

- **Relay.** BlindSwitch is its own repository (https://github.com/Ralf1108/Blindswitch, local
  checkout `../Blindswitch`); RunThemAll contains none of its code and does not change
  it. For local multiplayer tests start it there with `go run ./cmd/blindswitch -config config.dev.json`
  (`ws://localhost:8090`, any page, no bans for localhost; BlindSwitch up to 1.1.0 still allows it only 10 new rooms per
  minute, `tests/relay.config.json` lifts that). The public relay (the page's
  default, `PUBLIC_RELAY` in `site/js/lobby.js`) runs on Azure Container Apps in Germany West Central (Frankfurt; until 19 Dec 2026 in Sweden):
  `wss://blindswitch.icyfield-924dbacc.germanywestcentral.azurecontainerapps.io`, `/healthz` shows its
  state. A saved or linked address of the old relay in Sweden means the public relay
  (`currentRelay` in `site/js/lobby.js`, test: `node tests/lobby-relay.test.mjs`). Its configuration is the operator's business; for the page it needs `origins` with
  `ralf1108.github.io`, exactly one replica (rooms live in the memory of one instance; several
  replicas or scaling to zero split or drop rooms) and, behind Azure's proxy, `trustProxy` so
  that players do not all count as one address.
- **Protocol between page and relay:** `/v1`, one operation `enter` with a room ID (32 hex digits
  from room name and password), `proof` before a new room, `bye` before the relay closes a
  connection; spoken by BlindSwitchClient. The PCs' frames go over the room (the relay has no Ethernet port any more). A change on one side needs the other (see BlindSwitch's SPECIFICATION.md).
- **BlindSwitchClient** is its own repository (https://github.com/Ralf1108/BlindSwitchClient, checkout
  `../BlindSwitchClient`), copied unchanged into `site/js/blindswitch/`. A change goes there first.
- **Browser tests:** `npm run test:browser` (tests/README.md): hidden tab, joining, lost connection,
  Windows programs while paused. Not in the repository, but done by hand during development: *Restart
  for 2 players*, two Tiny Core PCs pinging each other (before the PCs' frames went over the room, Dec 2026;
  not repeated since), a relay cold start simulated by a delaying TCP proxy. `npm run test:netplay` covers the
  rooms without a browser.
- **Not seen yet on the public relay:** a full Doom round with *Restart for 2 players* (one test
  by the owner dropped out of the room once; the relay had been redeployed at that time, cause
  not confirmed). Azure refuses a WebSocket during a cold start; the page now tries again by itself
  (5.6, *Connecting*). That retry was written on 7 Dec 2026 and not tested against the real relay.
- **Boxedwine build:** a rebuild raises `BUILD_NUMBER` in `scripts/build-boxedwine.mjs`; after the
  first deploy of a new build its SHA-256 (printed by the publish job) goes into `BUILD_SHA256`
  (see [development.md](development.md)).

- Test the remaining systems with real programs (state: docs/systems.md, *Tested so far*), CD images, arcade.
- Arcade ROM ZIPs: a single opened ZIP is always unpacked, but arcade games need the ZIP as it is.
  Only ZIPs inside a folder are detected as arcade games.
- EmulatorJS save games are stored in the browser (IndexedDB), not in the opened folder.
- No Amiga demo yet: the free games tested do not run with AROS or have unclear rights to their graphics.
- Win16 programs built with Open Watcom crash in Boxedwine at start; cause unknown.
- ZIP files packed with the PKZIP 0.9 methods "reduce" (2 to 5) cannot be opened; none was seen so far.
- **Gamepads** in DOS and Windows programs were only tested with a made-up gamepad
  (`tests/browser/gamepad.test.mjs`), never with a real one. A gamepad that the browser does not report in
  the "standard" layout may have wrong buttons. The gamepad presses keys only, it moves no mouse.
- **Win16 programs with `WAVEMIX.DLL`** (Indiana Jones and his Desktop Adventures, Full Tilt! 2 Pinball) stay at
  their loading screen in Boxedwine with Wine 6; the cause was not looked into (demos/README.md).
- **Demos without an explicit licence** (old demos and trial versions made to be passed on, e.g. Lemmings, Grand
  Theft Auto, Lode Runner, Return of Arcade) are in the list by the owner's decision. Hugo's Horrific Adventure is
  the unpacked package of classicdosgames.com, while its licence asks for the unchanged original ZIP.
- Multiplayer:
  - **PAKE, once the libraries are mature.** A password-authenticated key exchange (CPace, an IETF
    draft; or SPAKE2) between every pair of players, with room name and password as the secret,
    would make offline guessing impossible: a relay could only try one guess per connection it
    attacks, and a wrong guess breaks that connection visibly. Needed for it: elliptic curve code
    beyond Web Crypto (hash-to-curve, e.g. ristretto255 from a reviewed library such as
    noble-curves), and a short room ID (e.g. 16 bits) so the room ID itself no longer confirms a
    guessed name; players of different rooms who share such an ID would have to ignore each other.
    Pairwise for up to 8 players (28 exchanges). Worth it when the multiplayer is used publicly by
    people who pick weak names and passwords; until then the random ones of *New* cover it.
  - **Argon2id** instead of PBKDF2 for the room secret: memory-hard, so graphics cards
    help an attacker much less. Not in Web Crypto; needs a reviewed WebAssembly library (e.g.
    hash-wasm, MIT, ~30 KB). Costs ~0.3–1 s when entering a room.
  - OpenTTD (Boxedwine): starts and runs with Wine 11 too (single player); multiplayer with Wine 11
    was not tried.
  - Doom shareware: the licence text is only in the original LHA-packed package, not checked yet.
  - Duke Nukem 3D: whether *DukeMatch* (instead of cooperative) was chosen in the test is not confirmed.
