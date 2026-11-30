# BlindSwitch: specification

Protocol version **v1** (the path `/v1`). This document describes what the relay does; how to run
it is in [README.md](README.md). Names like `rooms.maxMembers` are fields of `config.json` (all
settings and defaults: README, section Settings).

## 1. Purpose and principles

- Browsers in different places exchange data in **rooms**: binary packets, small JSON messages and
  Ethernet frames. The relay passes data on between the members of one room and nothing else: no
  application logic, no storage, no internet gateway.
- **The relay is untrusted.** It treats packets, message contents and frames (beyond their MAC
  addresses) as opaque bytes. Clients that need confidentiality encrypt end to end; the relay
  works the same with encrypted and plain data.
- **The relay knows no passwords.** A room is its name and nothing else: whoever sends the same
  name is in the same room. Clients that want a closed room put a secret into the name, e.g. an
  ID derived from the room name and a password. The relay only compares names.
- **Fail like a network.** Over a limit, data is dropped like a lost packet; the relay never blocks
  a sender. Connections and rooms live in memory only; on disk there is only the ban list
  (kept 24 hours) and the auto-off state.
- **Abuse costs the abuser.** Limits per member and per address, a proof of work for new rooms,
  strikes for misbehaviour and temporary bans (section 6).

## 2. Terms

| Term | Meaning |
|---|---|
| room | a group of up to `rooms.maxMembers` members (default 8); exists while somebody is in it, at most `rooms.ttl` (12 h), and only while something is passed on in it (`rooms.idle`, 30 min) |
| room name | what identifies a room: up to 32 characters, compared ignoring case (4.1) |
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
| `/healthz` | HTTP GET | JSON `{"ok":true,"version","rooms","clients","connections","banned","trafficToday","proofOfWork":{"bits","roomsLastMinute"}}` (6.3, 6.4); `bits`: what a new room costs now for an address that opened none lately |
| `/v1` | WebSocket | control socket: room handshake, packets, messages |
| `/v1/eth` | WebSocket, subprotocol `blindswitch.<token>` | Ethernet port of the member with this token (section 5) |

WebSocket connections check the `Origin` against `origins` (`*`: any). A connection refused by
the limits per address gets HTTP 429, a banned address HTTP 403 (control socket: see 4.2), and
HTTP 503 when the relay has `connections.max` (2000) open connections, is switched off (6.3), has
used up its traffic for the day (6.4) or is shutting down.
Every message is at most `messages.maxSize` (16 KB); a larger one closes the connection. The
relay sends a WebSocket ping every 25 s.

## 4. Control socket `/v1`

### 4.1 Handshake

There is one operation, **enter**: it joins the room with this name, or creates it when nobody is
in it. The relay speaks first:

```json
{"type":"welcome","version":"1.0.0"}
```

Then the client sends one JSON text message:

```json
{"type":"enter","room":"3f9a1c0e5b7d2a4886f0c1d2e3a4b5c6","name":"Alice"}
```

- **The room exists:** the client joins it and gets `joined` (below).
- **The room does not exist:** it has to be created, and that needs a proof of work (unless
  `rooms.proofOfWork` is 0). The relay answers, once per connection:

  ```json
  {"type":"proof","challenge":"<32 hex digits>","bits":18}
  ```

  and the client sends `enter` again, with the solution:

  ```json
  {"type":"enter","room":"3f9a1c0e5b7d2a4886f0c1d2e3a4b5c6","name":"Alice","pow":12345}
  ```

  If somebody else has created the room in the meantime, the second `enter` simply joins it (its
  `pow` is not looked at). If the room is still missing and `pow` is missing or wrong, the client
  gets the error `proof-of-work`.

The whole handshake, the proof of work included, must be done within `connections.joinTimeout`
(1 min) of connecting, else the connection is closed (and the address gets a strike).

- **Proof of work:** `pow` is a number n (0 to 2^53) such that SHA-256(challenge as 16 bytes ‖ n
  as 8 bytes big endian) starts with `bits` zero bits. That takes about 2^`bits` hashes: with the
  default `rooms.proofOfWork` 18 about a second in a browser, a few on a phone. A player pays it
  once per new room; a bot that opens thousands of rooms pays hours. The challenge is new for
  every connection, so a proof cannot be reused. A `pow` in the first `enter` proves nothing
  (there was no challenge yet) and is ignored.
- **It gets harder** when it has to: `bits` = `rooms.proofOfWork` + g + a, at most 3 more than
  `rooms.proofOfWork` (8 times the work).
  - g, for everybody: with n rooms created on the whole relay in the last 60 seconds and busy =
    `rooms.proofOfWorkBusy` (30): g = 0 while n < busy, 1 from busy, 2 from 2 × busy, 3 from
    4 × busy (g = floor(log2(n / busy)) + 1). `proofOfWorkBusy` 0: never.
  - a, for this address: with m rooms this address created in the last 10 minutes: a = m − 3,
    at least 0. So the first four rooms cost the normal price, the fifth 1 bit more, the sixth 2.
    Addresses in `bans.exempt` pay no a.

  The bits are fixed when the `proof` message is sent. Clients must take `bits` from the message.
- `room`: the room name. Up to 32 printable characters (more are cut off), whitespace collapsed
  to single spaces, compared ignoring case; the room keeps the spelling of its creator. An empty
  name is the error `protocol`. RunThemAll sends 32 hex digits derived from room name and
  password; any other text works the same.
- `name`: the member's name, up to 32 printable characters, trimmed; empty becomes `"Player"`.
- Unknown fields are ignored.

Answer on success:

```json
{"type":"joined","room":"3f9a1c0e5b7d2a4886f0c1d2e3a4b5c6","peer":123,"host":123,"token":"…","num":1,"version":"1.0.0"}
```

followed by a `members` message (4.3) to everybody in the room. `host` equal to `peer` tells the
client that it created the room.

### 4.2 Errors

`{"type":"error","code":"…","message":"…"}`, then the relay closes the connection. `message` is
English text that can be shown to the user.

| Code | Reason |
|---|---|
| `full` | the room has `rooms.maxMembers` members |
| `busy` | the room does not exist and the relay has `rooms.max` rooms (sent at once, before any proof of work) |
| `rate-limited` | too many attempts to enter (`perAddress.joinsPerMinute`) or new rooms (`perAddress.roomsPerMinute`) from this address, or `perAddress.maxRooms` (20) rooms of this address still open |
| `proof-of-work` | the second `enter` for a new room without a valid `pow` |
| `banned` | the address is banned; the message says until when (sent only while the address does not hammer the relay, otherwise HTTP 403) |
| `protocol` | no valid handshake: the first message is not `enter`, or the room name is empty |

### 4.3 In the room

| Direction | Message | Meaning |
|---|---|---|
| relay → all | `{"type":"members","room":…,"host":123,"members":[{"peer":123,"name":"Alice","host":true,"num":1}, …]}` | after every join and leave, in join order |
| client → relay | binary `[4 bytes target peer, big endian][payload]` | packet to one member, target 0: to all others |
| relay → client | binary `[4 bytes sender peer, big endian][payload]` | packet from a member |
| client → relay | `{"type":"msg","to":123,"data":<any JSON>}` | JSON message to one member, `to` 0: to all others |
| relay → client | `{"type":"msg","from":123,"data":<the same JSON>}` | JSON message from a member |
| client → relay | `{"type":"leave"}` | leaves the room (closing the socket does the same) |
| relay → client | `{"type":"bye","code":"…","message":"…"}` | the relay closes this connection now (4.4) |

- A packet or message to an unknown peer, or to the sender itself, is dropped.
- Packets and messages of one sender arrive in the order sent (one WebSocket per member); there is
  no order between different senders.
- Every member (and every Ethernet port) has a send queue of at most 256 messages and
  `connections.queue` (1 MB); when a receiver reads too slowly, the newest data for it is
  dropped. The same happens when all queues of the relay together hold `connections.queueTotal`
  (256 MB).
- `data` of messages is passed on unchanged and not interpreted; clients can put sealed data
  (e.g. base64) there.

### 4.4 Bye

Before the relay closes a control socket on its own account, it says why:

```json
{"type":"bye","code":"idle","message":"The room was closed because nothing happened in it for a long time."}
```

and then closes the WebSocket. `message` is one English sentence that can be shown to the player.

| Code | Reason | What a client can do |
|---|---|---|
| `idle` | nothing was passed on in the room for `rooms.idle` (30 min) | enter again when the player comes back |
| `expired` | the room is older than `rooms.ttl` (12 h) | enter again: the room is created anew |
| `restart` | the relay is shutting down (it sends this to every control socket, also to those not in a room yet) | connect again after a moment |

Data still waiting in the send queue of the connection is dropped. There is no `bye` when an
address is banned or the relay switches itself off hard (6.3): those connections just close. A
client without a `bye` and without an `error` lost the connection for another reason (network).

## 5. Ethernet port `/v1/eth`

For emulated PCs with a network card. The port belongs to the member whose token it presents and
closes when the member leaves. A member can open several ports.

- **The token** comes from `joined`. The client offers the WebSocket subprotocol
  `blindswitch.<token>` (header `Sec-WebSocket-Protocol`; in a browser:
  `new WebSocket(url, "blindswitch." + token)`), and the relay selects exactly this subprotocol in
  its answer. The token is not part of the URL: URLs end up in proxy logs and browser
  histories. `?token=` is not read. Without a known token the answer is HTTP 403 (and a strike).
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
- A port gets no `bye`: it closes with the member's control socket.

## 6. Limits and abuse protection

### 6.1 Limits

| Limit | Default | Over the limit |
|---|---|---|
| messages per member (control socket and ports together) | 600/s, bursts up to twice | dropped |
| bytes per member, counted as delivered (size × recipients: a broadcast to 7 costs 7 times) | 64 KB/s, reserve 8 MB | dropped |
| bytes per address, counted as delivered | 200 MB per hour | address banned at once |
| bytes of the whole relay, counted as delivered | 1 GB per UTC day | nobody new until 00:00 UTC (6.4) |
| message size | 16 KB | connection closed |
| members per room | 8 | `full` |
| rooms | 1000 | `busy` |
| room lifetime | 12 h | room closed, members get `bye` `expired` |
| time in a room without anything passed on | 30 min | room closed, members get `bye` `idle` |
| new rooms per address | 10/min | `rate-limited` |
| open rooms per address (created by it and not closed) | 20 | `rate-limited` |
| attempts to enter per address (one per connection) | 30/min | `rate-limited` |
| open connections of the whole relay (Ethernet ports of members are let in above it) | 2000 | HTTP 503 |
| TCP connections of the whole relay, WebSocket or not | `connections.max` + 256 | closed at once, without an answer |
| connections per address not in a room yet | 10 | HTTP 429 |
| time from connecting to being in a room | 1 min | connection closed |
| data waiting for one slow receiver | 1 MB | dropped |
| data waiting for all receivers together | 256 MB | dropped |
| new connections per address | 60/min | HTTP 429 |
| open connections per address | 20 | HTTP 429 |
| HTTP request header | 8 KB, sent within 10 s | connection closed |

"Passed on" for `rooms.idle` means: a packet, message or frame that went to at least one other
member (or to the DHCP server). A member that is alone in a room passes nothing on, so a room
with one member closes after `rooms.idle`. Somebody entering the room also counts.

The relay hands the traffic of a member to the limit per address and to the budget of the day
about once a second (or every 256 KB), not for every packet. So a ban for too much traffic can
come up to a second late.

### 6.2 Strikes and bans

An address gets a strike for: a rate limit hit (rooms, attempts to enter, connections), a broken
handshake (timeout, not JSON, not `enter`, empty room name), a missing or wrong proof of work, too
many open rooms, too many connections waiting outside a room, an unknown Ethernet token, and every
`messages.perSecond` messages or `traffic.perSecond` bytes dropped over the traffic limit (one
second's worth of flooding).

Strikes are a token bucket of `bans.strikes` (20) refilled over `bans.window` (10 min). When it is
empty the address is **banned**: its open connections are closed, new ones refused, for
`bans.time` (10 min); every further ban within 24 hours is `bans.factor` (3) times as long:
10 min, 30 min, 90 min, 4.5 h, 13.5 h, then `bans.max` (24 h). An address that causes more than
`traffic.volume` (200 MB) of delivered traffic within `traffic.volumeWindow` (1 h, a token bucket)
is banned the same way at once. `bans.always` lists addresses that are always refused,
`bans.exempt` addresses that are never limited or banned.

**IPv6.** An address is a /64 network, but some users have a whole /48: 65536 networks. When
`bans.ipv6Wide` (4) different /64 networks of the same /48 are banned at the same time, the whole
/48 is banned until the last of these bans ends: its open connections are closed and every
address in it is refused. In the ban list it is one more line, with the /48 as address and the
reason `4 networks of this /48 banned`. For auto-off (6.3) the /48 and its networks together
count as one ban. `ipv6Wide` 0 switches this off.

Every ban is appended as a JSON line to `bans.log` (default `bans.jsonl`):
`{"time","event":"ban","address","until","ban","reason"}` (`ban`: number of the ban of this address
within a day; missing for a /48). At the start the relay reads it again: running bans stay, and
bans of the last 24 hours count for longer bans. Entries older than `bans.keep` (24 h) are removed
(at the start and every hour), except bans that still run: addresses are personal data.

### 6.3 Auto-off

More than `autoOff.maxBans` (10) bans within `autoOff.window` (1 h) switch the relay off. With
`autoOff.mode` `"soft"` (default) running rooms go on (their members may still open Ethernet
ports), but nobody new gets in; with `"hard"` all connections are closed as well. New
connections are refused with HTTP 503, `/healthz` answers 503 with
`{"ok":false,"off":{"since","reason"}}`, the ban list gets `{"event":"auto-off","reason"}`, and
`autoOff.stateFile` (`auto-off.json`, the same `since` and `reason`) keeps it off over restarts.
Only the operator switches it on again: delete the state file and restart, or start with
`-unlock`. `maxBans` 0 disables auto-off.

### 6.4 Traffic of the day

The relay adds up all bytes it delivers (the same count as the limits per member: size ×
recipients) per UTC day; `/healthz` shows them as `trafficToday`. Over `traffic.perDay` (1 GB)
it takes no new control sockets until 00:00 UTC: they get HTTP 503 with a text that says so.
Running rooms go on, and their members may still open Ethernet ports, like after a soft auto-off;
but it ends by itself at midnight. Meanwhile `/healthz` answers 503 with
`{"ok":false,"budget":true}`. The count is kept in memory only: after a restart it starts at 0.
`perDay` 0: no limit.

## 7. Security model

- **What the relay sees:** connection addresses and times, room names as sent, member names as
  sent, who is in which room, sizes and timing of all data, packet contents and message data as
  sent, MAC addresses of frames. Clients decide how much of it is meaningful: RunThemAll sends a
  room ID derived from room name and password, the name "Player", and only sealed data (its
  scheme: [RunThemAll docs/multiplayer-encryption.md](https://github.com/Ralf1108/RunThemAll/blob/main/docs/multiplayer-encryption.md)).
- **Who gets into a room:** everybody who knows its name. The relay checks nothing else. A room
  name that can be guessed is an open room; a derived ID is as hard to guess as the secret in it.
  The relay limits guessing only by the limit of attempts to enter per address, and every wrong
  guess creates a room (with a proof of work) instead of telling that the room is missing.
  Clients that need more than that authenticate each other end to end.
- **What the relay stores:** on disk only the ban list (address, time, reason; removed after
  `bans.keep`) and the auto-off state. In memory: rooms, members, rate limit and ban state, the
  traffic of the day. Logs: bans with addresses, warnings; lines about rooms and peers (room
  names, peer IDs, traffic of a member) only with `log.rooms`.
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
- Before the first public release the handshake was different: `create` and `join` with room
  codes made by the relay, a `password` field checked by the relay, the proof of work challenge
  in `welcome`, and the Ethernet token in the URL (`?token=`). None of that exists any more:
  `create` and `join` get the error `protocol`, `password` is ignored like any unknown field.
