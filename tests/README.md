# Tests

| Command | What | Needs |
|---|---|---|
| `npm run test:zip` | the old ZIP packing methods "shrink" and "implode" (`site/js/zip-old.js`) on four demo ZIPs | `npm run fetch` |
| `npm run test:lobby` | the address of the old public relay (saved or in a link) means the new one | |
| `npm run test:wine` | the virtual LAN of Windows programs (`site/js/wine-net.js`): TCP and UDP between two players, data right before the end of a connection | |
| `npm run test:netplay` | multiplayer rooms, encryption and the PCs' network (DHCP, switch), without a browser | relay |
| `npm run test:e2e` | end to end, one game per platform for one player and one in multiplayer (`--all`: every demo); at most 5 players at a time ([e2e/README.md](browser/e2e/README.md)) | relay, `npm run fetch` done |
| `npm run test:browser` | the site in a headless Edge or Chrome, about 20 minutes | relay, `npm run fetch` done |

The relay: `cd ../Blindswitch && go run ./cmd/blindswitch -config config.dev.json` (`ws://localhost:8090`, change it with
the variable `RELAY`). The web server starts by itself if none runs on port 8080. The browser is looked
for in the usual places; `BROWSER` sets its path. No packages are needed. BlindSwitch up to 1.1.0 allows only 10
new rooms per minute, also for localhost, so tests right after each other can fail to enter one. Start it with
`-config ../RunThemAll/tests/relay.config.json` (as GitHub does), which lifts the limits.

Single files and tests: `node tests/browser/reconnect.test.mjs doom` (names that contain the word).

- `browser/gamepad.test.mjs`: a made-up gamepad moves Keen in a DOS game and Kye in a Windows game (D-pad, left stick, Start)
- `browser/phone.test.mjs`: phone screen: typing a DOS command with the virtual keyboard, fullscreen without the browser's help (iPhone)
- `browser/light.test.mjs`: the activity light is green in a running game (js-dos, EmulatorJS, Boxedwine), hollow when
  paused and grey on a DOS screen that stands still
- `browser/hidden-tab.test.mjs`: a hidden tab pauses its program, except in a multiplayer room
- `browser/join.test.mjs`: the question whether to join what a member started
- `browser/direct.test.mjs`: two players switch from the relay to a direct WebRTC link, data arrives once
  and in order; with direct connections off everything stays on the relay
- `browser/reconnect.test.mjs`: the connection to the relay is lost (a proxy cuts it) and comes back
- `browser/update.test.mjs`: after an update of the site no old module from the browser cache is used
  (needs no relay)
- `browser/boxedwine.test.mjs`: sound, clock and network of Windows programs while paused, with tiny
  programs made by `browser/tiny-exe.mjs`

A headless browser behaves like a normal one in most things, but not in all (a visible tab may draw
only 30 pictures a second); phones and sleeping tabs are not covered.
