# BlindSwitch

A small WebSocket server that lets browsers talk to each other in **rooms**. Browsers cannot open
raw TCP or UDP sockets or accept connections, so every page sends its data to this relay, and the
relay passes it on to the other members of the same room: binary packets, small JSON messages,
and Ethernet frames through a virtual switch (with an optional DHCP server) for emulated PCs.

- One static binary, no database, no file storage, everything in memory.
- A pure switch: no game logic, **no gateway to the internet**. Data only goes between the members
  of a room.
- Rooms by name: whoever enters a name first creates the room, the others join it; up to 8
  members by default; the first member is the host. The relay knows **no passwords**: a room is
  its name. Clients that want a closed room put a secret into the name (RunThemAll sends an ID
  derived from room name and password).
- Built to be **untrusted**: clients should encrypt end to end, the relay never needs to look into
  packets and messages. It does not know what it passes on.
- Protected against abuse: rate limits per member and per address, connection limits, a proof of
  work for new rooms, a traffic budget per day, strikes and temporary bans
  ([Limits and bans](#limits-and-bans)).

Made for [RunThemAll](https://github.com/Ralf1108/RunThemAll) (DOS, Windows, console and PC
emulators in the browser playing over a virtual LAN), but nothing in it is specific to emulators:
any browser application that needs rooms and a packet relay can use it. The protocol is in
**[SPECIFICATION.md](SPECIFICATION.md)**.

Status: **beta**. Tested with two to three browsers per room, a load test with 3000 simulated
players, and a malicious-relay test of RunThemAll's end-to-end encryption; no long public operation yet.

## Run it

Build it with Go 1.24 or newer:

```sh
go build -o blindswitch .
./blindswitch                          # listens on :8090, plain WebSocket, default settings
./blindswitch -print-config > config.json   # all settings with their defaults, to edit
./blindswitch                          # now with config.json from the working directory
```

| Command line | Meaning |
|---|---|
| `-config FILE` | settings file (also `BLINDSWITCH_CONFIG`); default `config.json` in the working directory if it exists, else the defaults |
| `-print-config` | print the settings in effect as JSON and exit |
| `-unlock` | switch the relay on again after an [auto-off](#auto-off) (deletes the state file) |
| `-version` | print the version and exit |

Pages served over HTTPS can only use `wss://`. Either put the relay behind a reverse proxy that
adds TLS (Caddy, nginx, Traefik …) or give it a certificate (`tls` in config.json). Caddy example
(TLS certificate from Let's Encrypt automatically):

```
relay.example.org {
    reverse_proxy localhost:8090
}
```

A public relay behind such a proxy, used only by RunThemAll, needs just this `config.json`
(everything else keeps its default). The repository has it as `config.prod.json`, there with
`trustProxy` off until the relay is known to be reachable only through the proxy:

```json
{
  "origins": ["ralf1108.github.io"],
  "trustProxy": true
}
```

- `trustProxy`: rate limits and bans use the real client IP, the last entry of `X-Forwarded-For`
  (the one your proxy adds; entries before it come from the client and could be made up). Without
  it all clients behind the proxy count as one address; the relay logs a warning when it sees
  `X-Forwarded-For` then. Only switch it on when nobody can reach the relay directly (port bound to
  127.0.0.1, firewall): whoever can, sends any `X-Forwarded-For` and dodges limits and bans, or gets
  other addresses banned. Check from another computer that `http://your-server:8090/healthz` does
  not answer.
- `origins` keeps other **web pages** from using your relay in a browser. It does not stop programs
  outside a browser (they can send any `Origin` header); the traffic limits and bans below do.

Docker (settings, ban log and auto-off state in the volume `/data`):

```sh
docker build -t blindswitch .
docker run -d --restart unless-stopped -v blindswitch-data:/data -p 127.0.0.1:8090:8090 \
  --read-only --cap-drop ALL --security-opt no-new-privileges \
  --memory 512m --cpus 2 --pids-limit 100 blindswitch
```

Put `config.json` into the volume (`/data/config.json`), or start with `-config /path/in/container`.
The options lock the container in, so that even a bug in the relay can do little harm:

| Option | Effect |
|---|---|
| `-p 127.0.0.1:8090:8090` | only reachable from the server itself, i.e. through the reverse proxy; open only port 443 (and 80 for the certificate) in the firewall |
| `--read-only` | the container's files cannot be changed; only the volume `/data` is writable |
| `--cap-drop ALL` | no special Linux rights at all (the relay needs none, it runs as user 65534) |
| `--security-opt no-new-privileges` | nothing inside can gain rights later (setuid programs) |
| `--memory 512m` | at most 512 MB of RAM; more and Docker restarts it instead of the server running out |
| `--cpus 2` | at most 2 CPU cores, the rest of the server stays free |
| `--pids-limit 100` | at most 100 processes and threads in the container (the relay uses about 10–20); stops anything that would start processes without end. It does not limit the CPU |

With systemd instead of Docker the same: `DynamicUser=yes`, `ProtectSystem=strict`,
`StateDirectory=blindswitch`, `NoNewPrivileges=yes`, `MemoryMax=512M`, `CPUQuota=200%`, `TasksMax=100`.

For local development: `go run . -config config.dev.json` (any page, no limits for this computer,
no files written).

To stop it, send SIGINT (Ctrl+C) or SIGTERM: the relay tells every client why its connection ends
(a `bye` message, so the page can say "the relay is restarting" and come back by itself) and ends
within about a second. Rooms are in memory only: after a restart they are gone, the players
enter them again.

RunThemAll: click **Multiplayer** at the top right of the page and enter the relay address under
*Server* (`wss://relay.example.org`, or `ws://localhost:8090` for a local test).

### Settings (config.json)

Every setting, with its default ([config.example.json](config.example.json) is the same as a file).
Missing fields keep their default, unknown fields are an error. Durations as `"90s"`, `"10m"`,
`"12h"` (or a number of seconds), sizes as `"64KB"`, `"200MB"` (1024-based, or a number of bytes).

| Field | Default | Meaning |
|---|---|---|
| `listen` | `":8090"` | listen address |
| `tls.cert`, `tls.key` | `""` | certificate and key files for TLS without a reverse proxy |
| `origins` | `["*"]` | pages allowed to connect (host patterns, e.g. `"ralf1108.github.io"`, `"localhost:*"`); `"*"`: any |
| `trustProxy` | `false` | client IP from `X-Forwarded-For` (last entry) |
| `rooms.max` | `1000` | rooms at the same time |
| `rooms.maxMembers` | `8` | members per room |
| `rooms.ttl` | `"12h"` | a room is closed after this time |
| `rooms.idle` | `"15m"` | a room in which nothing was passed on for this time is closed (a forgotten browser tab); at least `"1m"`; `0`: never |
| `rooms.proofOfWork` | `18` | proof of work for a new room in bits: about 2^bits SHA-256 hashes, 18 ≈ 1 s in a browser (each bit more doubles it); it gets harder by up to 3 bits, see below; `0`: off |
| `rooms.proofOfWorkBusy` | `30` | from this many new rooms per minute on the whole relay the proof of work gets harder for everybody; `0`: never |
| `connections.max` | `2000` | open connections of the whole relay (control sockets and Ethernet ports); more get HTTP 503; also limits the TCP connections (to 256 more); `0`: no limit |
| `connections.joinTimeout` | `"1m"` | a connection that is not in a room after this time is closed (the proof of work included) |
| `connections.queue` | `"1MB"` | data waiting for one slow receiver (per connection); more is dropped like lost packets |
| `connections.queueTotal` | `"256MB"` | data waiting for all receivers together; more is dropped; at least `connections.queue`; `0`: no limit |
| `messages.maxSize` | `"16KB"` | largest message; a larger one closes the connection |
| `messages.perSecond` | `600` | messages per second per member (bursts up to twice; more is dropped like lost packets) |
| `traffic.perSecond` | `"64KB"` | bytes per second per member, counted as delivered (size times recipients) |
| `traffic.burst` | `"8MB"` | reserve per member above `perSecond`, for one-off transfers (a save state) |
| `traffic.volume` | `"200MB"` | traffic an address may cause within `volumeWindow` (delivered); more bans it at once; `0`: no limit |
| `traffic.volumeWindow` | `"1h"` | time window of `volume` |
| `traffic.perDay` | `"1GB"` | traffic of the whole relay per UTC day (delivered); over it nobody new gets in until 00:00 UTC, running games go on; `0`: no limit |
| `perAddress.roomsPerMinute` | `10` | new rooms per minute per address |
| `perAddress.joinsPerMinute` | `30` | attempts to enter a room per minute per address (one per connection, new room or not) |
| `perAddress.connectionsPerMinute` | `60` | new connections per minute per address |
| `perAddress.maxConnections` | `20` | open connections per address (control sockets and Ethernet ports); `0`: no limit |
| `perAddress.maxRooms` | `20` | rooms created by an address that are still open; `0`: no limit |
| `perAddress.maxWaiting` | `10` | connections of an address that are not in a room yet (so that a few addresses cannot fill `connections.max` with idle connections); `0`: no limit |
| `bans.strikes` | `20` | strikes within `bans.window` that ban an address; `0`: never ban for strikes |
| `bans.window` | `"10m"` | strikes are forgotten at this pace |
| `bans.time` | `"10m"` | first ban |
| `bans.factor` | `3` | every further ban of an address within a day this many times as long |
| `bans.max` | `"24h"` | longest ban |
| `bans.ipv6Wide` | `4` | IPv6: this many banned /64 networks of one /48 at the same time ban the whole /48; `0`: off |
| `bans.always` | `[]` | always refused: addresses or networks, e.g. `["203.0.113.7", "198.51.100.0/24"]` |
| `bans.exempt` | `[]` | never limited or banned, e.g. your own network |
| `bans.log` | `"bans.jsonl"` | ban list: every ban as a JSON line, read again at the start; `""`: none |
| `bans.keep` | `"24h"` | entries of the ban list are removed after this time (bans that still run stay); `0`: kept for ever |
| `autoOff.maxBans` | `10` | more bans than this within `autoOff.window` switch the relay off; `0`: never |
| `autoOff.window` | `"1h"` | time window of `maxBans` |
| `autoOff.mode` | `"soft"` | `"soft"`: running games go on, nobody new gets in; `"hard"`: every connection is closed |
| `autoOff.stateFile` | `"auto-off.json"` | records an auto-off, so it lasts over a restart; `""`: not kept |
| `log.rooms` | `false` | log lines about rooms and peers (joined, left with its traffic, closed, Ethernet port opened); off: only the start, bans, auto-off and warnings are logged |
| `lan` | `"192.168.77.0/24"` | network of every room for the DHCP server (/16 to /28); `"off"`: no DHCP |

`GET /healthz` answers `{"ok":true,"version":…,"rooms":…,"clients":…,"connections":…,"banned":…,"trafficToday":…,"proofOfWork":{"bits":18,"roomsLastMinute":…}}`
(`bits`: what a new room costs now; more than `rooms.proofOfWork` means the relay is busy)
for monitoring (`trafficToday`: bytes delivered since 00:00 UTC); after an auto-off HTTP 503 with
`"ok":false` and `"off":{"since":…,"reason":…}`, over the traffic budget of the day HTTP 503 with
`"ok":false` and `"budget":true`.

### Limits and bans

Traffic is counted where it costs: as bytes **delivered**, i.e. the size of a packet times the
members it goes to. A broadcast in a room of 8 costs 7 times its size, so nobody can multiply
traffic through a room.

What games really need, measured with two players (bytes delivered per player, encrypted):

| Game | Traffic |
|---|---|
| Doom, Heretic (IPX, 35 packets per second to every other player) | 3.3 KB/s; with 4 players ~10 KB/s, ~40 MB per hour |
| NES / SNES lockstep (inputs every frame, the save state once at the start) | 1.2–1.9 KB/s; the SNES state 76 KB in all |
| Duke Nukem 3D | 0.8 KB/s |
| Tiny Core PCs, ping | below 0.1 KB/s |

So the defaults: **64 KB/s per member** (5 times Doom with 4 players), a reserve of **8 MB** for
one-off transfers such as a save state or an OpenTTD map, and **200 MB per hour per address**
(5 times a Doom player; a LAN party of four Doom players behind one router stays below it). An
address over `traffic.volume` is banned at once. Copying files between emulated PCs is slowed down to
64 KB/s; that is intended.

Per member the relay drops traffic over `messages.perSecond` / `traffic.perSecond` (like lost
packets); per address it limits new rooms, open rooms, attempts to enter, new connections, open
connections and connections still waiting outside a room (`perAddress`). An address is an IPv4 address or an IPv6 /64 network (one home or
phone connection). Rejected connections get HTTP 429. The whole relay takes at most
`connections.max` (2000) connections (HTTP 503 above): measured, 2000 game members need about 3
CPU cores and 300 Mbit/s (see Performance); on a small server with 1–2 cores 1000 is a better
value. A PC in a room uses two connections (control socket and Ethernet port).

**Raw connections.** `connections.max` counts WebSockets. Below them the relay takes at most
`connections.max` + 256 TCP connections at the same time (more are closed at once), reads at most
8 KB of request headers, waits at most 10 seconds for them, and closes connections that are no
WebSocket after 60 idle seconds. So connections that never ask for anything cannot use up the
server. Behind a reverse proxy the proxy should limit connections too.

**Proof of work.** Before a new room is created the browser has to solve a small puzzle from the
relay: find a number whose SHA-256 hash with a random challenge starts with 18 zero bits. That is
about 260,000 hashes, about a second on a computer and a few seconds on a phone, once per room. A
bot that wants to open thousands of rooms pays hours of CPU time. Entering a room that exists needs
no proof: the relay asks for it (message `proof`) only when the room has to be created.

The puzzle **gets harder** when it has to, by up to 3 bits (8 times the work):

| When | More bits |
|---|---|
| the whole relay created `rooms.proofOfWorkBusy` (30) or more rooms in the last minute | 1; from 60 rooms 2; from 120 rooms 3: for everybody |
| this address already created more than 3 rooms in the last 10 minutes | 1 for every room more than 3: the fifth room costs 1 bit more, the sixth 2, from the seventh 3 (not for `bans.exempt`) |

A wave of new rooms slows itself down that way, and players who open a room or two never notice.
With `rooms.proofOfWork` 22 (the maximum) the hardest puzzle has 25 bits; that takes longer than
`connections.joinTimeout` on most devices, so keep the base value well below.

**Traffic of the day.** A rented server has a traffic allowance. The relay adds up everything it
delivers per UTC day (`trafficToday` in `/healthz`). Over `traffic.perDay` (1 GB, about 10 Doom
players for 3 hours; a small start for testing, raise it for real use) it takes no new players until 00:00 UTC (HTTP 503 with a text that says
so, `/healthz` 503 with `"budget":true`); games that already run go on, and their members may
still plug in their PCs' network cards. It ends by itself at midnight, and the log gets one line
when it starts and one when it ends. The count is kept in memory only: **a restart starts it at
0**, so restarting several times a day lets through more than the budget.

**Idle rooms.** A room in which nothing was passed on for `rooms.idle` (15 minutes) is closed:
no packet, message or frame went from one member to another, and nobody entered. That is a
browser tab somebody forgot, or a player waiting alone for more than a quarter of an hour. The members
get a `bye` message that says why (also when a room reaches `rooms.ttl`), so the page can tell
the player instead of just showing a lost connection.

Addresses that overdo it collect **strikes** (`guard.go`):

| Strike | When |
|---|---|
| rate limit | a new room or an attempt to enter, a new, an open or a waiting connection over the `perAddress` limits |
| invalid | a broken handshake (not in a room within `connections.joinTimeout`, garbage, not `enter`, no room name), a missing or wrong proof of work, too many open rooms, an unknown Ethernet token |
| flooding | for every second's worth of traffic dropped over the limit (`messages.perSecond` messages or `traffic.perSecond` bytes) |
| volume | more than `traffic.volume` within `traffic.volumeWindow`: banned at once, without strikes (the relay adds up a member's traffic about once a second, so up to a second late) |

Strikes run out at `bans.strikes` per `bans.window` (a token bucket). More strikes than that
**ban** the address: all its open connections are closed at once, new ones are refused for
`bans.time`, every further ban within a day `bans.factor` times as long (10 min, 30 min, 90 min,
4.5 h, 13.5 h, then `bans.max` 24 h). A control
socket of a banned address gets an error message with the end of the ban, e.g. "This address is
blocked until 15:04 UTC (missing proof of work). Please try again later."; Ethernet ports and addresses
that keep trying get a plain HTTP 403. `bans.always` blocks addresses for good, `bans.exempt` never limits them (members behind one
router share an address: a LAN party on its own relay can exempt its network).

**IPv6.** The relay counts an IPv6 /64 network as one address. Some providers hand out a whole
/48, that is 65536 such networks: enough to get banned again and again, each time from a fresh
one. So when `bans.ipv6Wide` (4) networks of one /48 are banned at the same time, the whole /48
is banned until the last of these bans ends: its open connections are closed, every address in
it is refused. The ban list gets one more line with the /48 as address and the reason
`4 networks of this /48 banned`, so it survives a restart like every ban. For
[auto-off](#auto-off) the /48 and its networks count as one ban: one offender cannot switch the
relay off.

**Ban list.** Every ban goes to the log
(`guard: 203.0.113.7 banned for 10m0s (invalid requests, ban 1 today), 2 connection(s) closed`) and,
as one JSON line, to `bans.log` (`bans.jsonl`), the list of addresses that misbehaved:

```json
{"time":"2026-11-28T17:05:12Z","event":"ban","address":"203.0.113.7","until":"2026-11-28T17:15:12Z","ban":1,"reason":"invalid requests"}
```

At the start the relay reads the list again: bans that still run stay in force, and earlier bans
of the last 24 hours count for the longer bans of repeat offenders. Entries older than
`bans.keep` (24 hours) are removed at the start and every hour (addresses are personal data);
bans that still run stay. Nothing else is kept on disk.

### Auto-off

Normal use causes no bans at all. If more than `autoOff.maxBans` (10) addresses are banned within
`autoOff.window` (1 hour), something is very wrong (an attack with many addresses), and the relay
**switches itself off**: every new connection is refused with HTTP 503, the ban list gets
`{"event":"auto-off",…}`, the log
`guard: AUTO-OFF: 11 bans within 1 hour. New connections refused, the 37 open one(s) go on …`, and
`/healthz` answers 503, so monitoring notices.

By default (`autoOff.mode` `"soft"`) games that already run **go on**: their members stay
connected and may still plug in their PCs' network cards; banned addresses are thrown out as
always. Only nobody new gets in. With `"hard"` every connection is closed as well. The state file (`auto-off.json`) keeps it off after
a restart. To switch it on again, look at the ban list, then delete `auto-off.json` and restart, or
restart with `-unlock`.

This trades availability for safety: whoever can get more than 10 addresses banned within an hour
can stop new games on purpose (the soft mode at least keeps running games alive). Raise
`maxBans`, or set it to `0`, if availability matters more.

Normal use collects no strikes: tested with RunThemAll's multiplayer demos, PCs and console games
(`banned: 0` afterwards, no data dropped).

**Log.** By default the relay logs little: its start, bans, auto-off, the traffic budget and
warnings. Nothing about rooms and players: who played when is nobody's business, and a busy relay
would fill the disk. With `log.rooms` it also logs every room and peer (joined, left, closed,
Ethernet port opened), and when a member leaves, what it cost:
`peer 1875026791 left (57s, 1473 messages, sent 164.6 KB, delivered 164.3 KB (2.9 KB/s), 0 dropped)`.
That is useful to measure what a game needs.

## Performance

Measured with `loadtest/` on one PC (AMD Ryzen 7 7800X3D, Windows 11, loopback). The test
clients ran on the same machine and used part of the CPU; Linux is usually faster.

| Test | Result |
|---|---|
| one sender → one receiver, 64 / 512 / 1400 B packets | ~114,000 packets/s each = 7 / 59 / 159 MB/s payload |
| 8 pairs at once, 512 B | ~225,000 packets/s = 115 MB/s (saturated) |
| round trip through the relay | below 0.6 ms (p99 0.54 ms) |
| game-like: rooms of 4, every member 35 packets/s × 100 B to the 3 others | |
| – 1000 members | 100 % delivered, delay median 1.0 ms, p99 6.5 ms, relay ~1.3 CPU cores |
| – 2000 members | 100 %, median 2.0 ms, p99 16 ms, ~2.8 cores |
| – 3000 members | 99.9 %, median 6.9 ms, p99 44 ms, ~4.3 cores |
| – 4000 members | overloaded (with the test clients on the same machine): 91 %, median 265 ms |

So one relay core carries roughly 70,000 delivered packets per second, about 700 members of a
game like this. On a rented server the network is usually the limit first: such a member needs
about 10 KB/s down and 3.5 KB/s up (plus TCP/WebSocket overhead, about half again for 100 B
packets), 1000 members about 150 Mbit/s.

Over the limits a member's packets are dropped (the relay never blocks); a receiver that reads
too slowly loses packets from its queue (256 messages, at most `connections.queue` 1 MB, and all
queues together at most `connections.queueTotal` 256 MB).

```sh
./blindswitch -config loadtest/config.json    # :8091, no limits for this computer, no proof of work
go run ./loadtest -mode game -rooms 250 -members 4 -rate 35 -size 100
```

## Development

```sh
go vet ./... && go test ./...
```

The tests start the relay in-process and check rooms, the proof of work, limits, bans, packets,
the switch and DHCP. Clients that encrypt can be tested against a running relay; RunThemAll's tests
(`npm run test:netplay` there) include a malicious relay that attacks the encryption.

Local relay for development: `go run . -config config.dev.json`. The version comes from the build: `go build -ldflags "-X main.Version=1.2.3"`.

## Releases

`.github/workflows/` holds a CI workflow (vet, test, build on every push) and a release workflow:
a tag `v*` builds binaries for Linux, Windows and macOS (amd64 and arm64) with the tag as
version, attaches them with checksums to a GitHub release, and pushes a Docker image to the
GitHub container registry (`ghcr.io/<owner>/<repo>:<version>` and `:latest`). The workflows only
run when this directory is the root of its own repository (see [MOVING.md](MOVING.md)).

## Licence

MIT, see [LICENSE](LICENSE). Dependency: [coder/websocket](https://github.com/coder/websocket) (ISC).
