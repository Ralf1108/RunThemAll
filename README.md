# RunThemAll

### ▶️ [Use it now: ralf1108.github.io/RunThemAll](https://ralf1108.github.io/RunThemAll/)

**Play old DOS and Windows programs, retro console games and whole operating systems right in your
browser. Nothing to install, nothing uploaded.**

[![The RunThemAll start page: open a program, demos, supported platforms and emulators](docs/images/start.webp)](https://ralf1108.github.io/RunThemAll/)

## How to use it

1. **Open** a file, a ZIP or a folder, or just drag it onto the page.
2. **Pick** the program or game. RunThemAll finds out by itself what it is.
3. **Start.** The right emulator is loaded for you.

No time? Click one of the **demos** and press **Start**.

## What it looks like

<table>
  <tr>
    <td width="50%"><img src="docs/images/fate.webp" alt="Indiana Jones and the Fate of Atlantis running in RunThemAll"><br><b>DOS</b>: Indiana Jones and the Fate of Atlantis (demo)</td>
    <td width="50%"><img src="docs/images/cotw.webp" alt="Castle of the Winds running in RunThemAll"><br><b>Windows 3.x</b>: Castle of the Winds</td>
  </tr>
  <tr>
    <td><img src="docs/images/kolibri.webp" alt="KolibriOS desktop running in RunThemAll"><br><b>A whole operating system</b>: KolibriOS</td>
    <td><img src="docs/images/pinkwall.webp" alt="Pink Wall running in RunThemAll"><br><b>Super Nintendo</b>: Pink Wall</td>
  </tr>
</table>

## What runs?

- **DOS** programs and games
- **Windows 3.x** and **Windows 95 – XP** programs
- **Home computers**: Commodore 64, Amiga, ZX Spectrum, Amstrad CPC and more
- **Consoles and handhelds**: NES, SNES, N64, Game Boy, Game Boy Advance, Nintendo DS, Sega,
  PlayStation, Atari and more
- **Arcade** games
- **Whole operating systems** from a CD, floppy or hard disk image, e.g. Linux, ReactOS or your own
  Windows 98 CD

The page lists all 41 platforms on the right. Details and file types: [docs/systems.md](docs/systems.md)

## Demos

Free games, programs and operating systems, ready to try:

- **Operating systems**: Tiny Core Linux, KolibriOS, ReactOS, a DOS prompt
- **Windows**: SkiFree, OpenTTD, Blobby Volley 2, 3D Ultra Pinball, Full Tilt! Pinball (Space Cadet), Yoda Stories, Castle of the Winds 1 and 2, Code Breaker, Lode Runner: The Legend Returns,
  Hugo's Horrific Adventure, Kye, Bang! Bang!, Dare to Dream, Hyperoid, Return of Arcade (Pac-Man)
- **DOS**: Keen Dreams, Commander Keen 4, Duke Nukem II, Lemmings, Raptor, The Incredible Machine, Warcraft, Grand Theft Auto, Tomb Raider,
  Dark Forces, Indiana Jones and the Fate of Atlantis, Boppin', and for multiplayer Doom, Heretic, Duke Nukem 3D, Quake, Descent and
  Warcraft II (shareware and demos)
- **Retro**: T-Rex 64 and PADD WS (C64), Pink Wall, Horizontal Shooter, Kit's Rooftop Run and BOT MANAGER (SNES), Nova the Squirrel, Witch n' Wiz, Twin Dragons, Thwaite,
  Double Action Blaster Guys and RHDE (NES, the last three for two players), µCity, Libbet, Geometrix and Big2Small (Game Boy)

Where they come from: [demos/README.md](demos/README.md)

## Tips

- **No sound?** Click once into the picture. Browsers only play sound after a click.
- **Buttons while playing**: *Save*, *Fullscreen*, *Sound on/off*, *Play/Pause*, *Options* (change settings and restart),
  *Keys* (Esc, F1–F12, Ctrl+Alt+Del …, and with *ABC* letters and digits, for phones), *Pad* (DOS and Windows), *Console*, *Report*, *Quit*.
  Green means sound on or running, red means sound off or paused.
- **Mouse in operating systems**: click into the picture to use the mouse, `Esc` releases it. Programs
  that need `Esc` get it from *Keys*, or in fullscreen (Chrome, Edge) from the real key.
- **Activity light**: the small lamp next to the emulator's name is green while the emulator draws pictures, grey when
  none came for 20 seconds (the program loads, waits for you, or hangs) and red after a crash. Click it for the text.
- **Phone or tablet**: DOS and Windows programs get a touch gamepad over the picture (*Pad*; in DOS games on by itself on
  touch screens).
- **Gamepad** (Bluetooth or USB, also on a phone): console and home computer games use it by themselves. In DOS and Windows
  programs its buttons press the same keys as the touch gamepad; choose them with *Pad*, then the ⚙ on
  the pad (remembered per game). No driver is needed.
- **Hidden tab**: a program pauses when you switch to another tab and goes on when you come back.
  In a multiplayer room it keeps running, as the others wait for it; there only *Play/Pause* pauses it.
- **Save games**: *Save* shows the files the program changed. Download it as a ZIP or, in Chrome or
  Edge with an opened folder, write it back directly (*Apply to folder*).
- **Settings**: every demo has an *Options* button (speed, memory, Windows version).
- **Multiplayer** (beta): *Multiplayer* at the top right, everybody enters the same room name
  and password (the page suggests random ones; a wrong password is another, empty room). Then
  start the same game; the multiplayer demos connect by themselves. When somebody starts a demo,
  the others are asked whether they join (later: *Join* next to the name in the room). For own
  files they only see what was started and open the same program themselves. Several players on one
  computer: one tab or browser window each. Needs a relay server ([BlindSwitch](https://github.com/Ralf1108/Blindswitch)).
- **Invite a friend**: in a room, *Share link* copies a
  link. Whoever opens it enters the room by itself and starts the same demo. The link contains the
  room password (after the `#`, which browsers never send to a server), so only send it to friends.
  A friend can also paste the link into the room panel (*Got an invitation link?*).
  Multiplayer demos count the players when they start: when somebody joins later, the host gets
  *Restart for N players*, and everybody's game starts again together.

## Playing together and encryption

Browsers cannot find each other by themselves. So the players of a room meet on a **relay
server** on the internet, a bit like a post office. Where the networks allow it, the browsers then
send the game data **straight to each other** (WebRTC): in the same WiFi it never leaves the house,
and across the internet it skips the detour. Where a network blocks that, it keeps going through the
relay. The room shows the way per player: *LAN*, *direct* or *via server*. This also holds for the network
cable of the PCs (operating systems in a room).

- **The relay server cannot read anything.** Your browser (Chrome, Edge, Firefox …) locks
  everything before it sends it: game data, your name, the room name. Only the browsers of the
  players in your room get the key. The relay only passes the locked data on, and nobody can change
  it or send it again unnoticed.
- **New keys every time** somebody enters or leaves the room: a recording cannot be opened
  later, who left cannot read on, and who comes in cannot open what was sent before.
- **Room name and password are the key.** *New* makes random ones (like
  `amber-otter-cloud-river-42`) that nobody can guess. With a simple pair like "doom" and "1234"
  a relay server could guess them and secretly put itself in between.
- **Compare the safety code** (12 digits in the room), e.g. on the phone or in a chat. The same
  code for everybody means nobody sits in between, even if somebody had guessed the password.
- **You have to trust the page**, as with every web application: it is built from this public
  repository. Whoever wants to be sure can serve the `site/` directory oneself.
- A lost connection to the relay comes back by itself, and the game goes on.
- **Direct connections** show your IP address to the other players in the room (the relay sees it
  anyway). Turn them off under *Server* in the room panel: then everything goes through the relay.
- The *?* next to "Encrypted" in the room explains it on the page. What the relay still sees: that
  somebody is in a room, when and how much is sent, not what.

**Rules of the relay server** (the defaults; whoever runs a relay can change them in its `config.json`):

- at most **8 players per room** (set by RunThemAll, the relay checks it), rooms close after 12 hours, or after 15 minutes in which
  nothing was sent;
- per player at most **64 KB per second** (what arrives at all the others together; games need
  1–10 KB/s) with a reserve of 8 MB for a save state, 600 messages per second, a message at most
  16 KB; more is dropped like lost network packets;
- per internet address at most **200 MB per hour** (a Doom player needs about 40 MB): more
  blocks the address at once; for the whole relay at most **1 GB per day** (for a start), then nobody new
  gets in until midnight (UTC) and running games go on;
- per internet address: 10 new rooms, 30 entries and 60 connections per minute, at most 20
  connections and 20 open rooms at the same time (enough for a LAN party behind one router);
- at most 2000 connections for the whole relay; whoever is not in a room after a minute is
  disconnected;
- a new room costs the browser about a second of computing (a "proof of work"): nothing for a
  player, expensive for a bot that wants to open thousands of rooms. It gets harder (up to 8
  times) while the relay makes many rooms per minute, and for an address that made several;
- **bans**: whoever overdoes it collects strike points: hitting these limits, broken
  connections, sending far too much. 20 points within
  10 minutes block the address for 10 minutes, every further block on the same day three times as
  long (30 minutes, 90 minutes … at most 24 hours). The page then shows until when;
- blocked addresses go onto a **ban list** that survives a restart of the relay and forgets
  them after 24 hours;
- **auto-off**: more than 10 blocks within an hour mean an attack, and the relay takes nobody new
  until its operator switches it on again; games that already run go on.

Details for the technically minded: [docs/multiplayer-encryption.md](docs/multiplayer-encryption.md) (comparable to
TLS with a pre-shared key: room name and password take the place of the certificate).

## Good to know

- Emulation is slower than a real PC. It is made for older software.
- Windows programs with **3D graphics** (OpenGL, Direct3D), .NET or Java do not work.
- A few consoles need an original **BIOS file** (marked "BIOS" on the page). You have to add it yourself.
- Programs inside the emulator **cannot go online**.
- Works best in **Chrome or Edge**.
- Something does not work, or you have an idea? [Open an issue](https://github.com/Ralf1108/RunThemAll/issues/new/choose).
  While a program runs, *Report* fills in the issue for you (it turns red when a crash was recognised).

## Privacy

- Everything runs in your browser. Your files are **never uploaded**.
- Multiplayer is **end-to-end encrypted**: the relay server only passes on locked data and sees
  neither room name, player names nor game data (see [Playing together](#playing-together-and-encryption)).
- Page visits are counted anonymously and without cookies ([GoatCounter](https://www.goatcounter.com)).

## Behind the scenes

RunThemAll puts one simple page on top of these great open source emulators:

- [v86](https://github.com/copy/v86) with [SeaBIOS](https://www.seabios.org): complete PCs
- [Boxedwine](https://github.com/danoon2/Boxedwine) with [Wine](https://www.winehq.org): Windows programs
- [js-dos](https://js-dos.com) with [DOSBox](https://www.dosbox.com): DOS programs
- [EmulatorJS](https://emulatorjs.org) with [libretro](https://www.libretro.com) cores: consoles, home computers, arcade

Thanks to all of them and to the authors of the demos.

For developers:

- [docs/development.md](docs/development.md): run it locally, update the emulators, publish it
- [docs/specification.md](docs/specification.md): how it works inside
- [BlindSwitch](https://github.com/Ralf1108/Blindswitch): the relay server for multiplayer, its own repository
  ([README](https://github.com/Ralf1108/Blindswitch#readme), [specification](https://github.com/Ralf1108/Blindswitch/blob/main/SPECIFICATION.md))
- [BlindSwitchClient](https://github.com/Ralf1108/BlindSwitchClient): the connection to the relay, the direct links,
  the encryption and the PCs' virtual network, its own repository (copied into `site/js/blindswitch/`)
- [docs/multiplayer-encryption.md](docs/multiplayer-encryption.md): how the page encrypts multiplayer;
  tests with `npm run test:netplay` (rooms, encryption and the PCs' network, against a running relay)
- [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md): all included projects and their licences

## Licence

RunThemAll is free software under the [MIT licence](LICENSE). The included projects have their own
licences, see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
