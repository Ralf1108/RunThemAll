# Multiplayer: encryption and emulators

How the RunThemAll page uses the relay server ([netplay/](../netplay/), its protocol in
[netplay/SPECIFICATION.md](../netplay/SPECIFICATION.md)). The relay only passes data on; everything
described here happens in the browser. Overview for everybody: the *?* in the room panel and
[README: Playing together](../README.md#playing-together-and-encryption).

## Encryption

Two layers protect the traffic:

- **Transport (TLS):** run the relay with `wss://` (certificate or reverse proxy, see [netplay/README.md](../netplay/README.md#run-it)).
  This hides everything from the networks in between. Pages on https can only use `wss://`.
- **End to end (in the browser, [`site/js/netcrypt.js`](../site/js/netcrypt.js), [`site/js/netplay.js`](../site/js/netplay.js)):** everything the
  players send each other is sealed with AES-256-GCM before it leaves the browser. The relay, its
  hoster and anybody who reads its memory or logs see only random-looking bytes. The relay itself
  needs no change for this: it never looks into packets and messages anyway.

It works like TLS with a pre-shared key (TLS-PSK with ECDHE), only between the players instead of
between browser and server: the room password takes the place of the certificate.

### Room key: what the relay gets

The room key comes from the **room password**, or from the **room name** when the room has no
password. The relay gets neither:

| The page knows | The relay gets |
|---|---|
| room name "Doom night" | room ID `HKDF(PBKDF2(NAME))`, 32 hex digits (the name cannot be computed back, only guessed) |
| password | a password check value `HKDF(PBKDF2(password, salt from the name))`, 32 hex digits (empty without a password) |
| player name | `"Player"`; the real names go to the members encrypted (hello messages, see below) |
| room key, pair salt | nothing: `HKDF(secret, "packets")` and `HKDF(secret, "pair salt")`, secret = password-derived bits, or the name-derived bits without a password |

PBKDF2-SHA256 with 600,000 rounds (the OWASP recommendation), separate HKDF labels (protocol "v2")
for room ID, check value, room key and pair salt, so none of them gives away another. Names are compared like before (spaces collapsed, case
ignored). The room key only seals the handshake.

### Session keys: what the data is sealed with

Every connection makes a new **ECDH key pair** (P-256, the private key cannot leave the browser), a
random **sending key** and a random **session** (8 bytes). The handshake, sealed with the room key:

1. **Hello** `{netplay: 'hello', name, pub, know: [sessions]}` to everybody: name, public key, and the
   sessions this player already knows. Everybody sends one when somebody new joins and when it
   learns a new session.
2. With the other's public key both sides compute the same **pair key**: ECDH, then HKDF with the
   pair salt (so it also needs the room secret) and both sessions.
3. **Key** `{netplay: 'key', box}` to that player: the own sending key, sealed with the pair key.

A sender is *ready* for a receiver once its hello lists the receiver's own session (that session
is new and random, so a recording of an older session cannot contain it) and its sending key is
there. Only then its data counts. All packets, messages and frames are sealed with the sender's
sending key; a broadcast is sealed once for everybody.

**Forward secrecy:** the sending keys only ever travel under ECDH pair keys, whose private halves
disappear with the page. A recording of a room stays closed even if the password becomes known
later. **Rooms without a password:** guessing the room name gives the relay the room key, but not
the session keys; to read along it would have to replace the public keys in the hellos with its
own (an active man-in-the-middle). The **safety code** shows that.

**Safety code:** 12 digits (`1234 5678 9012`) from SHA-256 of the sessions and public keys of the
player and of everybody it exchanges data with. All players see the same code exactly when they
all see the same keys. If the relay put its own keys in between, the players see different codes.
Comparing the code (aloud, in a chat) is the check that a certificate does in TLS, from person
to person, like the safety numbers of Signal.

Tested on 28 Nov 2026 with a malicious relay ([`tests/netplay/mitm-relay.mjs`](../tests/netplay/mitm-relay.mjs), a proxy in front of the
relay that knows the room name, swaps the public keys in the hellos for its own and re-wraps the
sending keys); repeat it with `npm run test:netplay`, or watch it with two browsers whose *Server*
is the proxy (`node tests/netplay/mitm-relay.mjs 8096 "room name"`):

| Room | Result |
|---|---|
| without password | the attack works: the proxy reads the lobby messages and all IPX packets of a Doom deathmatch, the game runs normally, but the two players see **different safety codes** (e.g. 1199 5910 2763 and 0895 7412 2866) |
| with password (proxy knows only the name) | the proxy cannot open a single handshake message, reads nothing; the game runs, both see the **same** code |

### What is sealed

12 bytes random nonce + ciphertext + 16 bytes tag:

- **Packets** (`[4 bytes peer ID][sealed]`): plain text `[4 bytes receiver][8 bytes session][8 bytes
  sequence number][payload]`, sending key of the sender, additional data `"p"` + sender peer ID.
  A packet the relay changes, redirects to another member or claims to come from someone else does
  not open and is dropped. 48 bytes more per packet.
- **Messages** (`{"type":"msg","data":"S<base64 of sealed>"}`): like packets with JSON as payload,
  additional data `"m"`. Handshake messages: `"R<base64>"`, room key, additional data `"h"`.
  Everything from one sender is handled in the order received.
- **Ethernet frames** (v86, `/v1/eth`): `[12 bytes MAC addresses][8 bytes session][sealed: 8 bytes
  sequence number + type and content of the frame]`. The MAC addresses stay readable, the relay
  switches by them; the session tells whose sending key opens the frame. Additional data: MAC
  addresses and session. Since the relay cannot read the frames, its DHCP server is not used:
  every browser answers DHCP and ARP of its own PC for the virtual server 192.168.77.1 and gives it
  192.168.77.<9 + number in the room> ([`site/js/pc-net.js`](../site/js/pc-net.js)). The relay's `-lan` DHCP server only serves clients
  that do not encrypt.

**Packing.** Ethernet frames of 200 bytes and more are packed with deflate-raw (the browser's
`CompressionStream`) before they are sealed, if that makes them smaller; such a frame is sealed
with the label `"z"` instead of `"e"` (part of the additional data, so the relay cannot change
it), the receiver tries `"e"` first, then `"z"`, and refuses frames that would unpack to more than
64 KB. Every frame is packed on its own, so a dropped frame breaks nothing else. Nothing else is
packed: measured on 29 Nov 2026 with real traffic, captured before sealing:

| Data | Size | Saved on the wire (best method per packet) | Why |
|---|---|---|---|
| Doom (IPX) | 62 bytes per packet, ~35 per second | 8 % (deflate-raw); 19 % with a dictionary; 27 % with one stream per connection | about 100 bytes per packet are relay header, seal, WebSocket and TCP/IP anyway |
| EmulatorJS inputs | 8 bytes per packet | none: every method makes them larger | |
| EmulatorJS save states | | 2 % more | already gzip |
| PC frames (ping, 1000 bytes) | 1042 bytes | 82 % | ping data is very regular; packed files or images hardly shrink |

Brotli and Zstandard were not better on small packets (their headers eat the gain) and the
browser's `CompressionStream` does not offer them (Edge 158). Packing costs time: about 0.2 ms per
frame in the browser against 0.005 ms for sealing; a ping of 1000 bytes between two PCs took 3.1
ms instead of 1.9 ms. Small frames (under 200 bytes) are not touched. One stream per connection
(like WebSocket's permessage-deflate) would save most, but a single dropped packet would break it,
and the relay drops packets on purpose over its limits.

**Replay protection:** every connection counts its sealed data (one counter for the control
socket, one for the Ethernet port). A receiver takes data only from a ready sender's session and
only with a higher number than the last one; anything else is dropped (`NetplayClient.replayed`
counts it). So the relay can neither send a packet again nor play back a recorded session, even
when it pretends that an old member is in the room.

### Room names nobody can guess

Without a password the room name is the secret, and the relay can test guessed names against the
room ID, offline and as long as it likes. No hashing trick helps against that: anything computed
from the name alone, the relay can compute too (a seed or salt from the relay is known to the
relay; a secret seed would be a password). So the page makes guessing slow and names hard:

- **600,000 PBKDF2 rounds per guess:** about 80 ms in the browser for the players (once when they
  enter), about as long for every single guess of the relay; on a graphics card some ten thousand
  guesses per second instead of millions.
- **Random** next to the room field makes a name like `amber-otter-cloud-river-42` ([`site/js/roomname.js`](../site/js/roomname.js):
  four of 256 words and a number, about 38 bits): months of work for a graphics card, and still easy
  to read out on the phone.
- Without a password, a name that is easy to guess (a rough estimate below 36 bits, e.g.
  "Doom night") gets a hint under the room field: use *Random* or a password.

Not done (yet), see the open points in [specification.md](specification.md#8-open-points):
a memory-hard function (Argon2id) would make graphics cards much less useful for guessing, but the
browser has none built in, so it needs a WebAssembly library. A PAKE (CPace, SPAKE2) between the
players would turn offline guessing into one guess per connection the relay attacks, but needs
elliptic curve code beyond the browser's and a short room ID; planned once such libraries are mature.

### Limits

What the relay still sees, in spite of the encryption:

| What | Visible | Meaning |
|---|---|---|
| IP addresses | yes | who connects, roughly from where |
| times | yes | when somebody comes and goes, how long a room exists |
| amount and rhythm of data | yes | how much and how often each player sends; that hints at **which game** runs (Doom ~3.3 KB/s, NES ~1.5 KB/s, a burst at the start is a save state) |
| room ID | derived (32 hex digits) | not the name; but the same name and password always give the same ID, so the relay **recognises the same group** on every evening |
| password check value | derived | lets the relay **guess a weak password or room name offline** (slowed down by the 600,000 rounds; a PAKE would stop it) |
| members | yes | how many are in the room, their peer IDs and numbers, who created it (host) |
| receiver of each packet | yes (4 bytes) | everybody, or one particular player |
| session and sequence number | yes (8 + 8 bytes) | random per connection; tell only how many packets somebody sent |
| MAC addresses of PCs | yes (12 bytes) | random from the emulator; the IP packets in the frames are sealed |
| size of PC frames | yes | packed frames are as long as their content packs: a hint how regular the content is (text, zeros or already packed data) |
| browser | yes | the `Origin` (which page) and the User-Agent (browser, operating system) |
| player names, room name | **no** | the relay only gets "Player" and the room ID |
| game data, chat, messages | **no** | sealed |

In short: the relay knows **who (IP address) sends how much to whom in the same room, and when**,
not **what**, and it recognises a group that comes back. It can drop or delay data, or keep
players apart. IP addresses and times cannot be hidden from any relay (only with a VPN or Tor on
the players' side); a room ID that changes every day, padding packets to fixed sizes and a PAKE
would hide more and are not built in.

- **Without a password** a relay that guesses the room name can sit in between (active, not by just
  recording). The safety code shows it, if the players compare it. A password or a random room
  name prevents it.
- A weak password can be guessed offline from the password check value (the PBKDF2 rounds only
  make each guess slower). With the password the relay could then also sit in between.
- Everybody in the room can read everything, and a member who works together with the relay could
  pretend to be another member (the sending keys are known to all receivers).

## Emulators

| Emulator | How it connects | State |
|---|---|---|
| js-dos 8.5 (DOSBox) | `sharedNet` option: our `Net` object ([`site/js/netplay.js`](../site/js/netplay.js)) replaces js-dos' WebRTC network; the host runs the IPX server (`startIpxServer`), the others connect to its peer ID (`connectIpxAddress`) | works (IPX handshake tested) |
| v86 | NE2000 card; its frames go through [`site/js/pc-net.js`](../site/js/pc-net.js) (sealed) to `/v1/eth?token=…`, addresses from DHCP answered in the browser (unencrypted clients: `net_device.relay_url` and the room's DHCP server) | works (two Tiny Core PCs get addresses and ping each other, ~1.8 ms encrypted, ~1.3 ms before) |
| EmulatorJS | lockstep in [`site/js/ejs-netplay.js`](../site/js/ejs-netplay.js) over the control socket: the host's save state goes to everybody (binary chunks, gzip), every player sends its inputs for 4 frames ahead, one packet per frame; a frame runs when all inputs are there. EmulatorJS' own netplay (Socket.IO, experimental in 4.2) is not used | works (NES and SNES: the state checksums stay the same with inputs on both sides) |
| Boxedwine | [`site/js/wine-net.js`](../site/js/wine-net.js) is the socket "transport" of Boxedwine's browser networking (`Module.boxedwineNetworking`, Boxedwine master, own build by scripts/build-boxedwine.mjs): a virtual LAN on the level of sockets, every player is 192.168.78.n (n = number in the room), TCP and UDP go as small packets over the control socket, DNS for player names | experimental. Tested with OpenTTD: client and server in two browsers connect, the server sends the map (~88 KB); then OpenTTD on the client stops with its own crash report, so a full OpenTTD game does not run yet |

