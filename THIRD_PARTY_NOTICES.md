# Third-party components

RunThemAll is an aggregator: these components are **not** part of this repository. They are downloaded
by `scripts/fetch-runtimes.mjs` and published together with the website.

- The emulators (Boxedwine, js-dos, EmulatorJS, v86 with SeaBIOS) have their licence text and their
  source archives published next to them on the site (`*/LICENSE-*.txt`, `*/source/`).
- The Wine file systems of Boxedwine, the EmulatorJS cores and the demos are published without a
  copy of their source code. For each GPL or LGPL part, the exact upstream source of the published
  version is linked below.

## BlindSwitchClient 1.7.0

- Project: https://github.com/Ralf1108/BlindSwitchClient (by the author of RunThemAll)
- Licence: MIT (`site/js/blindswitch/LICENSE`)
- The exception to the list above: `connect.js`, `relay.js`, `direct.js`, `secure.js` and `ethernet.js` are kept in this repository,
  unchanged, in `site/js/blindswitch/`.

## Boxedwine (master 0fa70a84, file systems of 26R1.0)

- Project: https://github.com/danoon2/Boxedwine
- Licence: GNU General Public License v2.0 (`boxedwine/LICENSE-GPL-2.0.txt`)
- Emulator (`boxedwine.js`, `boxedwine.wasm`): built by RunThemAll from the source of
  commit 0fa70a84 of the master branch with small changes to its clock (`PATCHES` in
  `scripts/build-boxedwine.mjs`, also in `boxedwine/source/RunThemAll-changes.txt`). `boxedwine.js` is changed
  in a few places (screen size, pause of the threads, clock, see `boxedwine/README-boxedwine.txt`).
- Used unchanged: the file system with Wine 6.0 from the official release `Boxedwine26R1Web.zip`,
  and the web file system with Wine 11.0 (version 50) from https://boxedwine.org/v2/50/TinyCore15Wine11.0-web.zip
- Added: `boxedwine/wine6/win16-extras.zip` with Wine 6.0 modules missing from the web file system
  (16-bit modules such as WinG, toolhelp, ole2, plus `winhttp` and `jsproxy` for OpenTTD).
  Taken unchanged from the full Boxedwine file system https://boxedwine.org/v2/2/TinyCore15Wine6.0.zip
  (Wine, LGPL-2.1+).
- Source code: `boxedwine/source/Boxedwine-0fa70a84-source.tar.gz` (emulator, also
  https://github.com/danoon2/Boxedwine/tree/0fa70a84992fb5bf638f05eaf889e0b465282d90) and
  `boxedwine/source/Boxedwine-26R1.0-source.tar.gz` (release)

The file system archives contain Wine (LGPL-2.1 or later) and parts of Tiny Core Linux 15 (GPL); their
licences are in the archives or with the upstream projects. Their source code is not published on this
site; it is here:

- Wine 6.0 (file system in `Boxedwine26R1Web.zip` and `win16-extras.zip`):
  https://dl.winehq.org/wine/source/6.0/wine-6.0.tar.xz
- Wine 11.0 (web file system v50): https://dl.winehq.org/wine/source/11.0/wine-11.0.tar.xz
- How Boxedwine builds these file systems from Wine: `tools/buildWine` in the Boxedwine source
  archives above (https://github.com/danoon2/Boxedwine/tree/0fa70a84992fb5bf638f05eaf889e0b465282d90/tools/buildWine)
- Tiny Core Linux 15: http://tinycorelinux.net/15.x/x86/release/src/ (the server has no https)

## js-dos 8.5.4 with emulators 8.5.3 (DOSBox)

- Projects: https://github.com/caiiiycuk/js-dos, https://github.com/caiiiycuk/emulators,
  https://github.com/js-dos/dosbox
- Licence: GNU General Public License v2.0 (`jsdos/LICENSE-GPL-2.0.txt`)
- Used: unchanged files from the npm package `js-dos@8.5.4`
- Source code: `jsdos/source/`: js-dos `v8.5.4`, emulators `v8.5.3` and the DOSBox fork used by
  emulators 8.5.3 (commit `528578d`)
- All files are served by this site; nothing is loaded from the js-dos CDN. js-dos local storage is off.

## EmulatorJS (newest stable version, currently 4.2.3) with libretro cores

- Project: https://github.com/EmulatorJS/EmulatorJS, https://emulatorjs.org
- Licence: GNU General Public License v3.0 (`emulatorjs/LICENSE-GPL-3.0.txt`)
- Used: unchanged npm package `@emulatorjs/emulatorjs` (folder `data/`, npm tag `latest`) and one core
  package `@emulatorjs/core-<name>` per system in the same version. If a core has no package in that
  version, its newest version is used and the fetch script prints a warning; `emulatorjs/cores.html`
  shows the version of every core.
- The npm package only has unminified sources; they are joined unchanged into `emulator.min.js`
  (same order as in `loader.js`), `emulator.css` is copied as `emulator.min.css`.
- Source code: `emulatorjs/source/EmulatorJS-<version>-source.tar.gz`
- Cores: every core file (`*.data`) contains its own licence text. `emulatorjs/cores.html` lists all cores
  with version, source repository and licence file; their source code is in those repositories (not
  published on this site). **Some cores do not allow commercial use**, e.g.
  Snes9x, Genesis Plus GX, PicoDrive, FBNeo and MAME 2003-Plus.
- BIOS: RunThemAll ships no BIOS files. Some cores include free replacements (AROS Kickstart in PUAE,
  HLE BIOS in mGBA, melonDS, PCSX ReARMed, Yabause; VICE, Fuse and Caprice32 bring their own ROMs).
- Network: EmulatorJS requests `https://cdn.emulatorjs.org/stable/data/version.json` at start to hint at
  new versions (no user data). All emulator files come from this site; netplay is hidden.

## v86 0.5.494 with SeaBIOS 1.16.2

- Project: https://github.com/copy/v86, https://copy.sh/v86/
- Licence: BSD-2-Clause (v86, `v86/LICENSE-BSD-2-Clause.txt`), GNU Lesser General Public License v3.0
  (SeaBIOS, `v86/bios/LICENSE-LGPL-3.0.txt`)
- Used: unchanged files from the npm package `v86@0.5.494` (`libv86.mjs`, `v86.wasm`) and the BIOS images
  `seabios.bin` and `vgabios.bin` from the `bios/` folder of the same v86 commit (`3d290f2`)
- Source code: `v86/source/`: v86 (commit `3d290f2`) and SeaBIOS `rel-1.16.2`

## Demo programs

Downloaded from their original releases and published under `demos/`. Full list with download links,
versions, licence texts and the games that were checked but not included: [demos/README.md](demos/README.md).

| Demo | Author | Licence | Source |
|---|---|---|---|
| SkiFree 1.04 | Chris Pirih | no explicit licence; offered for free by the author | example in the Boxedwine web release 26R1.0 |
| OpenTTD 15.3 with OpenGFX 8.0 | OpenTTD team | GPL-2.0 | openttd.org |
| Blobby Volley 2 1.1.1 | Blobby Volley team | GPL-2.0 | sourceforge.net/projects/blobby |
| Castle of the Winds 1.1A | Rick Saada (SaadaSoft) | no explicit licence; released as freeware by the author | classicdosgames.com |
| Code Breaker | Brian Raiter | GPL-2.0 or later (source in the ZIP) | muppetlabs.com/~breadbox |
| 3D Ultra Pinball, demo | Dynamix / Sierra On-Line | demo, no explicit licence; made to be passed on | classicdosgames.com |
| Full Tilt! Pinball, Windows 95 demo 0.20 ("Space Cadet") | Cinematronics / Maxis | demo, no explicit licence; made to be passed on | classicdosgames.com |
| Yoda Stories, demo 1.00 | LucasArts | demo, no explicit licence; made to be passed on | classicdosgames.com |
| Lode Runner: The Legend Returns, demo 1.00 | Presage Software / Sierra On-Line | demo, no explicit licence; made to be passed on | classicdosgames.com |
| Hugo's Horrific Adventure 1.5, shareware | David P. Gray | shareware; distribution allowed when nothing is sold (`LICENSE.TXT`) | classicdosgames.com |
| Kye 2.0, shareware | Colin Garbutt | shareware for the charity Save the Children, no explicit licence | classicdosgames.com |
| Bang! Bang! 1.00, shareware | David B. Lutton II | shareware; "may be copied and distributed freely" (text in the program) | classicdosgames.com |
| Dare to Dream, shareware episode | Cliff Bleszinski / Epic MegaGames | shareware; distribution allowed (`LICENSE.DOC`) | classicdosgames.com |
| Hyperoid 1.1 | Edward Hutchins | GPL-1.0 or later (source in the ZIP) | classicdosgames.com |
| Microsoft Return of Arcade, trial version | Microsoft, Pac-Man by Namco | trial version, no explicit licence; made to be passed on | classicdosgames.com |
| Tiny Core Linux 17.1 | Tiny Core team | GPL-2.0 | tinycorelinux.net |
| KolibriOS 0.7.7.0+8930 | KolibriOS team | GPL-2.0 | kolibrios.org (file in the repository, see demos/local/README.md) |
| Keen Dreams 1.13 | id Software / Softdisk | shareware, free to share | classicdosgames.com |
| Star Wars: Dark Forces (demo) | LucasArts | demo, free distribution allowed | classicdosgames.com |
| Indiana Jones and the Fate of Atlantis (demo) | LucasArts | demo, free distribution allowed | classicdosgames.com |
| Boppin' 1.1 (shareware episode) | Accursed Toys / Apogee | shareware, sharing without charge allowed (VENDOR.DOC) | classicdosgames.com, preinstalled in demos/local |
| Doom 1.9 (shareware) | id Software | shareware, free to share | classicdosgames.com |
| Heretic 1.2 (shareware) | Raven Software / id Software | shareware, electronic distribution allowed (LICENSE.DOC) | classicdosgames.com |
| Duke Nukem 3D 1.3D (shareware) | 3D Realms / Apogee | shareware, free sharing and free download sites allowed (LICENSE.TXT) | classicdosgames.com |
| Quake 1.06 (shareware) | id Software | shareware, free sharing by electronic means allowed, no money (SLICNSE.TXT) | classicdosgames.com |
| Commander Keen 4: Secret of the Oracle 1.4 (shareware episode) | id Software / Apogee | shareware, sharing without charge allowed (VENDOR.DOC) | classicdosgames.com |
| Duke Nukem II 1.0 (shareware episode) | Apogee Software | shareware, sharing without charge allowed (VENDOR.DOC) | classicdosgames.com |
| Lemmings (demo, four levels) | DMA Design / Psygnosis | demo, made to be passed on; no licence text in the files | classicdosgames.com |
| Descent 1.4 (shareware) | Parallax Software / Interplay | shareware, "may be freely distributed" (README.TXT) | classicdosgames.com |
| Warcraft: Orcs & Humans (demo 1.12) | Blizzard Entertainment | demo, made to be passed on; no licence text in the files | classicdosgames.com |
| Warcraft II: Tides of Darkness 1.20 (shareware) | Blizzard Entertainment | shareware, sharing by electronic means without charge allowed (VENDOR.TXT) | classicdosgames.com |
| Grand Theft Auto (demo, 8-bit colour) | DMA Design | demo, made for download and magazine cover disks; no licence text in the files | classicdosgames.com |
| Raptor: Call of the Shadows 1.2 (shareware episode) | Cygnus Studios / Apogee | shareware, sharing without charge allowed (VENDOR.DOC) | classicdosgames.com |
| Tomb Raider (demo, City of Vilcabamba) | Core Design | demo, "for distribution on the internet", all files unchanged (README.TXT) | classicdosgames.com |
| The Incredible Machine (demo) | Dynamix / Sierra | demo, "Please pass this version along to your friends" (TIM.TXT) | classicdosgames.com |
| ReactOS 0.4.15 (live CD) | ReactOS project | GPL-2.0 | github.com/reactos/reactos |
| T-Rex 64 1.0.2 | Maciej Małecki | MIT | github.com/maciejmalecki/trex64 |
| PADD WS 4.7.1 | Schermobianco | GPL-3.0-or-later (source in the linked repository); fonts OFL and CC0 | github.com/Schermobianco/PaddWS |
| Pink Wall 1.0.1 | Luciano C. Siqueira, BrunoRNS | GPL-3.0 (source in the linked repository) | github.com/LucianoCSiqueira/pinkwall |
| Horizontal Shooter 1.1 | Marcus Rowe (undisbeliever) | MIT (code), CC0 (graphics) | github.com/undisbeliever/horizontal-shooter |
| Kit's Rooftop Run (OpenSNES 0.56.0) | OpenSNES contributors | MIT (code), CC0 (pictures, music, sound) | github.com/k0b3n4irb/opensnes |
| BOT MANAGER: A Developer's Life 1.1 | waterys419 | MIT | github.com/waterys419/bot-manager |
| Nova the Squirrel 1.0.6a | NovaSquirrel | GPL-3.0 (source in the linked repository) | github.com/NovaSquirrel/NovaTheSquirrel |
| µCity 1.3 | Antonio Niño Díaz | GPL-3.0 (source in the linked repository) | github.com/AntonioND/ucity |
| Thwaite 0.04 | Damian Yerrick | GPL-3.0 (source in the linked repository) | github.com/pinobatch/thwaite-nes |
| Double Action Blaster Guys v2 | NovaSquirrel | zlib | github.com/NovaSquirrel/DABG |
| RHDE: Furniture Fight 0.07 | Damian Yerrick, NovaSquirrel | GNU All-Permissive | github.com/pinobatch/rhde-nes |
| Witch n' Wiz 1.0.0 (NESdev competition version) | Matt Hughson | MIT | github.com/mhughson/mbh-A53-witchnwiz |
| Twin Dragons alpha 1.0 | Garydos | zlib | github.com/Garydos/twin-dragons-nes |
| Libbet and the Magic Floor 0.08 | Damian Yerrick | zlib | github.com/pinobatch/libbet |
| Geometrix 1.0.0 | Antonio Niño Díaz | GPL-3.0 (source in the linked repository) | github.com/AntonioND/geometrix |
| Big2Small 1.0.0 | Matthew D. Steele | GPL-3.0 (source in the linked repository) | github.com/mdsteele/big2small |

The demos are published without a copy of their source code. Source code of the exact published
versions of the GPL demos:

| Demo | Licence | Source code |
|---|---|---|
| OpenTTD 15.3 | GPL-2.0 | https://cdn.openttd.org/openttd-releases/15.3/openttd-15.3-source.tar.xz |
| OpenGFX 8.0 (in the OpenTTD demo) | GPL-2.0 | https://github.com/OpenTTD/OpenGFX/archive/refs/tags/8.0.tar.gz |
| Blobby Volley 2 1.1.1 | GPL-2.0 | https://github.com/danielknobe/blobbyvolley2/archive/refs/tags/v1.1.1.tar.gz |
| Code Breaker | GPL-2.0 | inside the published ZIP (`demos/win16/code.zip`) |
| Hyperoid 1.1 | GPL-1.0 or later | inside the published ZIP (`demos/win16/hyperoid.zip`) |
| Tiny Core Linux 17.1 | GPL-2.0 | http://tinycorelinux.net/17.x/x86/release/src/ (the server has no https) |
| KolibriOS 0.7.7.0+8930 | GPL-2.0 | https://git.kolibrios.org/KolibriOS/kolibrios, commit `d50642c` |
| ReactOS 0.4.15 | GPL-2.0 | https://github.com/reactos/reactos/archive/refs/tags/0.4.15-release.tar.gz |
| Pink Wall 1.0.1 | GPL-3.0 | https://github.com/LucianoCSiqueira/pinkwall/archive/refs/tags/v1.0.1.tar.gz |
| Nova the Squirrel 1.0.6a | GPL-3.0 | https://github.com/NovaSquirrel/NovaTheSquirrel/archive/refs/tags/v1.0.6a.tar.gz |
| µCity 1.3 | GPL-3.0 | https://github.com/AntonioND/ucity/archive/refs/tags/v1.3.tar.gz |
| Thwaite 0.04 | GPL-3.0 | https://github.com/pinobatch/thwaite-nes/archive/refs/tags/v0.04.tar.gz |
| PADD WS 4.7.1 | GPL-3.0 | https://github.com/Schermobianco/PaddWS/archive/refs/tags/v4.7.1.tar.gz |
| Geometrix 1.0.0 | GPL-3.0 | https://github.com/AntonioND/geometrix/archive/refs/tags/v1.0.0.tar.gz |
| Big2Small 1.0.0 | GPL-3.0 | https://github.com/mdsteele/big2small/archive/refs/tags/v1.0.0.tar.gz |

## Demo pictures (`demos/pictures/`)

The small pictures in the demo list: box covers of the old commercial games, logos and icons of the
programs and operating systems, and title screens. Source and licence of each picture:
[demos/pictures/README.md](demos/pictures/README.md). The covers, the SkiFree icon and the Nova the
Squirrel picture belong to their publishers or authors; they are shown small, only to name the game.
RunThemAll is not affiliated with them.

## Platform logos (`site/img/platforms/`)

The logos on the demo tiles only show which platform a demo belongs to. The trademarks belong to their
owners (Microsoft, Commodore, Nintendo, Sega, Sony, Atari, NEC, Bandai, SNK and others); RunThemAll is not
affiliated with them. Logos without a free licence (marked "fair use" on Wikipedia, or non-commercial icon sets)
are not used.

| File | Shows | Licence | Source |
|---|---|---|---|
| windows.svg | Windows flag (2002–2012, coloured) | public domain (simple shapes), trademark of Microsoft | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Unofficial_Windows_logo_variant_-_2002%E2%80%932012_(Multicolored).svg) |
| windows3.svg | Windows logo from 1992 | public domain (simple shapes), trademark of Microsoft | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Windows_logo_-_1992.svg) |
| dos.svg | MS-DOS logo | MIT, [Devicon](https://github.com/devicons/devicon) (konpa) | via [Iconify](https://icon-sets.iconify.design/devicon/msdos/) |
| commodore.svg | Commodore emblem, coloured | CC0, shape from [Simple Icons](https://simpleicons.org/?q=commodore) | colours added by us |
| snes.svg | Super Famicom button emblem | public domain (PD-textlogo), trademark of Nintendo | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Super_Famicom_logo.svg) |
| nes.svg | NES logo | public domain (PD-textlogo), trademark of Nintendo | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:NES_logo.svg) |
| gameboy.svg | Game Boy logo | public domain (PD-textlogo), trademark of Nintendo | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Nintendo_Game_Boy_Logo.svg) |
| cd.svg | CD | Apache-2.0, [Noto Emoji](https://github.com/googlefonts/noto-emoji) (Google) | via [Iconify](https://icon-sets.iconify.design/noto/optical-disk/) |
| amiga.svg | Amiga Boing Ball | ISC, John Gardner ([file-icons](https://github.com/file-icons/icons)) | via [Iconify](https://icon-sets.iconify.design/file-icons/amigaos/) |
| zxspectrum.svg | Sinclair ZX Spectrum logo | public domain (PD-textlogo) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Sinclair_ZX_Spectrum-01.svg) |
| zx81.svg | Sinclair logo (for the ZX81) | public domain (PD-textlogo) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Sinclair.svg) |
| cpc.svg | Amstrad CPC logo | public domain (PD-textlogo) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Amstrad_CPC_logo.svg) |
| n64.svg | Nintendo 64 cube | ISC, John Gardner ([file-icons](https://github.com/file-icons/icons)) | via [Iconify](https://icon-sets.iconify.design/file-icons/nintendo64/) |
| segaMS.svg | Master System logo | public domain (PD-textlogo) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Master_System_Logo.svg) |
| segaMD.svg | Mega Drive emblem | public domain (PD-textlogo) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:MegaDriveJPLogo.svg) |
| sega32x.svg | 32X logo | public domain (PD-text) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Sega_32X_logo.svg) |
| segaCD.svg | Sega CD logo | public domain (PD-ineligible), drawn by Stephan Sokolow | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Sega_CD_Logo.svg) |
| segaSaturn.svg | Sega Saturn logo (Japanese, blue) | public domain (PD-textlogo) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Sega_Saturn_Japanese_logo_with_blue_planet.svg), drawn by JustDanPatrick |
| psx.svg | PlayStation logo | public domain (PD-textlogo), trademark of Sony | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Playstation_logo_colour.svg) |
| atari.svg | Atari Fuji (Atari 2600, 5200, 7800) | CC0 | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:AtariFuji.svg) |
| jaguar.svg | Atari Jaguar logo | public domain (PD-textlogo) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Atari_Jaguar_logo.svg) |
| pce.svg | PC Engine logo | public domain (PD-textlogo), trademark of NEC | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:PC_engine_logo_red.svg) |
| pcfx.svg | PC-FX logo | public domain (PD-textlogo), trademark of NEC | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:PC-FX_textlogo.svg) |
| coleco.svg | ColecoVision logo | public domain (PD-textlogo) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:COLECO_VISION_LOGO.svg) |
| 3do.svg | 3DO logo | public domain (PD-textlogo) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:3DO_Logo.svg) |
| gba.svg | Game Boy Advance logo | public domain (PD-textlogo), trademark of Nintendo | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Game_Boy_Advance_logo.svg) |
| nds.svg | Nintendo DS logo | public domain (PD-textlogo), trademark of Nintendo | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Nintendo_DS_Logo.svg) |
| vb.svg | Virtual Boy logo | public domain (PD-text), trademark of Nintendo | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Virtualboy_logo.svg) |
| segaGG.svg | Game Gear logo | public domain (PD-textlogo) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Game_gear_us-jp_logo.svg) |
| lynx.svg | Atari Lynx logo | public domain (PD-textlogo) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Atari_Lynx_logo.svg) |
| ngp.svg | Neo Geo Pocket logo | CC0, redrawn by Namcokid47 | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Neo_Geo_Pocket_logo.svg) |
| ws.svg | WonderSwan logo | public domain (PD-textlogo), trademark of Bandai | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:WonderSwan_logo.svg) |
| psp.svg | PSP letters | CC0, [Simple Icons](https://simpleicons.org/) | via [Iconify](https://icon-sets.iconify.design/simple-icons/playstationportable/) |
| arcade.svg | arcade cabinet (for FBNeo; the FBNeo licence is non-commercial, so no FBNeo logo) | MIT, [Iconaut](https://iconaut.com/) | via [Iconify](https://icon-sets.iconify.design/iconaut/arcade-machine-solid/) |
| mame.svg | MAME logo | public domain (PD-textlogo), trademark of the MAME team | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:MAMELogo.svg) |

## coi-serviceworker v0.1.7

- Project: https://github.com/gzuidhof/coi-serviceworker
- Licence: MIT, Copyright (c) 2021 Guido Zuidhof
- Used: `coi-serviceworker.js` (commit 7b1d2a0), changed by `scripts/fetch-runtimes.mjs`: files of the
  site are always checked with the server

## GoatCounter count.js

- Project: https://www.goatcounter.com, https://github.com/arp242/goatcounter
- Licence: ISC, as stated in the header of the file ("This file is released under the ISC license:
  https://opensource.org/licenses/ISC"). The file has no copyright line of its own; GoatCounter is
  Copyright (c) Martin Tournoij.
- Used: `js/goatcounter-count.js`, an unchanged copy of https://gc.zgo.at/count.js (served by this site
  instead of gc.zgo.at, because Firefox blocked the external script under COEP). It counts page visits
  without cookies.
