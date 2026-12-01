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
  local checkout `D:\Projects\Blindswitch`. Never edit, commit or push there; only run it for tests.
  If RunThemAll needs a change in the relay, say what is needed.
- The owner creates pull requests and issues upstream (other projects) himself.

## Commands

```sh
npm run fetch            # emulators and demos into site/ (cached in vendor/, hash-checked)
npm run serve            # http://localhost:8080 with the headers the emulators need
npm run test:netplay     # multiplayer encryption tests; needs a relay on ws://localhost:8090:
                         #   cd ../Blindswitch && go run . -config config.dev.json
```

Go is not necessarily installed globally; earlier sessions used a Go toolchain in the session
scratchpad. Browser tests (two headless Edge instances over the DevTools protocol) are not in the
repository; docs/specification.md section 8 lists what they covered.
