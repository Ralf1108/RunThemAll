# RunThemAll: notes for Claude

Runs old DOS and Windows programs, console and home computer games and whole operating systems in
the browser (js-dos, Boxedwine, EmulatorJS, v86), with multiplayer over a relay server. A static
site in `site/`, published by GitHub Pages.

## Read first

- [README.md](README.md): what it does, for users.
- [docs/specification.md](docs/specification.md): how it works inside, what was tested, and in
  section 8 the current state and open points (start there when continuing work).
- [docs/development.md](docs/development.md): run it locally, update the emulators, publish it.
- [docs/multiplayer-encryption.md](docs/multiplayer-encryption.md): end-to-end encryption of
  multiplayer rooms.
- [demos/README.md](demos/README.md): format of `demos/demos.json`.
- [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md): licences of everything shipped.

## Rules

- **Language:** the owner writes German, answer in German. Everything in the repository (UI,
  code comments, docs, commit messages) is English, in plain and simple words.
- **Commit** every finished step without asking. **Push only** when the owner says "push".
- **After a push, do not check GitHub Actions or Pages automatically** (the GitHub API rate-limits);
  only when asked.
- **BlindSwitch** (the relay server) is its own repository: https://github.com/Ralf1108/Blindswitch,
  local checkout `../Blindswitch`. Never edit, commit or push there; only run it for tests.
  If RunThemAll needs a change in the relay, say what is needed.
- **Boxedwine is patched** in two places. Keep both in mind when it is updated:
  - `scripts/fetch-runtimes.mjs` replaces exact pieces of text in the generated `boxedwine.js`
    (`BOXEDWINE_PATCHES`, `BOXEDWINE_PAUSE_PATCHES`, `BOXEDWINE_CLOCK_PATCHES`: screen size, pause, clock).
    With a new Boxedwine or Emscripten version a text may look different. Then `npm run fetch` stops with
    "Boxedwine patch …: expected …": find the new form in `boxedwine.js` and adapt the patch, never drop it.
  - `PATCHES` in `scripts/build-boxedwine.mjs` changes the C++ code. A change there needs a new
    `BUILD_NUMBER` and an empty `BUILD_SHA256` (see docs/development.md).
  - Afterwards run `node tests/browser/boxedwine.test.mjs`.
  - The emulator of the Boxedwine release (used when the own build is missing) has no pause and no clock patch.
- The owner creates pull requests and issues upstream (other projects) himself.
- **Long test runs only when the owner asks:** `npm run test:e2e` (about 15 minutes), `--all`,
  `npm run test:browser` and any batch of several E2E tests. When working on one game, running the
  test of that game is fine (`node tests/browser/e2e/<id>.test.mjs`).
- **Pictures of demos:** a cover for old commercial games, the logo or program icon for programs and
  operating systems, a recorded title screen only when nothing else exists (demos/pictures/README.md).

## Adding a demo

- An entry in `demos/demos.json` (free licence, `sha256` of the download, `multiplayer: true` only when
  playing together over the relay was tested).
- A picture `demos/pictures/<id>.webp`, with source and licence in demos/pictures/README.md.
- An end-to-end test `tests/browser/e2e/<id>.test.mjs` (helpers in `game.mjs`, notes in its README).
- A line in THIRD_PARTY_NOTICES.md and in demos/README.md (also for games that were tried and rejected).

## Commands

```sh
npm run fetch            # emulators and demos into site/ (cached in vendor/, hash-checked)
npm run serve            # http://localhost:8080 with the headers the emulators need
npm run test:zip         # the old ZIP methods "shrink" and "implode", a second; needs `npm run fetch`
npm run test:netplay     # multiplayer encryption tests; needs a relay on ws://localhost:8090:
                         #   cd ../Blindswitch && go run ./cmd/blindswitch -config config.dev.json
npm run test:browser     # the site in a headless browser, about 20 minutes; needs the same relay
npm run test:e2e         # end to end, one game per platform (--all: every demo), at most 5 players at once; same relay
npm run update           # shows new versions of Boxedwine, js-dos and v86 (update:apply writes them)
```

Go is not necessarily installed globally; earlier sessions used a Go toolchain in the session
scratchpad. Browser tests use a headless Edge or Chrome, see tests/README.md.
