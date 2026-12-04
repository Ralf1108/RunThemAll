# End-to-end tests: multiplayer games over the relay

Each test opens two tabs (Anna and Ben) in a headless Edge or Chrome, puts both into one room on the
relay, starts a game for both and plays a few seconds: each player fires once, then the tabs are
closed. They check quickly that multiplayer still works after a change.

```sh
npm run test:e2e                         # all games at the same time, about 3 minutes
node tests/browser/e2e/all.mjs --serial  # one after the other, about 8 minutes
node tests/browser/e2e/doom.test.mjs     # one game
```

`all.mjs` runs every `*.test.mjs` of this folder in its own browser at the same time (each line of
output starts with the name of the game) and starts the web server once for all of them. On a slow
computer the games may run too slowly for the waiting times of the tests; then use `--serial`.

They need the relay (`cd ../Blindswitch && go run ./cmd/blindswitch -config config.dev.json`) and
`npm run fetch`; the web server on port 8080 starts by itself. Screenshots of the end are saved; the
test prints where.

## How the tests see what happens

- **Relay:** every page counts the packets that come from the other player (`traffic()` in
  `game.mjs`): both numbers must be above 0. The DOS games and the NES send all the time; OpenTTD
  only after the client joined.
- **Keys and clicks** go to the page as real input events (DevTools protocol). Clicks and pictures are
  given in the program's own pixels (`click()`, `picture()`): DOS 320 x 240 (320 x 200 stretched to
  4:3), NES 256 x 240, Boxedwine 800 x 600. The page is scrolled so that the picture is in the middle.
- **A shot:** the ammo number in the status bar changes (`shoot()`). Pictures are compared only when
  they stand still (two pictures 0.4 s apart are the same, `still()`), so a red flash when the
  player is hit does not count as a shot. js-dos dims the picture ("Click to capture mouse"); that
  does not matter, both pictures have it.

## The games

### Doom (`doom.test.mjs`)

- The demo has `netplay` in demos.json: in a room it starts `IPXSETUP.EXE -nodes 2 -deathmatch`.
  The second player must press *Join* in the question of the page; then IPXSETUP finds the other
  one and Doom starts E1M1 by itself (about 15 s).
- Monsters are in the level: a player can be dead before the test fires. `shoot()` presses Space
  first (comes back to life) and tries again up to three times.
- Fire: Ctrl. Ammo number: bottom left (`[2, 206, 46, 22]`).

### Heretic (`heretic.test.mjs`)

- Same as Doom: `IPXSETUP.EXE -nodes 2 -deathmatch`, E1M1 starts by itself.
- Fire: Ctrl (elven wand, 50). Ammo number: middle of the status bar (`[112, 198, 34, 22]`).

### Duke Nukem 3D (`duke3d.test.mjs`)

- In a room `COMMIT.EXE` connects the players (COMMIT.DAT is written by the `prelude` in demos.json),
  then Duke shows its title for both.
- One of them is the **master** and chooses the level; COMMIT decides who, it changes from run to
  run. So both press Enter: the master gets the network game menu (Game type, Episode, Level, ...,
  Start game), the other one "Waiting for master to select level".
- The title menu takes keys only after its animation. Enter is pressed until the menu changes
  (`untilChanged()`); a too early Up would go to *Quit* and end the game. Only the lines *Credits*
  and *Quit* are compared: the chosen item (*New game*) pulses and would look like a change.
- Up from *Game type* goes to *Start game*, Enter starts a DukeMatch in E1L1.
- Fire: Ctrl. Ammo number: right of the weapon list (`[194, 214, 26, 20]`).

### Nova the Squirrel (`nova.test.mjs`, NES)

- EmulatorJS in lockstep (`js/ejs-netplay.js`): both pages run the same frames with the inputs of
  both players. The guest is player 2.
- Nova is a game for **one player**: only player 1 (Anna) moves Nova; Ben's keys go through the
  lockstep but do nothing in the game. Proof of the lockstep: after Anna acted both screens show the
  same picture.
- As a game for one player Nova has no `multiplayer` in demos.json: nobody is asked to join, Ben
  starts it himself after Anna (`players` in game.mjs).
- Keys of EmulatorJS: Enter = Start, Z = A, X = B, arrows. Way into the game: Enter (title), Enter
  ("Start the game!"), Z (level 1 in the level select), Down + Z ("Start!" in the level menu). X in
  that menu would go back to the level select.
- A thrown acorn flies away; so Anna also walks a little to the right, a change that stays.

### OpenTTD (`openttd.test.mjs`, Windows 32 bit)

- Boxedwine with Wine 6, every player has the address 192.168.78.<number> (`js/wine-net.js`).
- Needs **Boxedwine build 3**: before it, Wine 6 could not list the network cards and *Search LAN*
  found nothing.
- OpenTTD takes about 45 s to start. At the first start it shows a message and a question ("Only a
  fallback sound set was found", "Participate in automated survey?"); the test clicks them away at
  fixed places, then *Multiplayer*, types the player name. (The demo starts with `-v win32`, so the
  message "no compatible GPU found" does not come: see docs/specification.md.)
- Anna: *Start server*, game name, *New Game*, *Generate* (about 20 s). Ben: *Search LAN* (the
  answer of the server must come), first line of the list, *Join game*; the map (about 90 KB) comes
  in about 10 s.
- The positions (`AT` in the test) come from screenshots of OpenTTD 15.3. With another version or
  window size they have to be measured again.
- There is no shot: proof is that the server sends its game steps and the client answers.
