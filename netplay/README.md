# Netplay relay

A small WebSocket server that lets browsers talk to each other in **rooms**. Browsers cannot open
raw TCP or UDP sockets or accept connections, so every page sends its data to this relay, and the
relay passes it on to the other members of the same room: binary packets, small JSON messages,
and Ethernet frames through a virtual switch (with an optional DHCP server) for emulated PCs.

- One static binary, no database, no file storage, everything in memory.
- A pure switch: no game logic, **no gateway to the internet**. Data only goes between the members
  of a room.
- Rooms by name (optionally with a password) or by a generated code; up to 8 members by default;
  the first member is the host.
- Built to be **untrusted**: clients should encrypt end to end, the relay never needs to look into
  packets and messages. It does not know what it passes on.
- Protected against abuse: rate limits per member and per address, connection limits, strikes and
  temporary bans ([Limits and bans](#limits-and-bans)).

Made for [RunThemAll](https://github.com/Ralf1108/RunThemAll) (DOS, Windows, console and PC
emulators in the browser playing over a virtual LAN), but nothing in it is specific to emulators:
any browser application that needs rooms and a packet relay can use it. The protocol is in
**[SPECIFICATION.md](SPECIFICATION.md)**.

Status: **beta**. Tested with two to three browsers per room, a load test with 3000 simulated
players, and a malicious-relay test of RunThemAll's end-to-end encryption; no long public operation yet.

## Run it

Build it with Go 1.24 or newer:

```sh
go build -o netplay .
./netplay                         # listens on :8090, plain WebSocket
```

Pages served over HTTPS can only use `wss://`. Either put the relay behind a reverse proxy that
adds TLS (Caddy, nginx, Traefik …) or give it a certificate:

```sh
./netplay -addr :443 -tls-cert fullchain.pem -tls-key privkey.pem
```

Caddy example (TLS certificate from Let's Encrypt automatically):

```
relay.example.org {
    reverse_proxy localhost:8090
}
```

Start the relay with `-trust-proxy` behind a proxy, so that rate limits and bans use the real
client IP: the last entry of `X-Forwarded-For`, the one your proxy adds (entries before it come
from the client and could be made up). Without `-trust-proxy` all clients behind the proxy count
as one address; the relay logs a warning when it sees `X-Forwarded-For` then.

Allow only the pages that should use your relay, e.g. `-origins ralf1108.github.io,localhost:*`
(default `*`: any page).

Docker:

```sh
docker build -t netplay-relay .
docker run -p 8090:8090 netplay-relay
```

RunThemAll: click **Multiplayer** at the top right of the page and enter the relay address under
*Server* (`wss://relay.example.org`, or `ws://localhost:8090` for a local test).

### Options

| Flag | Environment | Default | Meaning |
|---|---|---|---|
| `-addr` | `NETPLAY_ADDR` | `:8090` | listen address |
| `-tls-cert`, `-tls-key` | `NETPLAY_TLS_CERT`, `NETPLAY_TLS_KEY` | – | TLS without a reverse proxy |
| `-origins` | `NETPLAY_ORIGINS` | `*` | pages allowed to connect, e.g. `ralf1108.github.io,localhost:*` |
| `-trust-proxy` | `NETPLAY_TRUST_PROXY=1` | off | client IP from `X-Forwarded-For` (last entry) |
| `-max-rooms` | | 1000 | rooms at the same time |
| `-max-members` | | 8 | members per room |
| `-max-message` | | 16384 | largest message in bytes |
| `-room-ttl` | | 12h | a room is closed after this time |
| `-msg-rate` | | 600 | messages per second per member (bursts up to twice; more is dropped like lost packets) |
| `-byte-rate` | | 65536 | bytes per second per member, counted as delivered: size times recipients |
| `-byte-burst` | | 8388608 | reserve of bytes per member above `-byte-rate`, for one-off transfers (a save state) |
| `-create-rate` | | 10 | new rooms per minute per address |
| `-join-rate` | | 30 | join attempts per minute per address |
| `-max-conns-per-ip` | | 20 | open connections per address (control sockets and Ethernet ports), 0: no limit |
| `-conn-rate` | | 60 | new connections per minute per address |
| `-ban-strikes` | | 20 | strikes within `-ban-window` that ban an address, 0: never ban |
| `-ban-window` | | 10m | strikes are forgotten at this pace (20 per 10 minutes) |
| `-ban-time` | | 10m | first ban |
| `-ban-factor` | | 3 | every further ban of an address within a day this many times as long |
| `-ban-max` | | 24h | longest ban |
| `-ban` | `NETPLAY_BAN` | – | always refused: addresses or networks, e.g. `203.0.113.7,198.51.100.0/24` |
| `-ban-exempt` | `NETPLAY_BAN_EXEMPT` | – | never limited or banned, e.g. your own network |
| `-volume` | `NETPLAY_VOLUME` | 200MB | traffic an address may cause in `-volume-window` (bytes delivered); more bans it at once; `0`: no limit |
| `-volume-window` | | 1h | time window of `-volume` |
| `-lan` | `NETPLAY_LAN` | `192.168.77.0/24` | network of every room for the DHCP server (/16 to /28); `off`: no DHCP |
| `-version` | | | print the version and exit |

`GET /healthz` answers `{"ok":true,"version":…,"rooms":…,"clients":…,"banned":…}` for monitoring.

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
address over `-volume` is banned at once. Copying files between emulated PCs is slowed down to
64 KB/s; that is intended.

Per member the relay drops traffic over `-msg-rate` / `-byte-rate` (like lost packets); per
address it limits new rooms (`-create-rate`), join attempts (`-join-rate`), new connections
(`-conn-rate`) and open connections (`-max-conns-per-ip`). An address is an IPv4 address or an
IPv6 /64 network (one home or phone connection). Rejected connections get HTTP 429.

Addresses that overdo it collect **strikes** (`guard.go`):

| Strike | When |
|---|---|
| rate limit | a room or join attempt over `-create-rate` / `-join-rate`, a connection over `-conn-rate` or `-max-conns-per-ip` |
| guessing | a wrong password, a room code that does not exist |
| invalid | a broken handshake (nothing or garbage within 15 s), an unknown Ethernet token |
| flooding | for every second's worth of traffic dropped over the limit (`-msg-rate` messages or `-byte-rate` bytes) |
| volume | more than `-volume` in `-volume-window`: banned at once, without strikes |

Strikes run out at `-ban-strikes` per `-ban-window` (a token bucket). More strikes than that **ban**
the address: all its open connections are closed at once, new ones are refused for `-ban-time`,
every further ban within a day `-ban-factor` times as long (10 min, 30 min, 90 min, 4.5 h,
13.5 h, then `-ban-max` 24 h). A control
socket of a banned address gets an error message with the end of the ban, e.g. "This address is
blocked until 15:04 UTC (wrong passwords). Please try again later."; Ethernet ports and addresses
that keep trying get a plain HTTP 403. Bans are logged
(`guard: 203.0.113.7 banned for 10m0s (wrong passwords, ban 1 today), 2 connection(s) closed`) and
kept in memory only; a restart forgets them. `-ban` blocks addresses for good, `-ban-exempt`
never limits them (members behind one router share an address: a LAN party on its own relay can
exempt its network).

Normal use collects no strikes: tested with RunThemAll's multiplayer demos, PCs and console games
(`banned: 0` afterwards, no data dropped). When a member leaves, the relay logs what it cost:
`peer 1875026791 left (57s, 1473 messages, sent 164.6 KB, delivered 164.3 KB (2.9 KB/s), 0 dropped)`.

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
too slowly loses packets from its queue of 256.

```sh
./netplay -addr :8091 -ban-exempt 127.0.0.0/8,::1 -msg-rate 1e9 -byte-rate 1e12 -create-rate 1e6 -join-rate 1e6 -max-rooms 100000
go run ./loadtest -mode game -rooms 250 -members 4 -rate 35 -size 100
```

## Development

```sh
go vet ./... && go test ./...
```

The tests start the relay in-process and check rooms, passwords, limits, bans, packets, the switch
and DHCP. Clients that encrypt can be tested against a running relay; RunThemAll's tests
(`npm run test:netplay` there) include a malicious relay that attacks the encryption.

The version comes from the build: `go build -ldflags "-X main.Version=1.2.3"`.

## Releases

`.github/workflows/` holds a CI workflow (vet, test, build on every push) and a release workflow:
a tag `v*` builds binaries for Linux, Windows and macOS (amd64 and arm64) with the tag as
version, attaches them with checksums to a GitHub release, and pushes a Docker image to the
GitHub container registry (`ghcr.io/<owner>/<repo>:<version>` and `:latest`). The workflows only
run when this directory is the root of its own repository (see [MOVING.md](MOVING.md)).

## Licence

MIT, see [LICENSE](LICENSE). Dependency: [coder/websocket](https://github.com/coder/websocket) (ISC).
