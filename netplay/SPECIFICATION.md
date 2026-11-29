# Netplay relay: specification

Protocol version **v1** (the path `/v1`). This document describes what the relay does; how to run
it is in [README.md](README.md). Names like `rooms.maxMembers` are fields of `config.json` (all
settings and defaults: README, section Settings).

## 1. Purpose and principles

- Browsers in different places exchange data in **rooms**: binary packets, small JSON messages and
  Ethernet frames. The relay passes data on between the members of one room and nothing else: no
  application logic, no storage, no internet gateway.
- **The relay is untrusted.** It treats packets, message contents and frames (beyond their MAC
  addresses) as opaque bytes. Clients that need confidentiality encrypt end to end; the relay
  works the same with encrypted and plain data. Room names, member names and passwords can be
  values derived by the client (hashes), the relay only compares them.
- **Fail like a network.** Over a limit, data is dropped like a lost packet; the relay never blocks
  a sender. Connections and rooms live in memory only; on disk there is only the ban list
  (kept 24 hours) and the auto-off state.
- **Abuse costs the abuser.** Limits per member and per address, strikes for misbehaviour and
  temporary bans (section 6).

## 2. Terms

| Term | Meaning |
|---|---|
| room | a group of up to `rooms.maxMembers` members (default 8); exists while somebody is in it, at most `rooms.ttl` (12 h) |
| member | one control socket in a room |
| peer ID | random positive 31-bit number of a member, unique on the relay |
| host | the member that is longest in the room; when it leaves, the next one in join order |
| num | small number of a member in the room: the smallest free one from 1 (for addresses in virtual networks) |
| token | secret of a member that opens its Ethernet ports |
| address | IPv4 address, or IPv6 /64 network, of a client (with `trustProxy`: last `X-Forwarded-For` entry) |

## 3. Endpoints

| Path | Kind | Purpose |
|---|---|---|
| `/` | HTTP GET | plain text: name and version |
| `/healthz` | HTTP GET | JSON `{"ok":true,"version","rooms","clients","connections","banned"}` |
| `/v1` | WebSocket | control socket: room handshake, packets, messages |
| `/v1/eth?token=T` | WebSocket | Ethernet port of the member with token T |

WebSocket connections check the `Origin` against `origins` (`*`: any). A connection refused by
the limits per address gets HTTP 429, a banned address HTTP 403 (control socket: see 4.2), and
HTTP 503 when the relay has `connections.max` (2000) open connections or is switched off (6.3).
Every message is at most `messages.maxSize` (16 KB); a larger one closes the connection. The
relay sends a WebSocket ping every 25 s.

## 4. Control socket `/v1`

### 4.1 Handshake

The relay speaks first:

```json
{"type":"welcome","version":"1.0.0","challenge":"<32 hex digits>","bits":18}
```

Then the client sends one JSON text message, within `connections.joinTimeout` (1 min) of
connecting, else the connection is closed (and the address gets a strike):

| Message | Effect |
|---|---|
| `{"type":"create","name":"Alice","password":"…","pow":12345}` | creates a room with a generated code |
| `{"type":"join","room":"ABCDE-FGHJK","name":"Bob","password":"…"}` | joins the room with this code |
| `{"type":"enter","room":"Doom night","name":"Carol","password":"…","pow":12345}` | joins the room with this name, or creates it (with this password) when nobody is in it |

- **Proof of work** (`create` and `enter`, when `bits` > 0): `pow` is a number n (0 to 2^53)
  such that SHA-256(challenge as 16 bytes ‖ n as 8 bytes big endian) starts with `bits` zero
  bits. That takes about 2^`bits` hashes: with the default `rooms.proofOfWork` 18 about a second
  in a browser, a few on a phone. A player pays it once per room; a bot that opens thousands of
  rooms pays hours. The challenge is new for every connection, so a proof cannot be reused.
  `join` needs none (it creates no room). Clients wait for `welcome`; if none comes within a
  few seconds (a relay from before it), they send the message without `pow`.

- `password` is optional. A room created with a password needs the same password to join; the
  relay keeps only a salted SHA-256 hash of it. `enter` with a password into a room without one
  fails (`no-password`), so two groups do not end up in one room by accident.
- `name`: up to 32 printable characters, trimmed; empty becomes `"Player"`.
- Room names (`enter`): up to 32 printable characters, whitespace collapsed to single spaces,
  compared ignoring case; the room keeps the spelling of its creator.
- Room codes (`create`/`join`): 10 characters from `ABCDEFGHJKMNPQRSTUVWXYZ23456789` (about
  49 bits) shown as `ABCDE-FGHJK`; `join` accepts lower case, spaces and a missing dash.

Answer on success:

```json
{"type":"joined","room":"Doom night","peer":123,"host":123,"token":"…","num":1,"version":"1.0.0"}
```

followed by a `members` message (4.3) to everybody in the room.

### 4.2 Errors

`{"type":"error","code":"…","message":"…"}`, then the relay closes the connection. `message` is
English text that can be shown to the user.

| Code | Reason |
|---|---|
| `not-found` | `join`: no room with this code |
| `bad-password` | wrong password |
| `no-password` | `enter` with a password into a room without one |
| `full` | the room has `rooms.maxMembers` members |
| `busy` | the relay has `rooms.max` rooms |
| `rate-limited` | too many rooms created or join attempts from this address, or `perAddress.maxRooms` (20) rooms of this address still open |
| `proof-of-work` | `create` or `enter` without a valid `pow` |
| `banned` | the address is banned; the message says until when (sent only while the address does not hammer the relay, otherwise HTTP 403) |
| `protocol` | no valid handshake (also: empty room name) |

### 4.3 In the room

| Direction | Message | Meaning |
|---|---|---|
| relay → all | `{"type":"members","room":…,"host":123,"members":[{"peer":123,"name":"Alice","host":true,"num":1}, …]}` | after every join and leave, in join order |
| client → relay | binary `[4 bytes target peer, big endian][payload]` | packet to one member, target 0: to all others |
| relay → client | binary `[4 bytes sender peer, big endian][payload]` | packet from a member |
| client → relay | `{"type":"msg","to":123,"data":<any JSON>}` | JSON message to one member, `to` 0: to all others |
| relay → client | `{"type":"msg","from":123,"data":<the same JSON>}` | JSON message from a member |
| client → relay | `{"type":"leave"}` | leaves the room (closing the socket does the same) |

- A packet or message to an unknown peer, or to the sender itself, is dropped.
- Packets and messages of one sender arrive in the order sent (one WebSocket per member); there is
  no order between different senders.
- Every member (and every Ethernet port) has a send queue of at most 256 messages and
  `connections.queue` (1 MB); when a receiver reads too slowly, the newest data for it is
  dropped.
- `data` of messages is passed on unchanged and not interpreted; clients can put sealed data
  (e.g. base64) there.

## 5. Ethernet port `/v1/eth?token=T`

For emulated PCs with a network card. The token comes from `joined`; the port belongs to that
member and closes when the member leaves. A member can open several ports.

- Every binary message is one Ethernet frame (at least 14 bytes; text messages are ignored).
- The room is a **switch**: it learns the source MAC address of every frame (at most 256 addresses per
  room), sends frames to a known destination MAC only to its port, and
  frames to unknown, broadcast or multicast destinations to all other ports of the room.
- Only the destination and source MAC addresses (bytes 0–11) are read for switching. Clients may
  encrypt everything after them; the relay does not care.
- **DHCP server** (unless `lan` is `"off"`): a virtual host with the address .1 of `lan`
  (default 192.168.77.0/24) and MAC `02:52:54:41:00:01` answers DHCP (DISCOVER, REQUEST, INFORM,
  RELEASE) and ARP for its own address. Addresses from .10 on (.2 on networks smaller than /26), one
  per MAC address, for the life of the room; lease time 24 h; subnet mask, no router, no DNS.
  Frames it cannot read are switched normally, so clients that encrypt frames simply do not use it.
- Traffic of Ethernet ports counts towards the member's limits (6.1).

## 6. Limits and abuse protection

### 6.1 Limits

| Limit | Default | Over the limit |
|---|---|---|
| messages per member (control socket and ports together) | 600/s, bursts up to twice | dropped |
| bytes per member, counted as delivered (size × recipients: a broadcast to 7 costs 7 times) | 64 KB/s, reserve 8 MB | dropped |
| bytes per address, counted as delivered | 200 MB per hour | address banned at once |
| message size | 16 KB | connection closed |
| members per room | 8 | `full` |
| rooms | 1000 | `busy` |
| room lifetime | 12 h | room closed, members disconnected |
| new rooms per address | 10/min | `rate-limited` |
| open rooms per address (created by it and not closed) | 20 | `rate-limited` |
| open connections of the whole relay (Ethernet ports of members are let in above it) | 2000 | HTTP 503 |
| connections per address not in a room yet | 10 | HTTP 429 |
| time from connecting to being in a room | 1 min | connection closed |
| data waiting for one slow receiver | 1 MB | dropped |
| join attempts per address | 30/min | `rate-limited` |
| new connections per address | 60/min | HTTP 429 |
| open connections per address | 20 | HTTP 429 |

### 6.2 Strikes and bans

An address gets a strike for: a rate limit hit (rooms, joins, connections), a wrong password, a
room code that does not exist, a broken handshake (timeout, not JSON, unknown type, empty room
name, missing proof of work), too many open rooms, an unknown Ethernet token, and every `messages.perSecond` messages or `traffic.perSecond` bytes dropped
over the traffic limit (one second's worth of flooding).

Strikes are a token bucket of `bans.strikes` (20) refilled over `bans.window` (10 min). When it is
empty the address is **banned**: its open connections are closed, new ones refused, for
`bans.time` (10 min); every further ban within 24 hours is `bans.factor` (3) times as long:
10 min, 30 min, 90 min, 4.5 h, 13.5 h, then `bans.max` (24 h). An address that causes more than
`traffic.volume` (200 MB) of delivered traffic within `traffic.volumeWindow` (1 h, a token bucket)
is banned the same way at once. `bans.always` lists addresses that are always refused,
`bans.exempt` addresses that are never limited or banned.

Every ban is appended as a JSON line to `bans.log` (default `bans.jsonl`):
`{"time","event":"ban","address","until","ban","reason"}` (`ban`: number of the ban of this address
within a day). At the start the relay reads it again: running bans stay, and bans of the last
24 hours count for longer bans. Entries older than `bans.keep` (24 h) are removed (at the start
and every hour), except bans that still run: addresses are personal data.

### 6.3 Auto-off

More than `autoOff.maxBans` (10) bans within `autoOff.window` (1 h) switch the relay off. With
`autoOff.mode` `"soft"` (default) running rooms go on (their members may still open Ethernet
ports), but nobody new gets in; with `"hard"` all connections are closed as well. New
connections are refused with HTTP 503, `/healthz` answers 503 with
`{"ok":false,"off":{"since","reason"}}`, the ban list gets `{"event":"auto-off","reason"}`, and
`autoOff.stateFile` (`auto-off.json`, the same `since` and `reason`) keeps it off over restarts.
Only the operator switches it on again: delete the state file and restart, or start with
`-unlock`. `maxBans` 0 disables auto-off.

## 7. Security model

- **What the relay sees:** connection addresses and times, room names or codes as sent, member
  names as sent, who is in which room, sizes and timing of all data, packet contents and message
  data as sent, MAC addresses of frames. Clients decide how much of it is meaningful: RunThemAll
  sends a derived room ID, a derived password check, the name "Player", and only sealed data (its
  scheme: [RunThemAll docs/multiplayer-encryption.md](https://github.com/Ralf1108/RunThemAll/blob/main/docs/multiplayer-encryption.md)).
- **What the relay stores:** on disk only the ban list (address, time, reason; removed after
  `bans.keep`) and the auto-off state. In memory: rooms with a salted SHA-256 hash of the
  password, members, rate limit and ban state. Logs: room names or codes, peer IDs, bans with
  addresses.
- **What the relay guarantees:** data only reaches members of the same room; a member's token is
  needed for its Ethernet ports; a sender cannot fake its peer ID (the relay sets `from` and the
  first 4 bytes). It does **not** guarantee delivery, confidentiality or integrity: a malicious
  relay can read plain data, drop, delay, replay or forge anything. Clients that need protection
  must encrypt and authenticate end to end, and protect against replays.
- **Transport:** use `wss://` (TLS) so that networks in between see nothing.

## 8. Compatibility

- `/v1` stays compatible: new fields in JSON messages may be added, clients ignore unknown fields
  and message types. Incompatible changes get a new path (`/v2`) while `/v1` keeps working.
- `welcome.version` and `joined.version` are the version of the relay build, for diagnostics only.
- The `welcome` message and the proof of work came before the first public release. Clients
  that do not know them get `proof-of-work` for `create` and `enter`; a relay for such clients
  sets `rooms.proofOfWork` to 0 (it still sends `welcome`, which they ignore).
