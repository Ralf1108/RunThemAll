# Demos and their sources

[← Back to the README](../README.md)

`demos.json` lists the free programs, games and operating systems offered as demos on the start page.

- The files are **not** in this repository (with a few exceptions in [local/](local/README.md)).
- `scripts/fetch-runtimes.mjs` downloads them from their original releases (cached in `vendor/demos/`)
  into `site/demos/`, so they are published together with the website.
- Research as of November 2026.
- The picture of each demo in the list (cover, logo or title screen) is in [pictures/](pictures/README.md).

## Rules for adding a demo

1. The licence must clearly allow sharing (free licence or explicit permission).
2. A fixed download link from an official release, ideally a versioned GitHub release.
3. It must run without an original BIOS (e.g. Amiga only with the free AROS Kickstart).
4. No fan games of other people's brands.

## Included demos

### Operating systems

**DOSBox (DOS prompt)**: js-dos (DOSBox)
- File: `demos/os/DOSBOX.BAT`, our own start file from `demos/local/os/` (shows a short help and stops at `C:\>`)
- Licence: DOSBox and js-dos GPL-2.0 (see [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md)); the start file is part of RunThemAll (MIT)

**Tiny Core Linux 17.1**: v86, boots from CD
- Authors: Robert Shingledecker and the Tiny Core team, http://tinycorelinux.net/
- Download: http://tinycorelinux.net/17.x/x86/release/TinyCore-17.1.iso
- File: `demos/os/TinyCore-17.1.iso` (27,262,976 bytes, unchanged)
- Licence: GPL-2.0 (Linux kernel, BusyBox, …), source: http://tinycorelinux.net/17.x/x86/release/src/
- Boots to the graphical desktop with 128 MB RAM (tested 24 Nov 2026)

**KolibriOS 0.7.7.0+8930**: v86, boots from floppy
- Authors: KolibriOS team, https://kolibrios.org/
- File: `demos/os/kolibri.img` (1,474,560 bytes), stored in the repository under `demos/local/os/`, origin see [local/README.md](local/README.md)
- Licence: GPL-2.0, source: https://git.kolibrios.org/KolibriOS/kolibrios (commit `d50642c`)
- Boots to the desktop in a few seconds (tested 24 Nov 2026)

**ReactOS 0.4.15 (live CD)**: v86 with 512 MB RAM, boots from CD
- Authors: ReactOS project, https://reactos.org/
- Download: https://github.com/reactos/reactos/releases/download/0.4.15-release/ReactOS-0.4.15-release-1-gdbb43bbaeb2-x86-live.zip
- File: `demos/os/reactos-0.4.15-live-<start>-<end>.iso.zst`: the ISO (300,941,312 bytes) split into 287 parts
  of 1 MB, each compressed with zstd (~64 MB in total). v86 only loads the parts ReactOS reads. This keeps
  every file under the 100 MB limit of GitHub Pages.
- Licence: GPL-2.0 (and other free licences for some parts), source: https://github.com/reactos/reactos/tree/0.4.15-release
- Boots to the welcome dialog of the live CD (tested 25 Nov 2026, at most 5 minutes)

### Windows (32 bit)

**SkiFree 1.04**: Boxedwine
- Author: Chris Pirih, https://ski.ihoc.net/
- Taken from: the Boxedwine web release 26R1.0, file `SingleThreaded/ski32.zip` in
  https://github.com/danoon2/Boxedwine/releases/download/26R1.0/Boxedwine26R1Web.zip
- File: `demos/windows/ski32.zip` (39,491 bytes), starts `ski32.exe`
- Licence: **no explicit licence.** The author offers the 32-bit version for free on his website, and
  Boxedwine includes it as an example. SkiFree first came out in 1991 as a Microsoft product
  (Microsoft Entertainment Pack), licensed from the author.
- Does not strictly meet rule 1. **Kept on purpose** (decision of 24 Nov 2026), because the author offers it
  himself and Boxedwine distributes it. Will be removed if the rights holder objects.

**OpenTTD 15.3 with OpenGFX 8.0**: Boxedwine with Wine 6 (the Wine 11 file system lacks `winhttp.dll`)
- Authors: OpenTTD team (game), OpenTTD team and contributors (OpenGFX), https://www.openttd.org/
- Download: https://cdn.openttd.org/openttd-releases/15.3/openttd-15.3-windows-win32.zip and
  https://cdn.openttd.org/opengfx-releases/8.0/opengfx-8.0-all.zip
- File: `demos/windows/openttd-15.3.zip`: the Windows ZIP without its top folder, plus `baseset/opengfx-8.0.tar`
  from the OpenGFX ZIP. Files unchanged.
- Licence: GPL-2.0 (OpenTTD and OpenGFX), source: https://www.openttd.org/downloads/openttd-releases/latest, https://github.com/OpenTTD
- Needs the Wine modules `winhttp` and `jsproxy`, added by the fetch script. The message about missing
  graphics acceleration at start is harmless. Runs (tested 24 Nov 2026).

**Blobby Volley 2 1.1.1**: Boxedwine with Wine 11 (Wine 6 lacks the Microsoft C runtime DLLs it needs)
- Authors: the Blobby Volley team (Jonathan Sieber, Daniel Knobe, Sven Rech, Erik Schultheis; graphics Silvio
  Mummert, Richard Bertrand), https://github.com/danielknobe/blobbyvolley2
- Download: https://downloads.sourceforge.net/project/blobby/Blobby%20Volley%202%20%28Win32%29/1.1.1/blobby2-win32-1.1.1.zip
  (the official file server of the project; no GitHub release files)
- File: `demos/windows/blobby-1.1.1.zip`
- Licence: GPL-2.0 (`COPYING.txt` in the ZIP), source: https://github.com/danielknobe/blobbyvolley2
- Two players on one keyboard or against the computer. Its LAN game (Host Game / LAN Game) was tried between two
  browsers on 4 Dec 2026: the guest did not find the host yet, so it is not marked as multiplayer.

### Windows 3.x (16 bit)

**Castle of the Winds 1.1A (full version)**: Boxedwine with Wine 6
- Author: Rick Saada (SaadaSoft), published 1993 by Epic MegaGames,
  https://classicdosgames.com/game/castle_of_the_winds.html
- Download: https://classicdosgames.com/files/games/saadasoft/castl11a.zip
- File: `demos/win16/castl11a.zip` (695,273 bytes, unchanged). Two demo entries: part 1 starts `CASTLE1.EXE`,
  part 2 starts `CASTLE2.EXE`.
- Licence: **no explicit licence.** According to classicdosgames.com the author released it as freeware
  ("Author Rick Saada has generously released this game as freeware"). The start dialog still shows
  the old shareware text from 1993.
- Like SkiFree, does not strictly meet rule 1 but was released by the author. Will be removed if the rights
  holder objects. Runs (tested 24 Nov 2026).

**Code Breaker**: Boxedwine with Wine 6
- Author: Brian Raiter (1997), https://www.muppetlabs.com/~breadbox/software/windows.html
- Download: https://www.muppetlabs.com/~breadbox/pub/software/code.zip (the author's own server; the file has no
  version in its name, the SHA-256 in demos.json fixes it)
- File: `demos/win16/code.zip` (75,273 bytes, unchanged, with the source code)
- Licence: GPL-2.0 or later (`README.TXT` and `COPYING` in the ZIP)
- A Win16 program built with Microsoft C; it runs (unlike the Open Watcom programs below).

**Windows 3.x games from classicdosgames.com** (December 2026): Boxedwine with Wine 6. That site runs them in
Boxedwine too. Where the download is an installer, we take the site's own package for its online player
(`online/win16/<name>.zip`): the same files, already unpacked. Four of the original ZIP files are packed with
the old methods "implode" and "shrink" of PKZIP 1.x; our ZIP reader knows them (`site/js/zip-old.js`).

- **Lode Runner: The Legend Returns, demo 1.00** (Presage Software, Sierra On-Line, 1994), https://classicdosgames.com/game/Lode_Runner%3A_The_Legend_Returns.html
  - Download: https://classicdosgames.com/files/games/presage/lodedemo.zip, file `demos/win16/lodedemo.zip` (2,117,485 bytes, unchanged)
  - Licence: demo, no licence text in the files. The menu comes after about 50 seconds.
- **Hugo's Horrific Adventure 1.5, shareware** (David P. Gray, 1997), https://classicdosgames.com/game/Hugo's_Horrific_Adventure.html
  - Download: https://classicdosgames.com/online/win16/hugow15.zip, file `demos/win16/hugow15.zip` (572,626 bytes): the game as its installer
    `HWINUNR.EXE` unpacks it.
  - Licence: `LICENSE.TXT` of the original ZIP allows distribution when nothing is sold and "all files remain
    present and unaltered". The unpacked package is not the original ZIP: strictly read this is not covered.
- **Kye 2.0, shareware** (Colin Garbutt, 1992), https://classicdosgames.com/game/Kye.html
  - Download: https://classicdosgames.com/files/games/colingarbutt/kye2.zip, file `demos/win16/kye2.zip` (36,904 bytes, unchanged)
  - Licence: shareware, the fee goes to the charity Save the Children; no licence text in the files.
- **Bang! Bang! 1.00, shareware** (David B. Lutton II, 1990), https://classicdosgames.com/game/Bang!_Bang!.html
  - Download: https://classicdosgames.com/files/games/davidbluttonii/bangbang.zip, file `demos/win16/bangbang.zip` (35,495 bytes, unchanged)
  - Licence: "This program is distributed as shareware. It may be copied and distributed freely" (About box).
  - A game starts with *Game*, *New*; only then *Aim!* can be chosen.
- **Dare to Dream, shareware episode** (Cliff Bleszinski, Epic MegaGames, 1993), https://classicdosgames.com/game/Dare_to_Dream.html
  - Download: https://classicdosgames.com/files/games/epic/dare2drm.zip, file `demos/win16/dare2drm.zip` (760,703 bytes, unchanged)
  - Licence: `LICENSE.DOC` in the ZIP allows the distribution of the shareware episode.
- **Hyperoid 1.1** (Edward Hutchins, 1991), https://classicdosgames.com/game/Hyperoid.html
  - Download: https://classicdosgames.com/files/games/hutchins/hyperoid.zip, file `demos/win16/hyperoid.zip` (63,512 bytes, unchanged, with the source code)
  - Licence: GPL-1.0 or later (`READ.ME` and `COPYING.TXT` in the ZIP)
- **Microsoft Return of Arcade, trial version** (Microsoft, 1996; Pac-Man by Namco), https://classicdosgames.com/game/Microsoft_Return_of_Arcade.html
  - Download: https://classicdosgames.com/online/win16/roatrial.zip, file `demos/win16/roatrial.zip` (646,166 bytes): the first two levels of Pac-Man.
  - Licence: trial version, no licence text in the files.
- **3D Ultra Pinball, demo** (Dynamix, Sierra On-Line, 1995): a 32-bit program, listed under Windows (32 bit),
  https://classicdosgames.com/game/3D_Ultra_Pinball.html
  - Download: https://classicdosgames.com/files/games/sierra/pbdemo.exe (a self-unpacking ZIP), file `demos/windows/pbdemo.zip` (2,171,673 bytes, unchanged)
  - Licence: demo, no licence text about passing it on. The demo ends after five minutes.
- **Full Tilt! Pinball, Windows 95 demo 0.20** (Cinematronics, Maxis, 1995): the table "Space Cadet", 32 bit,
  https://classicdosgames.com/game/Full_Tilt!_Pinball.html
  - Download: https://classicdosgames.com/files/games/cinematronics/tilt95.zip; file `demos/windows/tilt95.zip` (3,223,314 bytes): the same files, the
    folder `FULLDEMO/` with the game moved to the top (`strip`). The installer and DirectX stay unused.
  - Licence: demo, no licence text in the files.
- **Yoda Stories, demo 1.00** (LucasArts, 1997), 32 bit, https://classicdosgames.com/game/Yoda_Stories.html
  - Download: https://classicdosgames.com/files/games/lucasarts/yodademo.exe (a self-unpacking ZIP), file `demos/windows/yodademo.zip` (3,282,625 bytes,
    unchanged)
  - Licence: demo, no licence text in the files.
  - At the start WavMix32 shows a few boxes about the sound device; Enter closes each.
- Lode Runner, Return of Arcade, 3D Ultra Pinball, Full Tilt! Pinball and Yoda Stories have no explicit licence, like Lemmings, Warcraft and
  Grand Theft Auto under DOS.

### DOS

**Keen Dreams 1.13 (shareware)**: js-dos
- Authors: id Software, published by Softdisk (1991/1992), https://classicdosgames.com/game/Keen_Dreams.html
- Download: https://classicdosgames.com/online/zip/keendr13.zip (the same 24 files as the original ZIP
  https://classicdosgames.com/files/games/id/keendr13.zip, but packed with Deflate instead of the old
  "Implode" method that RunThemAll cannot unpack)
- File: `demos/dos/keendr13.zip` (358,813 bytes), starts `START.EXE` (the game requires this menu)
- Licence: shareware, fully playable. `LICENSE.DOC` allows sharing as long as no files are added or removed.

**Star Wars: Dark Forces 0.163D (English shareware demo)**: js-dos
- Author: LucasArts (1994), https://classicdosgames.com/game/Star_Wars:_Dark_Forces.html
- Download: https://classicdosgames.com/online/zip/dforces1.zip, the version of the online player: demo plus the
  optional cut scenes and a ready sound setup `IMUSE.INI` (Sound Blaster 16). The original ZIP has no sound setup
  and stays silent.
- File: `demos/dos/dforces1.zip` (9,913,878 bytes), starts `DF.EXE`
- Licence: demo with one playable level. `README.TXT`: LucasArts allows copies and electronic distribution
  as long as no money is charged.

**Indiana Jones and the Fate of Atlantis (English demo)**: js-dos
- Author: LucasArts (1992), https://classicdosgames.com/game/Indiana_Jones_and_the_Fate_of_Atlantis.html
- Download: https://classicdosgames.com/online/zip/fatetdt.zip, the installed "Interactive Demonstration"
  (the original ZIP only contains a DOS installer)
- File: `demos/dos/fatetdt.zip` (659,362 bytes), starts `PLAYFATE.EXE s` (Sound Blaster; without the parameter the
  demo expects a Roland MT-32 and stays silent)
- Licence: demo. `READ.ME`: "You may freely copy and distribute this disk provided you do not alter or
  eliminate any copyright or trademark notices."

**Boppin' 1.1 (shareware episode)**: js-dos
- Authors: Accursed Toys (Jennifer Diane Reitz, Michael Lee Reitz), published by Apogee Software (1994),
  https://classicdosgames.com/game/Boppin%27.html
- Download: https://classicdosgames.com/files/games/accursed/1bop11.zip (Apogee installer)
- File: `demos/dos/boppin-sw11.zip`, stored in the repository under `demos/local/dos/`: installed once in DOSBox and
  set to Sound Blaster, origin see [local/README.md](local/README.md). Starts `BOPSW.EXE`.
- Licence: shareware. `VENDOR.DOC`: "Everyone can -- and is encouraged! -- to copy, upload and generally pass
  around this Program without charging for it."
- The full version is not included: classicdosgames calls it freeware, but its `LICENSE.DOC` forbids sharing
  without Apogee's permission, and the author's website mentions no release.

**Doom 1.9 (shareware)**: js-dos, multiplayer
- Author: id Software (1993), https://classicdosgames.com/game/Doom.html
- Download: https://classicdosgames.com/online/zip/doom19s.zip, the installed shareware of the online player
  (the original https://classicdosgames.com/files/games/id/doom19s.zip only contains the DEICE installer)
- File: `demos/dos/doom19s.zip` (2,357,553 bytes), starts `DOOM.EXE`
- Licence: shareware of id Software, free to share. The installed ZIP has no licence file; the licence is in
  the original package (LHA-packed, not checked yet).

**Heretic 1.2 (shareware)**: js-dos, multiplayer
- Authors: Raven Software, published by id Software (1994), https://classicdosgames.com/game/Heretic.html
- Download: https://classicdosgames.com/online/zip/htic_v12.zip (installed shareware)
- File: `demos/dos/htic_v12.zip` (2,794,877 bytes), starts `HERETIC.EXE`
- Licence: `LICENSE.DOC`: "ID grants to you the right to distribute, royalty free and by electronic means only,
  the Software; provided, however the Software must be so distributed only in compressed format." No money.

**Duke Nukem 3D 1.3D (shareware)**: js-dos, multiplayer
- Author: 3D Realms (Apogee Software, 1996), https://classicdosgames.com/game/Duke_Nukem_3D.html
- Download: https://classicdosgames.com/online/zip/3dduke13.zip (installed shareware)
- File: `demos/dos/3dduke13.zip` (5,691,448 bytes), starts `DUKE3D.EXE`
- Licence: `LICENSE.TXT`: individuals may give copies away without charge, and free WWW and FTP sites may offer the
  game for download, with all files unchanged and no copyright notices removed.

**Quake 1.06 (shareware)**: js-dos, multiplayer
- Author: id Software (1996), https://classicdosgames.com/game/Quake.html
- Download: https://classicdosgames.com/online/zip/quake106.zip (installed shareware, episode 1)
- File: `demos/dos/quake106.zip` (8,677,561 bytes), starts `QUAKE.EXE -nocdaudio`
- Licence: `SLICNSE.TXT`: providers may "distribute, free of charge, except normal access fees, and by electronic
  means only, the Software ... only in a compressed format", and end users may give away "the Software as a whole"
  free of charge, as long as the agreement comes with it. No money.
- Needs much more computing power than the other DOS games (a Pentium in 1996).

**Commander Keen 4: Secret of the Oracle 1.4 (shareware)**: js-dos
- Author: id Software, published by Apogee (1991), https://classicdosgames.com/game/Commander_Keen_in_Goodbye,_Galaxy!.html
- Download: https://classicdosgames.com/online/zip/4keen.zip
- File: `demos/dos/4keen.zip` (589,715 bytes), starts `KEEN4E.EXE`
- Licence: `VENDOR.DOC`: "Everyone can -- and is encouraged! -- to copy, upload and generally pass around this Program without
  charging for it"; only the shareware episode.

**Duke Nukem II 1.0 (shareware)**: js-dos
- Author: Apogee Software (1993), https://classicdosgames.com/game/Duke_Nukem_II.html
- Download: https://classicdosgames.com/online/zip/4duke.zip
- File: `demos/dos/4duke.zip` (1,017,810 bytes), starts `NUKEM2.EXE`
- Licence: `VENDOR.DOC`: "Everyone can -- and is encouraged! -- to copy, upload and generally pass around this Program without
  charging for it"; only the shareware episode.

**Lemmings (demo)**: js-dos
- Author: DMA Design, published by Psygnosis (1991), https://classicdosgames.com/game/Lemmings.html
- Download: https://classicdosgames.com/online/zip/lemmings.zip
- File: `demos/dos/lemmings.zip` (230,489 bytes), starts `VGALEMMI.EXE -v -o`
- Licence: none in the files. It is the demo that Psygnosis gave out before the game ("a demonstration version of the
  forthcoming game"); taken on the owner's decision, like SkiFree.
- Four levels, played with the mouse. F1 starts the game.

**Descent 1.4 (shareware)**: js-dos, multiplayer
- Author: Parallax Software, published by Interplay (1995), https://classicdosgames.com/game/Descent.html
- Download: https://classicdosgames.com/online/zip/desc14sw.zip
- File: `demos/dos/desc14sw.zip` (2,931,797 bytes), starts `DCNTSHR.EXE`
- Licence: `README.TXT`: "GIVE SHAREWARE DESCENT TO EVERYONE YOU KNOW! THIS GAME MAY BE FREELY DISTRIBUTED".
- At the first start it asks for a pilot name and the input device.
- Multiplayer (anarchy, up to 8): the game has no start option for it. Everybody opens *Multiplayer*; one picks
  *Start a network game* and accepts the setup, the others pick *Join a network game* and the game in the list;
  the first one presses Enter when all are in the list. Tested 7 Dec 2026 with two tabs over the local relay.

**Warcraft: Orcs & Humans (demo 1.12)**: js-dos
- Author: Blizzard Entertainment (1994), https://classicdosgames.com/game/Warcraft%3A_Orcs_%26_Humans.html
- Download: https://classicdosgames.com/online/zip/war1demo.zip
- File: `demos/dos/war1demo.zip` (1,425,877 bytes), starts `WAR.EXE`
- Licence: none in the files (the README is the one of the full game); taken on the owner's decision, like SkiFree.
- Played with the mouse; the menus also take the highlighted letters.
- Its *Network Game* (two players, IPX) connects over the relay, but is **not** marked as multiplayer: in 7 Dec 2026
  tests about every second start ended in "ERROR: demo failure 32" (or 37) and the DOS prompt on both sides. The demo
  picks map and races itself ("Purchase the retail version to set a custom map"), so players cannot avoid it.

**Warcraft II: Tides of Darkness 1.20 (shareware)**: js-dos, multiplayer
- Author: Blizzard Entertainment (1995), https://classicdosgames.com/game/Warcraft_II:_Tides_of_Darkness.html
- Download: https://classicdosgames.com/online/zip/war2demo.zip
- File: `demos/dos/war2demo.zip` (10,684,253 bytes), starts `WAR2.EXE`
- Licence: `VENDOR.TXT`: "Everyone can -- and is encouraged! -- to copy, upload and generally pass around this Program
  electronically WITHOUT CHARGING FOR IT"; only the shareware with its six scenarios.
- The menus only work with the mouse.
- Multiplayer (up to 8): the game has no start option for it. Everybody clicks *Multi Player Game*, *Ok*, *IPX network*,
  *Connect*; one clicks *Create Game*, the others pick it in the list, click *Join Game* and tick *Ready*; the
  first one clicks *Start Game*. Tested 7 Dec 2026 with two tabs over the local relay.

**Grand Theft Auto (demo, 8-bit colour)**: js-dos
- Author: DMA Design (1997), https://classicdosgames.com/game/Grand_Theft_Auto.html
- Download: https://classicdosgames.com/online/zip/gta8.zip
- File: `demos/dos/gta8.zip` (5,511,706 bytes), starts `GTADOS/DEMO8.EXE`
- Licence: none in the files. The README says the demo comes from "a magazine cover disk" or was "downloaded ... from the
  Internet"; taken on the owner's decision, like SkiFree.
- Liberty City, limited to about six minutes of play.

**Raptor: Call of the Shadows 1.2 (shareware)**: js-dos
- Author: Cygnus Studios, published by Apogee (1994), https://classicdosgames.com/game/Raptor:_Call_of_the_Shadows.html
- Download: https://classicdosgames.com/online/zip/1rap12.zip
- File: `demos/dos/1rap12.zip` (1,880,207 bytes), starts `RAP.EXE`
- Licence: `VENDOR.DOC`: "Everyone can -- and is encouraged! -- to copy, upload and generally pass around this Program without
  charging for it"; only the shareware episode.

**Tomb Raider (demo)**: js-dos
- Author: Core Design (1996), https://classicdosgames.com/game/Tomb_Raider.html
- Download: https://classicdosgames.com/online/zip/tombdemo.zip
- File: `demos/dos/tombdemo.zip` (2,090,926 bytes), starts `TOMB.EXE`
- Licence: `README.TXT`: "This demo is for distribution on the internet, and may be posted on the web, ftp sites,
  newsgroups, etc. Every file must be included and remain unaltered."
- A part of level 2, the City of Vilcabamba.

**The Incredible Machine (demo)**: js-dos
- Author: Dynamix, published by Sierra (1992), https://classicdosgames.com/game/The_Incredible_Machine.html
- Download: https://classicdosgames.com/online/zip/timdemo.zip
- File: `demos/dos/timdemo.zip` (328,596 bytes), starts `TIM.EXE`
- Licence: `TIM.TXT`: "Please pass this version along to your friends"; the title says "Please copy and give to your friends!".
- Played with the mouse.

**Multiplayer** (field `netplay`): in a room of the Multiplayer panel with two or more players, these demos start
the network setup of the game instead of the game, with the number of players in the room: Doom and Heretic
`IPXSETUP.EXE -nodes <n> -deathmatch`, Duke Nukem 3D `COMMIT.EXE` with a `COMMIT.DAT` written before
(`COMMTYPE = 3` = IPX network, `NUMPLAYERS = <n>`). The host starts first, the others follow. In Duke Nukem 3D one
player (COMMIT picks the "master", not always the room's host) chooses New Game → Start Game, the others see
"Waiting for master". Quake has one server: the host of the room starts
`QUAKE.EXE -listen <n> +deathmatch 1 +map e1m1`, the others `QUAKE.EXE +connect` (`guestArgs`), which looks for
a server on the IPX network and goes in (tested 6 Dec 2026, two browsers; a guest that finds no server gets the
normal title and can use Multiplayer → Join a Game → IPX). Descent and Warcraft II have no start option for a
network game: they are marked `multiplayer` without `netplay`, start normally with IPX, and the players set the game
up in its menus (see above). Tested 28 Nov 2026 with two browsers in one room (local relay): Doom and Heretic deathmatch
and Duke Nukem 3D reach the first level together. Two windows of one browser work too; two tabs do not (the hidden
tab is throttled and IPXSETUP never finds the other player).

All DOS demos run (tested 25 Nov 2026, the multiplayer demos 28 Nov 2026, the ten of 7 Dec 2026 on that day).

### Consoles and home computers

**T-Rex 64 1.0.2**: Commodore 64, EmulatorJS with VICE (`vice_x64sc`)
- Author: Maciej Małecki, https://github.com/maciejmalecki/trex64
- Download: https://github.com/maciejmalecki/trex64/releases/download/1.0.2/trex.zip
- File: `demos/c64/rex.d64` (174,848 bytes, taken from the ZIP)
- Licence: MIT, https://github.com/maciejmalecki/trex64/blob/master/LICENSE

**PADD WS 4.7.1**: Commodore 64, EmulatorJS with VICE (`vice_x64sc`), multiplayer
- Author: Schermobianco, https://github.com/Schermobianco/PaddWS
- Download: https://github.com/Schermobianco/PaddWS/releases/download/v4.7.1/paddws-4.7.1-c64.zip
- File: `demos/c64/paddws.crt` (492,544 bytes, `paddws-horizontal-pal.crt` from the ZIP, an EasyFlash cartridge)
- Licence: GPL-3.0-or-later, https://github.com/Schermobianco/PaddWS/blob/main/LICENSE, source: tag `v4.7.1`;
  fonts Press Start 2P (OFL) and Pong Score (CC0), listed in THIRD_PARTY.md in the ZIP
- Two players: joystick port 2 is the left player (the host), port 1 the right one (the guest). Joystick
  only: X (fire) opens the menu, the arrows move in it.

**Pink Wall 1.0.1**: Super Nintendo, EmulatorJS with Snes9x
- Authors: Luciano C. Siqueira and BrunoRNS (school capstone project, IFPR Campus Cascavel), https://github.com/LucianoCSiqueira/pinkwall
- Download: https://github.com/LucianoCSiqueira/pinkwall/releases/download/v1.0.1/PinkWall.sfc
- File: `demos/snes/pinkwall.sfc` (1,048,576 bytes, unchanged)
- Licence: GPL-3.0 (https://github.com/LucianoCSiqueira/pinkwall/blob/HEAD/LICENSE), source in the repository.
  The music `pollen8.it` comes from the PVSnesLib examples (MIT).
- Only the name and theme allude to Pink Floyd's album "The Wall"; no material from it is used. Accepted as an
  exception to rule 4 (decision of 25 Nov 2026) to have an SNES demo with sound.
- Runs with music (tested 25 Nov 2026).

**Horizontal Shooter 1.1**: Super Nintendo, EmulatorJS with Snes9x
- Author: Marcus Rowe (undisbeliever), https://github.com/undisbeliever/horizontal-shooter
- Download: https://github.com/undisbeliever/horizontal-shooter/releases/download/v1.1/horizontal-shooter-v1.1.zip
- File: `demos/snes/horizontal-shooter.sfc` (131,072 bytes, taken from the ZIP)
- Licence: code MIT (https://github.com/undisbeliever/horizontal-shooter/blob/master/LICENSE), graphics CC0 (README)
- Runs (tested 25 Nov 2026). Controls: D-pad and B, on the keyboard arrow keys and X.
- **Has no sound**: the ROM never talks to the SNES sound chip (checked), so the title says "no sound".

**Kit's Rooftop Run (OpenSNES 0.56.0)**: Super Nintendo, EmulatorJS with Snes9x
- Authors: the OpenSNES contributors, https://github.com/k0b3n4irb/opensnes (the example game of the library)
- Download: https://github.com/k0b3n4irb/opensnes/releases/download/v0.56.0/opensnes-examples_v0.56.0.zip
- File: `demos/snes/rooftop_run.sfc` (262,144 bytes, `examples/bin/rooftop_run.sfc` from the ZIP)
- Licence: code MIT (https://github.com/k0b3n4irb/opensnes/blob/main/LICENSE); pictures, music and the jump
  sound CC0 (ATTRIBUTION.md in the repository; the pictures were made with PixelLab for OpenSNES)

**BOT MANAGER: A Developer's Life 1.1**: Super Nintendo, EmulatorJS with Snes9x
- Author: waterys419, https://github.com/waterys419/bot-manager
- Download: https://github.com/waterys419/bot-manager/releases/download/v1.1/bot-manager.sfc
- File: `demos/snes/bot-manager.sfc` (524,288 bytes, unchanged)
- Licence: MIT for code, pictures and music, https://github.com/waterys419/bot-manager/blob/main/LICENSE
- No SNES game for two players at the same time with a free licence and a fixed download was found (see
  "Checked but not included": Unarmed would be one).

**Nova the Squirrel 1.0.6a**: NES, EmulatorJS with FCEUmm
- Author: NovaSquirrel, https://github.com/NovaSquirrel/NovaTheSquirrel
- Download: https://github.com/NovaSquirrel/NovaTheSquirrel/releases/download/v1.0.6a/nova.nes
- File: `demos/nes/nova.nes` (262,160 bytes, unchanged)
- Licence: GPL-3.0, https://github.com/NovaSquirrel/NovaTheSquirrel/blob/master/LICENSE.txt, source: tag `v1.0.6a`

**Thwaite 0.04**: NES, EmulatorJS with FCEUmm, multiplayer
- Author: Damian Yerrick (pinobatch), https://github.com/pinobatch/thwaite-nes
- Download: https://github.com/pinobatch/thwaite-nes/releases/download/v0.04/thwaite.nes
- File: `demos/nes/thwaite.nes` (24,592 bytes, unchanged)
- Licence: GPL-3.0, https://github.com/pinobatch/thwaite-nes/blob/master/LICENSE.txt, source: tag `v0.04`
- Two players at the same time (each with a crosshair); in a room the guest is player 2. Title: Down to
  "2 Players", Enter.

**Double Action Blaster Guys v2**: NES, EmulatorJS with FCEUmm, multiplayer
- Author: NovaSquirrel, https://github.com/NovaSquirrel/DABG
- Download: https://github.com/NovaSquirrel/DABG/releases/download/v2/dabg.nes
- File: `demos/nes/dabg.nes` (32,784 bytes, unchanged)
- Licence: zlib, https://github.com/NovaSquirrel/DABG/blob/master/LICENSE.txt
- Player 2 joins a running level with A+B (keyboard Z+X); the menus answer both controllers.

**RHDE: Furniture Fight 0.07**: NES, EmulatorJS with FCEUmm, multiplayer
- Authors: Damian Yerrick and NovaSquirrel, https://github.com/pinobatch/rhde-nes
- Download: https://github.com/pinobatch/rhde-nes/releases/download/v0.07/rhde.nes
- File: `demos/nes/rhde.nes` (32,784 bytes, unchanged)
- Licence: GNU All-Permissive, https://github.com/pinobatch/rhde-nes/blob/master/LICENSE.txt
- A game for two players; each picks a race, then both build and fight.

**Witch n' Wiz 1.0.0 (NESdev competition version)**: NES, EmulatorJS with FCEUmm
- Author: Matt Hughson, https://github.com/mhughson/mbh-A53-witchnwiz
- Download: https://github.com/mhughson/mbh-A53-witchnwiz/releases/download/v1.0.0-nesdevcompo/witchnwiz_2021_02_22_nes_dev_v_1_0_0.nes
- File: `demos/nes/witchnwiz.nes` (65,552 bytes, unchanged)
- Licence: MIT, https://github.com/mhughson/mbh-A53-witchnwiz/blob/master/LICENSE
- Puzzle platformer, 2nd place in the NESdev competition 2020/21. Start on the title opens the menu; the cursor is on *Continue*, *New Game* is above it.

**Twin Dragons alpha 1.0**: NES, EmulatorJS with FCEUmm
- Author: Garydos, https://github.com/Garydos/twin-dragons-nes
- Download: https://github.com/Garydos/twin-dragons-nes/releases/download/alpha-v1.0/twin_dragons.nes
- File: `demos/nes/twin_dragons.nes` (40,976 bytes, unchanged)
- Licence: zlib, https://github.com/Garydos/twin-dragons-nes/blob/master/LICENSE
- An early version from 2019 with a few levels.

**µCity 1.3**: Game Boy Color, EmulatorJS with Gambatte
- Author: Antonio Niño Díaz, https://github.com/AntonioND/ucity
- Download: https://github.com/AntonioND/ucity/releases/download/v1.3/ucity.gbc
- File: `demos/gb/ucity.gbc` (131,072 bytes, unchanged)
- Licence: GPL-3.0, https://github.com/AntonioND/ucity/blob/master/gpl-3.0.txt, source: tag `v1.3`

**Libbet and the Magic Floor 0.08**: Game Boy, EmulatorJS with Gambatte
- Author: Damian Yerrick (pinobatch), https://github.com/pinobatch/libbet; a port of Martin Korth's game Magic Floor
- Download: https://github.com/pinobatch/libbet/releases/download/v0.08/libbet.gb
- File: `demos/gb/libbet.gb` (32,768 bytes, unchanged)
- Licence: zlib, https://github.com/pinobatch/libbet/blob/master/LICENSE

**Geometrix 1.0.0**: Game Boy Color, EmulatorJS with Gambatte
- Author: Antonio Niño Díaz, https://github.com/AntonioND/geometrix
- Download: https://github.com/AntonioND/geometrix/raw/v1.0.0/geometrix.gbc (the ROM in the repository at tag
  `v1.0.0`; the project has no release files)
- File: `demos/gb/geometrix.gbc` (32,768 bytes, unchanged)
- Licence: GPL-3.0, https://github.com/AntonioND/geometrix/blob/v1.0.0/gpl-3.0.txt, source: tag `v1.0.0`

**Big2Small 1.0.0**: Game Boy, EmulatorJS with Gambatte
- Author: Matthew D. Steele, https://github.com/mdsteele/big2small
- Download: https://github.com/mdsteele/big2small/releases/download/v1.0.0/big2small.gb
- File: `demos/gb/big2small.gb` (65,536 bytes, unchanged)
- Licence: GPL-3.0, https://github.com/mdsteele/big2small/blob/master/LICENSE, source: tag `v1.0.0`

## Checked but not included

| Candidate | System | Licence | Reason |
|---|---|---|---|
| [Plouf! 1.1](https://agateau.com/projects/plouf/) (Aurélien Gâteau) | Amiga | GPL-3.0 | does not start with the free AROS Kickstart (AMOS program needs the real one) |
| [Lupengo](https://lupengo.sourceforge.net/lupamiga.php.html) (Carlo Borreo) | Amiga | GPL | does not start with AROS (blue screen) |
| [Blocky Skies 0.73](http://alpine9000.github.io/blockyskies/) (alpine9000) | Amiga | code BSD-2, music CC-BY 4.0, **graphics "All rights reserved"**, one sound CC-BY-NC 3.0 ([LEGAL](http://alpine9000.github.io/blockyskies/LEGAL.html)) | runs fine with AROS, but sharing the graphics is not allowed; only with the author's permission |
| [Indiana Jones and his Desktop Adventures, preview](https://classicdosgames.com/game/Indiana_Jones_and_his_Desktop_Adventures.html) (LucasArts) | Windows 3.x | demo, no explicit licence | stays at "Loading Game Data" in Boxedwine with Wine 6 (waited three minutes) |
| [Full Tilt! 2 Pinball, Windows 3.1 demo](https://classicdosgames.com/game/Full_Tilt!_2_Pinball.html) (Maxis) | Windows 3.x | demo, no explicit licence | stays at its loading picture in Boxedwine with Wine 6; like Indiana Jones it uses `WAVEMIX.DLL` |
| Civilization II demo (MicroProse) | Windows 3.x | demo | no fixed download found (December 2026) |
| [Sonic CD, preview 1.0](https://classicdosgames.com/game/Sonic_CD.html) (Sega) | Windows 95 | demo, no explicit licence | needs 256 colours (`bpp: 8`) and its DLLs from `RDX/` next to the game; then the title has wrong colours and the game ends after Enter (Wine 6) |
| Windows 95 demos that are installers: [Worms 2](https://classicdosgames.com/game/Worms_2.html), [Jazz Jackrabbit 2](https://classicdosgames.com/game/Jazz_Jackrabbit_2.html), [SimCity 2000](https://classicdosgames.com/game/SimCity_2000.html), [Earthworm Jim](https://classicdosgames.com/game/Earthworm_Jim.html), [Claw](https://classicdosgames.com/game/Claw.html) | Windows 95 | demos and shareware | the download is an installer (InstallShield or its own format), not the game; `npm run fetch` cannot unpack it. Not tried further |
| [Famidash](https://github.com/tfdsoft/famidash) (tfdsoft) | NES | MIT | fan game of another brand (Geometry Dash) |
| [8 bit island](https://gpowerf.itch.io/8-bit-island) (gpowerf) | C64 | MIT (per itch.io) | only on itch.io, no fixed download link |
| [Galactor](https://drludos.itch.io/galactor) (Dr. Ludos) | NES | code MIT, graphics/sound CC-BY | only on itch.io |
| [Sprilo](https://cmrn.itch.io/sprilo) (cmrn) | NES | MIT | only on itch.io |
| [Jump N Bump, Amiga port](https://earok.itch.io/jump-n-bump) (earok) | Amiga | GPL-3.0 | only on itch.io |
| [Calculator 2.0 / 1.0](https://github.com/siciliajuan/win31-calc-unified/releases) (Juan Sicilia) | Windows 3.x | MIT | crashes in Boxedwine at start ("Unhandled page fault on read access to FFFFFFFF"), also its `SETUP.EXE`; built with Open Watcom, cause unknown |
| [Tobu Tobu Girl](https://github.com/SimonLarsen/tobutobugirl) (Simon Larsen) | Game Boy | code MIT, graphics CC-BY | no GitHub release with a ROM |
| [Unarmed](https://github.com/stuij/unarmed) (stuij) | Super Nintendo | GPL-3.0, assets CC0/CC-BY | 2–4 players at the same time, but the ROM is only on itch.io (no release file on GitHub); the author could be asked to attach it |
| River City Quest | Super Nintendo | code MIT, **game content "All rights reserved"** | no permission to share the content |
| Garden Wars, Super Bug Hunters, Sure Instinct | Super Nintendo | no licence or no source | only on itch.io |
| [Snake64](https://github.com/chrhe1234/snake64) (chrhe) | C64 | MIT | the menu needs F1/F3, and keys of the C64 keyboard do not reach VICE in EmulatorJS (see docs/specification.md, open points) |
| [The Uni Games](https://github.com/ricardoquesada/c64-the-uni-games) (Ricardo Quesada) | C64 | Apache-2.0 | a race starts with Space (C64 keyboard, see above); not finished |
| [TinyBubbles](https://github.com/SPixs/TinyBubbles) (SPixs) | C64 | GPL-3.0 | shows wrong characters instead of its graphics in VICE (EmulatorJS) |
| [C-Dogs SDL 2.5](https://github.com/cxong/cdogs-sdl) (Cong Xu) | Windows | GPL-2.0, data CC-BY/CC0/CC-BY-SA | runs with Wine 11, but its campaigns include tributes named after other brands ("Doom", "Wolfenstein"), and some old sounds were sampled from films (doc/README_DATA.md) |
| [Super Tilt Bro](https://github.com/sgadrat/super-tilt-bro) (sgadrat) | NES | WTFPL | a fighting game for two; the ROM is only on itch.io (no release file on GitHub), and the full version needs the "Rainbow" mapper that FCEUmm does not have |
| [Teeworlds 0.7.5](https://github.com/teeworlds/teeworlds) | Windows | zlib, data CC-BY-SA | not tried: OpenGL 1.x with quads and 3D textures, unknown in Boxedwine's WebGL |
| [Space Rescue Squad](https://github.com/undisbeliever/space-rescue-squad) (undisbeliever) | Super Nintendo | code zlib, **graphics only for this game** | no permission to share the graphics |
| [BomberWorld](https://github.com/1r3n33/bomberworld) (1r3n33) | Super Nintendo | no licence | no licence |
| SNES games of [retrobrews/snes-games](https://github.com/retrobrews/snes-games) | Super Nintendo | various | approved for distribution in that collection only |

Open questions:
- **Win16 programs built with Open Watcom** (Calculator, a self-compiled WineMine) crash in Boxedwine at start;
  Castle of the Winds (other compiler) runs.
- **Amiga demo** still missing. Blocky Skies would work technically but needs the author's permission.

## Format of `demos.json`

| Field | Meaning |
|---|---|
| `id` | unique name |
| `title`, `platform`, `emulator`, `description` | shown on the start page (one tile per `platform`, in file order; the demos of a tile by `title`) |
| `multiplayer` | optional: `true` for a game several players can play together in a room: badge *Multiplayer*, the others in the room are asked to join |
| `author`, `homepage`, `license` | credits shown in the demo info |
| `url` | download from the original release |
| `sha256` | SHA-256 of the file at `url` (also in each `add` entry); the fetch script stops if it differs |
| `local` | instead of `url`: a file under `demos/local/` (see [local/README.md](local/README.md)) |
| `entry` | optional: file inside a ZIP to take |
| `strip` | optional: folder at the start of the paths in the ZIP to remove |
| `add` | optional: more files from other downloads to put into the ZIP (`url`, `sha256`, `entry`, `path`) |
| `wine` | optional: Wine version the demo needs (`wine6` or `wine11`) |
| `args` | optional: command line arguments for the program, e.g. the sound card of a DOS game |
| `netplay` | optional, DOS: in a multiplayer room with 2+ players start `start` with `args` instead, after the DOS commands in `prelude`; `{players}` becomes the number of players; `guestArgs`: other arguments for everybody but the host of the room (a game with one server) |
| `cycles` | optional: fixed DOSBox speed (cycles) |
| `bpp` | optional, Windows: colour depth the program needs (8 or 16 instead of 32) |
| `pad` | optional, DOS and Windows: keys of gamepad buttons that differ from the defaults, e.g. `{ "b": "KeyA" }` (buttons `up`, `down`, `left`, `right`, `a`, `b`, `x`, `y`, `select`, `start`; key ids of `site/js/keys.js`) |
| `memory` | optional: RAM in MB for v86 |
| `chunk` | optional: split a large disk image into zstd-compressed parts of this size, loaded on demand by v86 |
| `note` | optional: note on the origin |
| `file` | path under `site/demos/` |
| `start` | program or game file to start |
| `system` | optional: system from `site/js/systems.js`, e.g. an EmulatorJS system or `pc` for v86 |
