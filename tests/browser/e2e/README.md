# End-to-end tests: every demo, multiplayer games over the relay

One test per demo (`<id>.test.mjs`).

- **Multiplayer games** (Doom, Heretic, Duke Nukem 3D, Quake, Descent, Warcraft II, OpenTTD, Thwaite, Double Action Blaster Guys,
  RHDE, PADD WS, and Nova in lockstep): two tabs (Anna and Ben) in a headless Edge or Chrome go into one room
  on the relay, start the game and play a few seconds: each player acts once and the other one sees it,
  then the tabs are closed.
- **The other demos:** one tab starts the demo alone (`solo()` in `game.mjs`), goes into the game
  (or to the desktop) with the keys a player would press, and checks that the program answers an
  input: its picture changes (`reacts()`).

They check quickly that the demos still work after a change.

```sh
npm run test:e2e                         # one game per platform (CORE), at most 5 players at a time
node tests/browser/e2e/all.mjs --all     # every demo
node tests/browser/e2e/all.mjs doom nova # only these
node tests/browser/e2e/all.mjs --serial  # one after the other
node tests/browser/e2e/doom.test.mjs     # one demo
```

`all.mjs` runs the `*.test.mjs` of this folder, each in its own browser (each line of output starts
with the name of the demo), and starts the web server once for all of them. Without names it runs
only `CORE` (in `all.mjs`): per platform the hardest game for one player and, where the platform has
one, a multiplayer game. That is enough to check a change; `--all` runs the test of every demo. At
most 5 players run at the same time (a browser with a demo needs about 200–300 MB); a multiplayer test
counts as two. With that many browsers the computer is busy and a game can be too slow for the
waiting times of its test: the failed tests get a second try at the end, and the summary says
"(on the second try)" (`--no-retry`: none). A test that runs longer than 10 minutes is stopped with its
browser. On a slow computer use `--serial`.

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

### Quake (`quake.test.mjs`)

- Quake has one server: in a room the host starts `QUAKE.EXE -listen 2 +deathmatch 1 +map e1m1`, the
  guest `QUAKE.EXE +connect` (`guestArgs` in demos.json). `connect` without a name looks for servers on
  the IPX network and goes into the only one it finds. About 20 s until both are in E1M1.
- A guest that found no server would show the title demo and send only a few search packets: the test
  wants more than 100 packets from the guest.
- Fire: Ctrl (shotgun, 25 shells). Ammo number: bottom right (`[250, 214, 68, 24]`).

### Descent (`descent.test.mjs`)

- No start option for a network game: the test goes through the menus. Pilot name (typed) and input
  device at the first start, then *Multiplayer*. Anna: *Start a network game*, Enter on the setup
  (anarchy, level 1). Ben: *Join a network game*, Enter on "Anna's game". Anna: Enter to begin.
- Fire: Ctrl (laser). It costs energy: the number in the middle of the cockpit (`[152, 154, 24, 12]`).

### Warcraft II (`warcraft2.test.mjs`)

- The menus only work with the mouse, and with a real mouse js-dos locks the pointer and passes on
  only how far it moved: a click of a test would always land in the middle. `players(demo, { touch: true })`
  makes the tabs touch devices, then the click goes where it is on the picture (`solo()` has it too).
- The game reads the mouse late: `move()`, wait a second, then `click()` (`tap()` in the test).
- Anna: *Create Game*. Ben: the game in the list, *Join Game*, *Ready*. Anna: *Start Game*.
- Positions are in a 320 x 240 picture (the game's 640 x 480, halved).

### Warcraft: Orcs & Humans (`warcraft.test.mjs`)

- One player: the menus take the highlighted letters (S, S, O: new game, single player, orc campaign).
- Its network game (S, N, O on both sides; then Start by the one in control, then by the other one) is
  not tested: about every second start ends in "demo failure 32" or "37" at the DOS prompt, on both sides.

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

## The demos for one player

| Test | Way into the program | The answer that is checked |
|---|---|---|
| dosbox | the DOS prompt | `VER` + Enter prints the version |
| tinycore | boots (90 s) | a click on the dock |
| kolibrios | boots (40 s) | a right click opens the desktop menu |
| reactos | boots (150 s); the first Enter only brings the dialog to the front | Enter: the desktop (25 s) |
| skifree | starts | Down: the skier skis |
| cotw, cotw2 | the title; the first Enter only brings the window to the front | Enter: character creation |
| keendreams | 5 (play) in the start menu, Space × 3, Enter × 2 | Right: Keen walks on the map |
| darkforces | Space × 2, Enter × 3 past the intro | Up: the player walks |
| fateofatlantis | Space × 2, Enter, Escape × 2 (intro skipped) | a click in the scene |
| boppin | Space × 2, Enter × 3 past the logos | Enter in the main menu |
| trex64 | loads (35 s) | Space starts the game |
| pinkwall | the title | Enter (Start) begins the game |
| horizontalshooter | the first game ends by itself, Enter × 2 starts a new one | Up: the ship moves |
| ucity | Enter, Down (Random Map), Z | Z types a letter of the city name |
| libbet | Enter × 2 (title, story) | Up: Libbet rolls |
| geometrix | Enter, Z (Clear Screen) | Right moves the cursor (only the board is compared, the clock runs) |
| big2small | Enter × 2, Z, Enter, Z: the first level | A: the next words of the talk |
| rooftoprun | Enter (Start) | Right: Kit runs |
| blobby | loads (40 s), a click on "Start" | A: the left blob moves |
| codebreaker | the board | a click on the red peg, then on the first hole |
| lode | waits 55 s for the menu | a click on the one-player button: the first level |
| hugo | the About box | Enter closes it: the house |
| kye | Enter closes the charity note | arrow keys: Kye moves |
| bangbang | clicks on *Game*, *New* | a click on *Aim!* opens the fire control, Enter shoots (the fire control is on the side of the player whose turn it is) |
| dare | the note about the screen size | Enter closes it: "Choose Your Fate" |
| hyperoid | the licence box | Enter closes it; the picture does not stand still (the rocks fly) |
| arcade | Enter closes the Quick Help | F2: the maze of Pac-Man |
| pinball3d | waits 60 s | Enter closes the welcome box |
| fulltilt | the table | F2: a new game ("Player 1" on the display) |
| yoda | Enter × 6 through the notes of WavMix32, then the first map | Down: Luke walks |
| botmanager | Enter × 2: chapter 1 | Right: the next lane (only the bottom of the screen; letters fall above) |

- The js-dos hint "Click to capture mouse" stays over the picture; it does not matter for the keys.
- **Weak spot:** a picture that moves by itself (the stars of Horizontal Shooter, a game intro) changes
  without any input too. The final screenshots show whether the test really got into the game; the
  ship of Horizontal Shooter is often already gone again there (nobody dodges).

## NES games for two players

The guest (Ben) is player 2. Pictures of two tabs are not compared byte by byte (the pages can differ
a little in size); instead the tests look at one thing on both screens.

- **Thwaite** (`thwaite.test.mjs`): title "2 Players". Ben's red crosshair (colour 222, 40, 0) moves
  left on both screens, Anna's blue one (33, 56, 239) moves right on Ben's (`spot()` in `game.mjs`:
  the middle of all pixels of a colour).
- **RHDE** (`rhde.test.mjs`): "Select Race": Ben presses Left, his blue marker "2" moves on both screens.
- **Double Action Blaster Guys** (`dabg.test.mjs`): the main menu answers both controllers, Ben's Down
  moves the arrow on both screens. In level 1 Ben joins with A+B at the same time (`chord()`), the
  status of player 2 replaces "PUSH A+B" on both screens.

## C64 for two

- **PADD WS** (`paddws.test.mjs`): the lockstep starts 30 s after the start (home computers load first,
  see `ejs-netplay.js`). X (fire) opens the main menu; Ben's joystick (port 1) moves its cursor, on both
  screens. Only the joystick reaches the C64 (arrows, X = fire), not its keyboard.
