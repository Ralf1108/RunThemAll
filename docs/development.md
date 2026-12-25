# Development

[← Back to the README](../README.md)

## Run it locally

You need [Node.js](https://nodejs.org) 22.15 or newer (the fetch script uses zstd from Node). Nothing else.

```sh
npm run fetch   # downloads the emulators into site/ (once, ~500 MB, takes ~10 minutes)
npm run serve   # http://localhost:8080
```

| Command | What it does |
|---|---|
| `npm start` | `fetch` and `serve` in one go |
| `npm run fetch:force` | downloads everything again, also what is already there |
| `node scripts/fetch-runtimes.mjs --require-build` | stops with an error if the own Boxedwine build is missing, instead of using the release's emulator without netplay (the Pages workflow does this) |
| `npm run serve:no-coi` | server without the COOP/COEP headers, like GitHub Pages |
| `npm run test:zip` | the old ZIP packing methods "shrink" and "implode" on four demo ZIPs; needs `npm run fetch`, no relay |
| `npm run test:lobby`, `npm run test:wine` | the relay address of old links; the virtual LAN of Windows programs. A second each, nothing needed |
| `npm run test:netplay` | multiplayer rooms, encryption and the PCs' network (`tests/netplay/netplay.test.mjs`); needs a relay on `ws://localhost:8090` (BlindSwitch: `go run ./cmd/blindswitch -config config.dev.json` in its checkout, see below; or `RELAY=…`) |
| `npm run test:browser`, `npm run test:e2e` | the site in a headless browser, and the demos end to end; long, see [tests/README.md](../tests/README.md) |

## Update the emulators

- **EmulatorJS** always comes in its newest stable version, nothing to do.
- **Boxedwine, js-dos and v86** are fixed to one version (constants at the top of
  `scripts/fetch-runtimes.mjs`), because a new version can break demos.

Check for new versions in PowerShell:

```powershell
.\scripts\update.ps1          # only shows what is new
.\scripts\update.ps1 -Apply   # writes the new versions and downloads everything again
```

Or on any system: `npm run update` / `npm run update:apply`.

| Emulator | Where the newest version comes from | Also updated |
|---|---|---|
| Boxedwine | newest GitHub release of danoon2/Boxedwine with a web build (`…Web.zip`); it gives the Wine 6 file system and the fallback emulator | release file name, download link of the SkiFree demo |
| js-dos | npm package `js-dos` (`latest`) | the `emulators` version it was built with, and its DOSBox commit (for the source download) |
| v86 | npm package `v86` (`latest`) | git commit of the package (for BIOS and source) and its SeaBIOS version |

With `-Apply` / `--apply` the SHA-256 values of the new downloads (`BOXEDWINE_SHA256`,
`JSDOS_SHA256`, `V86_SHA256`, ...) are written as well. The check does **not** cover the
Boxedwine emulator that is really used (`BOXEDWINE_COMMIT` in `scripts/build-boxedwine.mjs`) and
the Wine 11 file system (`WINE11_FS`): both are updated by hand (point 5 below).

After an update:

1. `npm run serve` and start the demos of every updated emulator.
2. Commit only if they still work. `git diff` shows the new versions and lets you undo them.
3. If the download fails, the new version is built differently (e.g. other file names) and
   `scripts/fetch-runtimes.mjs` has to be adapted.
4. Boxedwine's `boxedwine.js` is patched (`BOXEDWINE_PATCHES`): `emscripten_get_screen_size` reports
   at least 4096 x 4096, otherwise SDL switches to fullscreen on phones (Windows screen larger than the
   device screen) and the picture turns black when the browser refuses. The build stops if the line
   is not found in a new version. `mt/boxedwine.js` of the own build also gets a pause for its threads
   (`BOXEDWINE_PAUSE_PATCHES`), and both builds a clock that stands still during it
   (`BOXEDWINE_CLOCK_PATCHES`). The changed files carry a notice (GPL 2.0) and the change is
   described at the end of `site/boxedwine/README-boxedwine.txt`.
5. Boxedwine's emulator files (`st/`, `mt/`) come from an own build of a fixed commit of Boxedwine's
   master branch (see below); the Wine 6 file system still comes from the release, the Wine 11 file
   system from boxedwine.org (`WINE11_FS` in `scripts/fetch-runtimes.mjs`: URL, version and SHA-256,
   see Boxedwine's `tools/buildWine/webgl_filesystems.json` at the built commit). To update: set
   `BOXEDWINE_COMMIT` (and `EMSCRIPTEN_VERSION`, if Boxedwine's makefile asks for another one) in
   `scripts/build-boxedwine.mjs`, raise `BUILD_NUMBER`, empty `BUILD_SHA256`, build, test and run the
   workflow *Build Boxedwine*; then set `BUILD_SHA256` to the SHA-256 it prints.

### Checked downloads

Every download with a fixed version is checked against its SHA-256: the constants `…_SHA256` in
`scripts/fetch-runtimes.mjs`, `BUILD_SHA256` in `scripts/build-boxedwine.mjs` and `sha256` next to
every `url` in `demos/demos.json`. A new or changed download needs the new value
(`sha256sum file`, or `Get-FileHash file` in PowerShell); without it the script stops. EmulatorJS
follows npm's `latest` tag and cannot be pinned; its packages are only checked against the integrity
value of the npm registry. The cache in `vendor/` names each file after its URL (a short hash of the
URL comes first), so a demo whose URL changes is downloaded again even if the file name stays the same.

### Own Boxedwine build

Netplay needs Boxedwine's browser networking (`project/emscripten/boxedwine-net.js`: the page can
hand Boxedwine a "transport" for the guest's sockets, `js/wine-net.js` is ours), which is in the
master branch but not in a release yet. `scripts/build-boxedwine.mjs` downloads the source of the
commit `BOXEDWINE_COMMIT` and runs Boxedwine's own makefile (targets `release` and `multiThreaded`)
with Emscripten `EMSCRIPTEN_VERSION` (5.0.7). `PATCHES` changes the C++ code in a few places (the counters use the monotonic clock).

```sh
node scripts/build-boxedwine.mjs   # Linux: needs emsdk (activated), make, python3
                                   # Windows/macOS: runs in Docker (emscripten/emsdk image)
```

The result is `vendor/boxedwine-build/boxedwine-<commit>-runthemall.<n>-web.zip`. The workflow
*Build Boxedwine* (`.github/workflows/boxedwine.yml`) builds the same and publishes it as release
`boxedwine-<commit>-runthemall.<n>` of this repository. The Pages workflow calls it before every
deployment; it only builds when that release does not exist yet (after `BOXEDWINE_COMMIT` or
`BUILD_NUMBER` changed). A published release is never replaced: to build the same commit again,
raise `BUILD_NUMBER`. The workflow builds with a read-only token and publishes in a separate job.
`scripts/fetch-runtimes.mjs` takes the emulator files from the local build or that release; if
neither exists it warns and uses the emulator of the Boxedwine release (then without netplay).
With `--require-build` (used by the Pages workflow) it stops with an error instead.

Boxedwine's own page (`boxedwine-shell.js`) is not used: `js/emulator.js` sets up `Module` itself,
including the two functions that show finished frames on a second canvas
(`boxedwinePresentFrame`, `boxedwinePresentSoftwareFrame`, canvas `boxedwine-webgl-canvas-0`).

The GitHub API allows 60 requests per hour without login (one check needs 3). If that is not enough,
set a token first: `$env:GITHUB_TOKEN = '...'` (no permissions needed).

## Publish on GitHub Pages

1. Push the repository to GitHub.
2. *Settings → Pages → Build and deployment*: choose **GitHub Actions**.
3. On every push to `main`, `.github/workflows/pages.yml` publishes `site/`, if the short tests pass (`test:lobby`,
   `test:wine`, `test:zip`, `test:netplay`). Before that it
   downloads Boxedwine from this repository's own build release (see *Own Boxedwine build*; built
   first if it is missing) with the file systems from Boxedwine's release, js-dos, EmulatorJS and
   v86 from their official releases, and the demos from `demos/demos.json`.

No third-party binaries are stored in the repository; they are downloaded when the site is built.

The workflow has three jobs: `boxedwine` builds Boxedwine if its release is missing, `build`
downloads the emulators and demos and uploads the site, `deploy` publishes it. Only `deploy` may
write to Pages. The actions are pinned to commit SHAs (the version is in a comment next to each).
GitHub Pages sometimes fails with a short server error (500); `deploy` then waits a minute and tries
once more. If that fails too, *Actions → the run → Re-run failed jobs* repeats only the publishing.

### Why a service worker?

- The fast multithreaded Windows emulator needs `SharedArrayBuffer`.
- Browsers only allow that with the headers `Cross-Origin-Opener-Policy: same-origin` and
  `Cross-Origin-Embedder-Policy: require-corp`.
- GitHub Pages cannot set headers, so [coi-serviceworker](https://github.com/gzuidhof/coi-serviceworker)
  adds them in the browser.
- It also makes the browser check every file of the site with the server (`COI_PATCHES` in
  `scripts/fetch-runtimes.mjs`). GitHub Pages lets browsers keep files for 10 minutes; after an update
  old and new modules could be mixed, and then no button worked. Its answers say `no-cache`, too,
  because the browser's memory cache comes before the service worker.
- Without the service worker (e.g. Firefox private mode) the single-threaded version is used automatically.

## Add a demo

Demos are listed in `demos/demos.json`. The fields are explained in [demos/README.md](../demos/README.md#format-of-demosjson).
Run `npm run fetch` afterwards; the order of the tiles follows the order in the file.

## Project structure

```
site/                  the website (this is what gets published)
  index.html, style.css
  img/                 logo and platform logos
  js/app.js            user interface, demo carousel
  js/workspace.js      reads files, ZIPs and folders, finds programs
  js/exe.js            tells DOS and Windows programs apart
  js/systems.js        consoles and home computers: systems, cores, BIOS, detection
  js/runner.js         shared logic: save and write back changed files
  js/emulator.js       Windows programs with Boxedwine
  js/dos.js            DOS programs with js-dos, 8.3 short names
  js/ejs.js            games with EmulatorJS
  js/v86.js            complete PCs with v86, and their network card in a room (v86Ethernet, on BlindSwitchClient's ethernet.js)
  js/fit.js            scales the picture to the screen area (keeps the aspect ratio)
  js/platforms.js      logos and colours of the demo platforms
  js/background.js     lets programs keep running in a hidden tab (multiplayer)
  js/audio.js          unlocks sound the browser holds back
  js/report.js         recognises crashes, builds the prefilled GitHub issue
  js/restart.js        keeps the files for one reload when restarting with other options
  js/keys.js           virtual keyboard: key table and sending keys into the emulators
  js/gamepad.js        touch gamepad over the picture (DOS, Windows), real gamepads, and its key mapping per program
  js/netplay.js        a player in a room (on BlindSwitchClient) and the network of js-dos (sharedNet)
  js/lobby.js          netplay lobby: enter a room, share or paste the link
  js/roomname.js       random room names that a relay cannot guess
  js/blindswitch/      BlindSwitchClient (relay, direct WebRTC links, end-to-end encryption, virtual Ethernet), copied unchanged
  js/ejs-netplay.js    netplay for console games: shared inputs in lockstep (EmulatorJS)
  js/wine-net.js       netplay for Windows programs: virtual LAN for Boxedwine's sockets
  js/activity.js       activity light: counts the pictures the emulators draw
  js/zip.js            reads and writes ZIP files (no dependencies)
  js/zip-old.js        the old packing methods "shrink" and "implode" of PKZIP 1.x
  js/goatcounter-count.js  GoatCounter's script for counting page visits (ISC licence)
  boxedwine/, jsdos/, emulatorjs/, v86/, demos/   created by the fetch script (not in git)
demos/demos.json       list of demos
demos/local/           demo files stored in the repository
demos/pictures/        pictures in the demo list (covers, logos, title screens)
docs/                  documentation, docs/images/ has the README screenshots
tests/browser/         tests of the site in a headless browser (npm run test:browser, see tests/README.md)
tests/zip.test.mjs     old ZIP packing methods (npm run test:zip)
tests/lobby-relay.test.mjs, tests/wine-net.test.mjs   relay address, LAN of Windows programs (test:lobby, test:wine)
tests/netplay/         rooms, encryption and the PCs' network against a real relay (npm run test:netplay)
scripts/
  fetch-runtimes.mjs   downloads emulators, licences and source code
  build-boxedwine.mjs  builds Boxedwine with RunThemAll's fixes (Emscripten)
  update-runtimes.mjs  checks Boxedwine, js-dos and v86 for new versions
  update.ps1           the same for PowerShell
  serve.mjs            local test server with COOP/COEP headers
  demo-pictures.mjs    records the title screen of a demo for the demo list
```

## Multiplayer relay (BlindSwitch)

The relay server for playing together over the network is **BlindSwitch**, a separate Go program
in its own repository: [https://github.com/Ralf1108/Blindswitch](https://github.com/Ralf1108/Blindswitch) (README; running it in docs/hosting.md, settings in docs/configuration.md, SPECIFICATION.md for the
protocol). Its history up to 30 Nov 2026 is only in the git history of this repository: the folder
`netplay/` (renamed in commit b2b673b) and then `blindswitch/` (removed in commit dfc4915);
`concepts/netplay-recherche.md` has the research behind it. It is not part of the
static site and not deployed by the Pages workflow. For local multiplayer tests, check it out next
to RunThemAll and start it:

```sh
git clone https://github.com/Ralf1108/Blindswitch.git ../Blindswitch
cd ../Blindswitch && go test ./... && go run ./cmd/blindswitch -config config.dev.json   # relay on ws://localhost:8090
```

### BlindSwitchClient (relay, direct links, encryption)

`site/js/blindswitch/` holds `connect.js`, `relay.js`, `direct.js`, `secure.js`, `ethernet.js` and `LICENSE` of
[BlindSwitchClient](https://github.com/Ralf1108/BlindSwitchClient) (checkout next to RunThemAll: `../BlindSwitchClient`),
copied unchanged; the version is `VERSION` in `connect.js`. It is the whole connection of a room: relay protocol,
direct WebRTC links, the end-to-end encryption (`secure.js`, used because the page gives a password), coming back after a lost connection (option `retry`) and the
virtual Ethernet of the v86 PCs (`ethernet.js`: switch by MAC address and DHCP in the browser, since 1.7.0). To update,
copy the five modules and `LICENSE` again and run `npm run test:netplay`, `node tests/browser/direct.test.mjs` and
`node tests/browser/reconnect.test.mjs`. A change needed in the client goes into its repository first (run `npm test`
there), never into the copy. A new version that changes what goes over the wire: all players need the same page anyway
(GitHub Pages serves one version), so nothing else is needed; the note in the client's version table says.

The page uses `ws://localhost:8090` as relay by default when it runs on localhost; on GitHub Pages
the public relay `wss://blindswitch.icyfield-924dbacc.germanywestcentral.azurecontainerapps.io` (`PUBLIC_RELAY` in `site/js/lobby.js`; the old one in Sweden is mapped to it by `currentRelay`).
