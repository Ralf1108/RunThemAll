# Multiplayer: encryption and emulators

How the RunThemAll page uses the relay server ([BlindSwitch](https://github.com/Ralf1108/Blindswitch), its protocol in
[SPECIFICATION.md](https://github.com/Ralf1108/Blindswitch/blob/main/SPECIFICATION.md)). The relay only passes data on; everything
described here happens in the browser. Overview for everybody: the *?* in the room panel and
[README: Playing together](../README.md#playing-together-and-encryption).

## Encryption

Two layers protect the traffic:

- **Transport (TLS):** run the relay with `wss://` (certificate or reverse proxy, see [BlindSwitch: Hosting](https://github.com/Ralf1108/Blindswitch/blob/main/docs/hosting.md#2-add-tls-wss)).
  This hides everything from the networks in between. Pages on https can only use `wss://`.
- **End to end (in the browser, [`site/js/netcrypt.js`](../site/js/netcrypt.js), [`site/js/netplay.js`](../site/js/netplay.js)):** everything the
  players send each other is sealed with AES-256-GCM before it leaves the browser. The relay, its
  hoster and anybody who reads its memory or logs see only random-looking bytes. The relay itself
  needs no change for this: it never looks into packets and messages anyway.

It works like TLS with a pre-shared key (TLS-PSK with ECDHE), only between the players instead of
between browser and server: room name and password take the place of the certificate.

### Room key: what the relay gets

Room name and password **together** make the room. Both are required, a room without a password
does not exist (*New* makes random ones); the relay gets neither:

| The page knows | The relay gets |
|---|---|
| room name "amber-otter-cloud-river-42" and password | one room ID `HKDF(PBKDF2(password, PBKDF2(NAME)))`, 32 hex digits. Neither can be computed back; to guess, both must be guessed at once |
| player name | `"Player"`; the real names go to the members encrypted (hello messages, see below) |
| room key, pair salt | nothing: `HKDF(secret, "packets")` and `HKDF(secret, "pair salt")`, secret = the PBKDF2 bits of password and name |

PBKDF2-SHA256 with 600,000 rounds (the OWASP recommendation) for the name and again for the
password, separate HKDF labels (protocol "v3") for room ID, room key and pair salt, so none of
them gives away another. Names are compared with spaces collapsed and case ignored. The room key
only seals the handshake.

There is **no "create" and "join"** and no password check on the relay: whoever asks for a room
ID gets into that room, the first one makes it. A wrong password is simply another room ID, i.e.
another, empty room (the room panel says so when somebody is alone). So the relay cannot tell
anybody whether a room name exists, nobody can take a room name away from a group by entering it
first with another password, and a typing mistake costs no strike.

### Session keys: what the data is sealed with

Every connection makes a new **ECDH key pair** (P-256, the private key cannot leave the browser), a
random **sending key** and a random **session** (8 bytes). The handshake, sealed with the room key:

1. **Hello** `{netplay: 'hello', name, pub, know: [sessions]}` to everybody: name, public key, and the
   sessions this player already knows. Everybody sends one when somebody new joins and when it
   learns a new session.
2. With the other's public key both sides compute the same **pair key**: ECDH, then HKDF with the
   pair salt (so it also needs the room secret) and both sessions.
3. **Key** `{netplay: 'key', box}` to that player: the own sending key, sealed with the pair key.
   Only to a player the relay lists in the room **and** whose hello lists our own session: never
   to a session that merely sent a hello. (Until 30 Nov 2026 every hello got a key, so a relay that
   knew the password could invent an invisible member, collect all keys and read along while the
   players still saw the same safety code.)

A sender is *ready* for a receiver once its hello lists the receiver's own session (that session
is new and random, so a recording of an older session cannot contain it), it is listed in the
room and its sending key is there. Only then its data counts. A session that left the room never
counts again on this connection, even when the relay lists it once more. All packets, messages and frames are sealed with the sender's
sending key; a broadcast is sealed once for everybody.

**Forward secrecy:** the sending keys only ever travel under ECDH pair keys, whose private halves
disappear with the page. A recording of a room stays closed even if the password becomes known
later.

**When a member leaves**, everybody who stays makes a new sending key and sends it to the others
(key messages as above, before anything sealed with it; the connection is not interrupted). Who
left knew the old sending keys of all others; together with the relay it could have read on.
`{netplay: 'key?'}` asks a sender for its key again when its data does not open, and
`{netplay: 'hello?'}` for its hello when its data comes before any hello: the relay drops data
over its limits, and a lost handshake message would otherwise cut a member off for good. Such
requests go out at most every 3 seconds per member.

### Safety code

**12 digits** (`1234 5678 9012`) that all players see. They are the same exactly when everybody
sees the same keys. If somebody who knows name and password (a relay that guessed a weak
password) puts its own keys in between, the players see different codes, or none ("not confirmed
yet"). Comparing the code (aloud, in a chat) is the check that a certificate does in TLS, from
person to person, like the safety numbers of Signal.

A code that is just a hash of the keys can be **forged**, and until 30 Nov 2026 it was: whoever
sits in between chooses its own keys and sessions, so it can try them until both players see the
same 12 digits. With 40 bits that takes about a million tries per side (a birthday attack),
milliseconds. So the code is now made in a **round of commit and reveal**, like the short codes
of ZRTP:

1. The members of the round are an **epoch**: the hash of all sessions and public keys a player
   exchanges data with, i.e. everybody it gave its sending key to or takes data from. Nobody can
   hold a player's key without being part of the code.
2. Every player picks a random number and sends everybody its hash:
   `{netplay: 'commit', epoch, round, c}`. The first commit of a session counts, it cannot be
   replaced.
3. Only when a player has the commits of all others it sends the number itself:
   `{netplay: 'reveal', epoch, round, random}`; the others check it against the commit.
4. The code is the hash of epoch, round and all numbers.

Somebody in between has to commit to its numbers before it sees the honest player's number, so
it cannot try anything: every round is one blind guess with a chance of one in a million
millions. A new member or one that left is a new epoch with new numbers, so letting a member
"come again" gives no second try with known numbers. A round that does not finish within 5
seconds starts again (up to round 4).

Tested with a malicious relay ([`tests/netplay/mitm-relay.mjs`](../tests/netplay/mitm-relay.mjs), a proxy in front of the
relay that swaps the public keys in the hellos for its own, re-wraps the sending keys and plays
the rounds of the code); repeat it with `npm run test:netplay`, or watch it with two browsers
whose *Server* is the proxy (`node tests/netplay/mitm-relay.mjs 8096 "room name" "password"`):

| Attacker (30 Nov 2026) | Result |
|---|---|
| knows room name and password, plays the rounds | the attack on the keys works: it reads the lobby messages and all packets, the game runs normally, but the two players see **different safety codes** (e.g. 0554 4117 9014 and 0798 0170 9544) |
| knows room name and password, does not play the rounds | it reads along, the players see **no code** ("not confirmed yet") |
| knows only the room name | it cannot open a single handshake message, reads nothing; the game runs, both see the **same** code |

### What is sealed

- **Packets** (`[4 bytes peer ID][8 bytes sequence number][sealed payload + 16 bytes tag]`):
  sealed with the sender's sending key. The **sequence number is the nonce** (it has to travel
  anyway, for the replay protection), its top bit says "for one member only". Additional data:
  `"p"`, sender peer ID and receiver (the receiver's own peer ID, or 0 for everybody). A packet
  the relay changes, redirects to another member or claims to come from someone else does not
  open and is dropped. **24 bytes more per packet** (until 30 Nov 2026: 48, with a random nonce
  and receiver, session and number inside the sealed part).
- **Messages** (`{"type":"msg","data":"S<base64>"}`): like packets with JSON as payload,
  additional data `"m"`. Handshake messages: `"R<base64>"`, sealed with the room key and a random
  nonce (12 bytes in front), plain text `[4 bytes receiver][8 bytes session][8 bytes sequence
  number][JSON]`, additional data `"h"`. Everything from one sender is handled in the order received.
- **Ethernet frames** (v86, `/v1/eth`): `[12 bytes MAC addresses][8 bytes session][8 bytes
  sequence number][sealed type and content + 16 bytes tag]`. The MAC addresses stay readable, the
  relay switches by them; the session tells whose sending key opens the frame; the number is the
  nonce. Additional data: these 28 bytes. Since the relay cannot read the frames, its DHCP server
  is not used: every browser answers DHCP and ARP of its own PC for the virtual server
  192.168.77.1 and gives it 192.168.77.<9 + number in the room> ([`site/js/pc-net.js`](../site/js/pc-net.js)). The player's
  token for the port travels as WebSocket subprotocol, not in the URL.

A nonce must never be used twice with one key. The sending key is random per connection (and new
after every member that left), the counters for the control socket and the Ethernet port start
with the keys and only go up, and the nonce names the channel: `[channel][0 0 0][8 bytes number]`.

**Replay protection:** a receiver takes data only from a ready sender's session and only with a
higher number than the last one; anything else is dropped (`NetplayClient.replayed` counts it).
So the relay can neither send a packet again nor play back a recorded session, even when it
pretends that an old member is in the room.

**Not packed.** Measured on 29 Nov 2026 with real traffic, captured before sealing:

| Data | Size | Saved on the wire (best method per packet) | Why |
|---|---|---|---|
| Doom (IPX) | 62 bytes per packet, ~35 per second | 8 % (deflate-raw); 19 % with a dictionary; 27 % with one stream per connection | about 100 bytes per packet are relay header, seal, WebSocket and TCP/IP anyway |
| EmulatorJS inputs | 8 bytes per packet | none: every method makes them larger | |
| EmulatorJS save states | | 2 % more | already gzip |
| PC frames (ping, 1000 bytes) | 1042 bytes | 82 % | ping data is very regular; packed files or images hardly shrink |

Brotli and Zstandard were not better on small packets (their headers eat the gain) and the
browser's `CompressionStream` does not offer them (Edge 158). Packing a frame costs about 0.2 ms
in the browser against 0.005 ms for sealing (a ping of 1000 bytes between two PCs: 3.1 ms
instead of 1.9 ms), and the size of a packed frame tells the relay how regular its content is.
Halving the seal (24 instead of 48 bytes) saves about as much for games as packing could, for
free. So nothing is packed, except save states (gzip, before they are cut into chunks).

### Names and passwords nobody can guess

The relay (or anybody who records the traffic) can test guessed names and passwords offline: the
room ID is computed from them, and the handshake messages open with the right guess. No hashing
trick helps against that. So the page makes guessing slow and the secrets hard:

- **Two times 600,000 PBKDF2 rounds per guess:** about 160 ms in the browser for the players
  (once when they enter), as long for every single guess; on a graphics card some thousand
  guesses per second instead of millions. And a guess must hit name **and** password together.
- **New** in the room panel makes a room name like `amber-otter-cloud-river-42` and a password
  like `maple-comet-fjord-93` ([`site/js/roomname.js`](../site/js/roomname.js): four and three of 256 words and a number each,
  about 38 + 30 bits): out of reach for any guessing, and still easy to read out on the phone.
  The panel starts with such a pair filled in.
- A name and password that are easy to guess together (a rough estimate below 36 bits) get a
  hint under the fields.
- Friends do not have to type either: the invitation link carries both (the password after the
  `#`, which browsers send to no server), and the room panel takes a pasted link.

Not done (yet), see the open points in [specification.md](specification.md#8-open-points):
a memory-hard function (Argon2id) would make graphics cards much less useful for guessing, but the
browser has none built in, so it needs a WebAssembly library. A PAKE (CPace, SPAKE2) between the
players would turn offline guessing into one guess per connection the relay attacks, but needs
elliptic curve code beyond the browser's; planned once such libraries are mature.

### Limits

- A player who comes back after a lost connection tells the others its old ID (`was` message). It is
  encrypted like all messages, so the relay cannot forge it; but the others cannot check it, so a member
  of the room could claim the place of somebody who left. Members of a room trust each other anyway.

What the relay still sees, in spite of the encryption:

| What | Visible | Meaning |
|---|---|---|
| IP addresses | yes | who connects, roughly from where |
| times | yes | when somebody comes and goes, how long a room exists |
| amount and rhythm of data | yes | how much and how often each player sends; that hints at **which game** runs (Doom ~3.3 KB/s, NES ~1.5 KB/s, a burst at the start is a save state) |
| room ID | derived (32 hex digits) | not name or password; but the same name and password always give the same ID, so the relay **recognises the same group** on every evening, and it can **guess weak ones offline** (slowed down by 2 × 600,000 rounds; a PAKE would stop it) |
| members | yes | how many are in the room, their peer IDs and numbers, who created it (host) |
| receiver of each packet | yes (4 bytes) | everybody, or one particular player |
| sequence number | yes (8 bytes) | counts what a connection sent; the top bit: for everybody or for one member |
| session and MAC addresses of PCs | yes (8 + 12 bytes per frame) | random per connection and from the emulator; the IP packets in the frames are sealed |
| browser | yes | the `Origin` (which page) and the User-Agent (browser, operating system) |
| player names, room name | **no** | the relay only gets "Player" and the room ID |
| game data, chat, messages | **no** | sealed |

In short: the relay knows **who (IP address) sends how much to whom in the same room, and when**,
not **what**, and it recognises a group that comes back. It can drop or delay data, or keep
players apart. IP addresses and times cannot be hidden from any relay (only with a VPN or Tor on
the players' side); a room ID that changes every day, padding packets to fixed sizes and a PAKE
would hide more and are not built in.

- A weak name and password can be guessed offline. With them the relay could sit in between;
  the safety code shows it, if the players compare it.
- Everybody in the room can read everything, and a member who works together with the relay could
  pretend to be another member (the sending keys are known to all receivers). After leaving, a
  member cannot read on (new sending keys).
- **The page itself must be trusted**, like every web application: whoever delivers the
  JavaScript could deliver one that leaks the keys. The page on GitHub Pages is built from the
  public repository by a public workflow; relay and page should not be run by the same party,
  and whoever wants to be sure serves the `site/` directory of a checked commit oneself.

### Direct links (WebRTC)

Since Dec 2026 two players talk over a WebRTC data channel where the networks allow it
([BlindSwitchClient](https://github.com/Ralf1108/BlindSwitchClient), `site/js/blindswitch/`). For the encryption nothing changes:
the data is sealed before it is handed to the link, so the same bytes go over the channel or the relay,
and the receiver opens and checks them the same way (sender, sequence number, replay protection).
The channel itself is also encrypted by the browser (DTLS).

- **What the relay sees in addition:** the WebRTC offers, answers and candidates, unsealed (`{"$rtc": …}`).
  They hold the browser's addresses: local ones hidden behind a random `.local` name, and the public
  address the relay sees anyway. While two players talk directly, the relay sees less: no amount and rhythm
  of their game data, only a sign of life every 4 minutes.
- **What the other players see:** the IP address of the other side of a direct link. Off: *Direct connections
  between players* under *Server* in the room panel (then no WebRTC is opened at all).
- **A malicious relay** can change the offers, so that a "direct" link ends at itself. It gains nothing it
  does not have anyway: the data on it is sealed, a changed or invented packet does not open. It could
  also keep everybody on the relay.

## Emulators

| Emulator | How it connects | State |
|---|---|---|
| js-dos 8.5 (DOSBox) | `sharedNet` option: our `Net` object ([`site/js/netplay.js`](../site/js/netplay.js)) replaces js-dos' WebRTC network; the host runs the IPX server (`startIpxServer`), the others connect to its peer ID (`connectIpxAddress`) | works (IPX handshake tested) |
| v86 | NE2000 card; its frames go through [`site/js/pc-net.js`](../site/js/pc-net.js) (sealed) to `/v1/eth` (the player's token as WebSocket subprotocol), addresses from DHCP answered in the browser | works (two Tiny Core PCs get addresses and ping each other, ~1.8 ms encrypted, ~1.3 ms before) |
| EmulatorJS | lockstep in [`site/js/ejs-netplay.js`](../site/js/ejs-netplay.js) over the control socket: the host's save state goes to everybody (binary chunks, gzip), every player sends its inputs for 4 frames ahead, one packet per frame; a frame runs when all inputs are there. EmulatorJS' own netplay (Socket.IO, experimental in 4.2) is not used | works (NES and SNES: the state checksums stay the same with inputs on both sides) |
| Boxedwine | [`site/js/wine-net.js`](../site/js/wine-net.js) is the socket "transport" of Boxedwine's browser networking (`Module.boxedwineNetworking`, Boxedwine master, own build by scripts/build-boxedwine.mjs): a virtual LAN on the level of sockets, every player is 192.168.78.n (n = number in the room), TCP and UDP go as small packets over the control socket, DNS for player names | experimental. Tested with OpenTTD: *Search LAN* finds the server of the other player, the server sends the map (~92 KB), both play (needs Boxedwine build 3) |

