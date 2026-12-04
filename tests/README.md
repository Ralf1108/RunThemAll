# Tests

| Command | What | Needs |
|---|---|---|
| `npm run test:netplay` | encryption of multiplayer rooms, without a browser | relay |
| `npm run test:e2e` | every demo end to end, the multiplayer games (Doom, Heretic, Duke Nukem 3D, Nova, OpenTTD) with two players; at most 10 players at a time, about 6 minutes ([e2e/README.md](browser/e2e/README.md)) | relay, `npm run fetch` done |
| `npm run test:browser` | the site in a headless Edge or Chrome, about 20 minutes | relay, `npm run fetch` done |

The relay: `cd ../Blindswitch && go run ./cmd/blindswitch -config config.dev.json` (`ws://localhost:8090`, change it with
the variable `RELAY`). The web server starts by itself if none runs on port 8080. The browser is looked
for in the usual places; `BROWSER` sets its path. No packages are needed.

Single files and tests: `node tests/browser/reconnect.test.mjs doom` (names that contain the word).

- `browser/hidden-tab.test.mjs`: a hidden tab pauses its program, except in a multiplayer room
- `browser/join.test.mjs`: the question whether to join what a member started
- `browser/reconnect.test.mjs`: the connection to the relay is lost (a proxy cuts it) and comes back
- `browser/update.test.mjs`: after an update of the site no old module from the browser cache is used
  (needs no relay)
- `browser/boxedwine.test.mjs`: sound, clock and network of Windows programs while paused, with tiny
  programs made by `browser/tiny-exe.mjs`

A headless browser behaves like a normal one in most things, but not in all (a visible tab may draw
only 30 pictures a second); phones and sleeping tabs are not covered.
