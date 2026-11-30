package main

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net"
	"net/http"
	"net/netip"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/coder/websocket"
)

// Config holds the settings of a relay, read from config.json (config.go).
type Config struct {
	Addr       string
	TLSCert    string
	TLSKey     string
	Origins    []string
	TrustProxy bool

	MaxRooms   int
	MaxMembers int
	MaxMessage int
	RoomTTL    time.Duration
	// A room in which nothing was passed on for RoomIdle is closed: a forgotten browser tab
	// should not hold a room (and its connections) until RoomTTL. 0: never.
	RoomIdle time.Duration

	// Traffic per client: messages per second (bursts up to twice as much), bytes delivered per
	// second (sent times recipients) with a reserve of ByteBurst for one-off transfers (a save
	// state when a console game starts).
	MsgPerSec  float64
	BytePerSec float64
	ByteBurst  float64

	// Per IP address: rooms created and join attempts per minute, rooms open at the same time
	// (created by the address and not closed yet; 0: no limit).
	CreatePerMin  float64
	JoinPerMin    float64
	MaxRoomsPerIP int
	// Connections of an address that are not in a room yet (solving the proof of work): without
	// this limit a few addresses could fill connections.max with idle connections. 0: no limit.
	MaxWaitingPerIP int

	// A connection must be in a room within JoinTimeout. QueueBytes: data waiting for a slow
	// receiver, per connection; more is dropped like lost packets (0: only the 256 message queue).
	// QueueTotal: the same for all connections together, so that many slow receivers cannot use
	// up the memory (0: no limit).
	JoinTimeout time.Duration
	QueueBytes  int64
	QueueTotal  int64

	// Proof of work before a new room: the browser has to find a number whose SHA-256 hash with
	// the relay's challenge starts with PowBits zero bits (about 2^PowBits hashes; 18: about a
	// second). It costs a player a second, a bot that opens thousands of rooms hours. 0: off.
	// It gets harder, by up to 3 bits, when the relay is busy (PowBusy or more new rooms within
	// a minute; 0: never) and for an address that opens many rooms, see powBits.
	PowBits int
	PowBusy int

	// DayBytes: bytes the whole relay delivers per UTC day; over it nobody new gets in until
	// midnight UTC (0: no limit). A rented server has a traffic allowance.
	DayBytes int64

	// LogRooms: log lines about rooms and peers (joined, left, closed). Off by default: the log
	// of a public relay should not record who played when.
	LogRooms bool

	// Network of every room for the DHCP server (PCs with a network card); invalid: no DHCP.
	LAN netip.Prefix

	// Connections per address, strikes and bans (guard.go).
	Guard GuardConfig
}

func DefaultConfig() Config {
	return Config{
		Addr:       ":8090",
		Origins:    []string{"*"}, // any page; a public relay should name its pages
		MaxRooms:   1000,
		MaxMembers: 8,
		MaxMessage: 16 * 1024,
		RoomTTL:    12 * time.Hour,
		RoomIdle:   15 * time.Minute,
		// Measured (2 players, bytes delivered per player): Doom and Heretic 3.3 KB/s, NES lockstep
		// 1.5 KB/s, Duke Nukem 3D 0.8 KB/s. Doom with 4 players: ~10 KB/s per player.
		MsgPerSec:       600,
		BytePerSec:      64 << 10,
		ByteBurst:       8 << 20,
		CreatePerMin:    10,
		JoinPerMin:      30,
		MaxRoomsPerIP:   20,
		MaxWaitingPerIP: 10, // a LAN party of 8 entering at the same moment
		JoinTimeout:     time.Minute,
		QueueBytes:      1 << 20,   // save states go in windows of ~400 KB (ejs-netplay.js)
		QueueTotal:      256 << 20, // far more than 2000 connections ever have waiting in normal use
		PowBits:         18,
		PowBusy:         30,
		DayBytes:        1 << 30, // for a start: about 10 Doom players (10 KB/s each) for 3 hours
		LAN:             netip.MustParsePrefix("192.168.77.0/24"),
		Guard: GuardConfig{
			MaxConns:      2000,
			MaxConnsPerIP: 20, // a LAN party of 8 behind one router: control socket + Ethernet port each
			ConnPerMin:    60,
			BanStrikes:    20,
			BanWindow:     10 * time.Minute,
			BanTime:       10 * time.Minute,
			BanFactor:     3, // 10 min, 30 min, 90 min, 4.5 h, 13.5 h, 24 h
			BanMax:        24 * time.Hour,
			VolumeBytes:   200 << 20, // per address and hour: Doom with 4 players ~40 MB per player
			VolumeWindow:  time.Hour,
			BanLog:        "bans.jsonl",
			AutoOffBans:   10, // normal use causes no bans at all
			AutoOffWindow: time.Hour,
			AutoOffSoft:   true, // running rooms go on, nobody new gets in
			StateFile:     "auto-off.json",
			BanKeep:       24 * time.Hour,
			IPv6Wide:      4,
		},
	}
}

// Hub knows all rooms. Room names and peer IDs are unique per hub.
type Hub struct {
	cfg     Config
	mu      sync.Mutex
	rooms   map[string]*Room
	peers   map[uint32]*Client
	tokens  map[string]*Client
	clients map[*Client]struct{} // every control socket, also before it is in a room (Shutdown)
	creates *IPLimiter
	joins   *IPLimiter
	guard   *Guard
	owned   map[string]int // open rooms per address (ipKey of the creator)
	waiting map[string]int // connections per address that are not in a room yet

	// When rooms were created, for the proof of work that gets harder (powBits): the newest ones
	// of the whole relay and of every address. Only as many as the hardest proof needs.
	created   []time.Time
	createdBy map[string][]time.Time

	queued  atomic.Int64 // bytes waiting in all out queues, see Config.QueueTotal
	budget  dayBudget
	closing atomic.Bool // Shutdown: no new connections

	proxyWarning sync.Once
}

func NewHub(cfg Config) *Hub {
	return &Hub{
		cfg:       cfg,
		rooms:     map[string]*Room{},
		peers:     map[uint32]*Client{},
		tokens:    map[string]*Client{},
		clients:   map[*Client]struct{}{},
		creates:   NewIPLimiter(cfg.CreatePerMin/60, cfg.CreatePerMin),
		joins:     NewIPLimiter(cfg.JoinPerMin/60, cfg.JoinPerMin),
		guard:     NewGuard(cfg.Guard),
		owned:     map[string]int{},
		waiting:   map[string]int{},
		createdBy: map[string][]time.Time{},
		budget:    dayBudget{limit: cfg.DayBytes},
	}
}

// logRoom logs a line about a room or a peer, if the operator wants them (Config.LogRooms).
func (h *Hub) logRoom(format string, args ...any) {
	if h.cfg.LogRooms {
		log.Printf(format, args...)
	}
}

// reserve counts n bytes that are about to wait in an out queue against QueueTotal; false: no
// room, the data is dropped. Whoever takes the data out of the queue gives the bytes back.
func (h *Hub) reserve(n int64) bool {
	if h.queued.Add(n) > h.cfg.QueueTotal && h.cfg.QueueTotal > 0 {
		h.queued.Add(-n)
		return false
	}
	return true
}

// account hands traffic a client caused (bytes delivered) to the limit per address and to the
// budget of the day. Clients collect their traffic and call this about once a second (see
// traffic.add): both take a lock shared by the whole relay, too costly for every packet.
func (h *Hub) account(ip string, n int64) {
	if n <= 0 {
		return
	}
	h.guard.Volume(ip, n)
	h.budget.add(n, time.Now())
}

// dayBudget counts the bytes the relay delivered today (UTC). Over the limit the relay takes
// no new connections until the day ends; running games go on. In memory only: a restart starts
// at 0.
type dayBudget struct {
	limit int64 // 0: none

	mu   sync.Mutex
	day  int64 // days since 1970, UTC
	used int64
	over bool
}

// roll starts a new day when the date has changed (b.mu held).
func (b *dayBudget) roll(now time.Time) {
	day := now.Unix() / 86400
	if day == b.day {
		return
	}
	if b.over {
		log.Print("traffic: a new day (UTC) has begun, the relay takes new connections again")
	}
	b.day, b.used, b.over = day, 0, false
}

func (b *dayBudget) add(n int64, now time.Time) {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.roll(now)
	b.used += n
	if b.limit > 0 && !b.over && b.used > b.limit {
		b.over = true
		log.Printf("traffic: the budget of %s for today is used up: no new connections until 00:00 UTC, running games go on", formatSize(b.limit))
	}
}

// state: bytes delivered today, and whether that is over the budget.
func (b *dayBudget) state(now time.Time) (used int64, over bool) {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.roll(now)
	return b.used, b.over
}

const budgetText = "The relay has used up its traffic for today and takes no new players until 00:00 UTC (running games go on). Please try again tomorrow."

// Room is one virtual network segment.
type Room struct {
	code    string // the name as its creator wrote it (RunThemAll: an ID derived from name and password)
	key     string // in Hub.rooms: the name in upper case
	created time.Time
	owner   string       // ipKey of the address that created it ("" for exempt addresses)
	active  atomic.Int64 // when something was last passed on (Unix nanoseconds), see Config.RoomIdle

	mu      sync.Mutex
	members map[uint32]*Client
	order   []uint32 // join order; the first one is the host
	sw      *Switch
}

// Client is one browser connected to the control socket.
type Client struct {
	hub   *Hub
	peer  uint32
	name  string
	token string // lets the same browser open an Ethernet port (v86) in its room
	num   int    // 1..: number in the room, the smallest free one (addresses of virtual networks)
	room  *Room
	out   chan outMsg
	ports []*EthPort
	quota *Bucket
	bytes *Bucket
	done  chan struct{}
	once  sync.Once
	bye   []byte // last message when the relay closes the connection itself; set before done closes

	flushed   chan struct{} // closed when the write loop has sent the bye, or has ended (Shutdown waits for it)
	flushOnce sync.Once

	ip       string       // for the guard
	queued   atomic.Int64 // bytes waiting in out, see Config.QueueBytes
	traffic  traffic
	overMu   sync.Mutex
	overMsgs float64 // dropped over the limit since the last strike
	overB    float64
}

// traffic of one client: bytes it sent, and bytes the relay delivered because of it (sent
// times recipients), logged when it leaves so operators see what real use costs.
type traffic struct {
	mu       sync.Mutex
	start    time.Time
	in, out  int64
	messages int64
	dropped  int64 // messages over the limits

	// Cost not yet handed to Hub.account, and when that was last done.
	pending int64
	handed  time.Time
}

// The cost of a client goes to Hub.account when this much has gathered or this much time has
// passed. So the ban for too much traffic (traffic.volume) can come up to a second late.
const (
	accountBytes = 256 << 10
	accountEvery = time.Second
)

// add counts one message. due > 0: this much cost is to be handed to Hub.account now.
func (t *traffic) add(in, out, cost int) (due int64) {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.in += int64(in)
	t.out += int64(out)
	t.messages++
	t.pending += int64(cost)
	now := time.Now()
	if t.pending < accountBytes && now.Sub(t.handed) < accountEvery {
		return 0
	}
	t.handed = now
	due, t.pending = t.pending, 0
	return due
}

// take: the cost not handed over yet (the client leaves).
func (t *traffic) take() int64 {
	t.mu.Lock()
	defer t.mu.Unlock()
	due := t.pending
	t.pending = 0
	return due
}

func (t *traffic) String() string {
	t.mu.Lock()
	defer t.mu.Unlock()
	d := time.Since(t.start).Round(time.Second)
	secs := max(d.Seconds(), 1)
	return fmt.Sprintf("%v, %d messages, sent %s, delivered %s (%s/s), %d dropped", d, t.messages,
		formatBytes(t.in), formatBytes(t.out), formatBytes(int64(float64(t.out)/secs)), t.dropped)
}

func formatBytes(n int64) string {
	switch {
	case n >= 1<<20:
		return fmt.Sprintf("%.1f MB", float64(n)/(1<<20))
	case n >= 1<<10:
		return fmt.Sprintf("%.1f KB", float64(n)/(1<<10))
	}
	return fmt.Sprintf("%d B", n)
}

// overLimit counts data dropped over the traffic limit (control socket and Ethernet ports
// together). Every second's worth of excess (MsgPerSec messages or BytePerSec bytes) is a
// strike: a client that floods the relay for a while gets banned.
func (c *Client) overLimit(size int) {
	cfg := &c.hub.cfg
	c.overMu.Lock()
	c.overMsgs++
	c.overB += float64(size)
	strike := c.overMsgs >= cfg.MsgPerSec || c.overB >= cfg.BytePerSec
	if strike {
		c.overMsgs, c.overB = 0, 0
	}
	c.overMu.Unlock()
	if strike {
		c.hub.guard.Strike(c.ip, "traffic far over the limit")
	}
}

type outMsg struct {
	binary bool
	data   []byte
}

// --- protocol (see SPECIFICATION.md) ------------------------------------------

type ctrlIn struct {
	Type string          `json:"type"`
	Room string          `json:"room,omitempty"`
	Name string          `json:"name,omitempty"`
	Pow  uint64          `json:"pow,omitempty"` // enter: proof of work for a new room
	To   uint32          `json:"to,omitempty"`
	Data json.RawMessage `json:"data,omitempty"`
}

type member struct {
	Peer uint32 `json:"peer"`
	Name string `json:"name"`
	Host bool   `json:"host"`
	Num  int    `json:"num"`
}

type ctrlOut struct {
	Type    string          `json:"type"`
	Room    string          `json:"room,omitempty"`
	Peer    uint32          `json:"peer,omitempty"`
	Token   string          `json:"token,omitempty"`
	Host    uint32          `json:"host,omitempty"`
	Num     int             `json:"num,omitempty"`
	Members []member        `json:"members,omitempty"`
	From    uint32          `json:"from,omitempty"`
	Data    json.RawMessage `json:"data,omitempty"`
	Code    string          `json:"code,omitempty"`
	Message string          `json:"message,omitempty"`
	Version string          `json:"version,omitempty"`

	Challenge string `json:"challenge,omitempty"` // proof: the proof of work to do for a new room
	Bits      int    `json:"bits,omitempty"`
}

// --- HTTP ---------------------------------------------------------------------

func (h *Hub) Routes() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/" {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", "text/plain; charset=utf-8")
		_, _ = w.Write([]byte("Netplay relay " + Version + "\nWebSocket: /v1 (control and packets), /v1/eth (Ethernet frames)\n"))
	})
	mux.HandleFunc("/healthz", func(w http.ResponseWriter, r *http.Request) {
		h.mu.Lock()
		rooms, peers := len(h.rooms), len(h.peers)
		h.mu.Unlock()
		w.Header().Set("Content-Type", "application/json")
		banned, conns := h.guard.Stats()
		today, over := h.budget.state(time.Now())
		status := map[string]any{"ok": true, "version": Version, "rooms": rooms, "clients": peers, "connections": conns,
			"banned": banned, "trafficToday": today, "proofOfWork": h.powStatus()}
		code := http.StatusOK
		if over {
			status["ok"] = false
			status["budget"] = true // out of traffic for today: ends by itself at midnight UTC
			code = http.StatusServiceUnavailable
		}
		if off := h.guard.Off(); off != nil {
			status["ok"] = false
			status["off"] = off // switched off by itself: monitoring sees 503
			code = http.StatusServiceUnavailable
		}
		w.WriteHeader(code)
		_ = json.NewEncoder(w).Encode(status)
	})
	mux.HandleFunc("/v1", h.serveControl)
	mux.HandleFunc("/v1/eth", h.serveEthernet)
	return mux
}

// accept upgrades to a WebSocket. subprotocol: the one to select from those the client offers
// (the Ethernet port, see ethToken); "": none.
func (h *Hub) accept(w http.ResponseWriter, r *http.Request, subprotocol string) (*websocket.Conn, error) {
	opts := &websocket.AcceptOptions{OriginPatterns: h.cfg.Origins}
	for _, o := range h.cfg.Origins {
		if o == "*" {
			opts = &websocket.AcceptOptions{InsecureSkipVerify: true} // any page may use this relay
		}
	}
	if subprotocol != "" {
		opts.Subprotocols = []string{subprotocol}
	}
	conn, err := websocket.Accept(w, r, opts)
	if err != nil {
		return nil, err
	}
	conn.SetReadLimit(int64(h.cfg.MaxMessage))
	return conn, nil
}

// refuse answers a connection the guard did not let in. A banned page gets a readable error on
// its control socket (as long as it does not hammer the relay), everything else a plain status.
func (h *Hub) refuse(w http.ResponseWriter, r *http.Request, ip string, err error, control bool) {
	switch err {
	case errOff:
		text := "The relay has switched itself off because of abuse. Please try again later."
		if h.cfg.Guard.AutoOffSoft {
			text = "The relay takes no new players at the moment because of abuse (running games go on). Please try again later."
		}
		http.Error(w, text, http.StatusServiceUnavailable)
		return
	case errBusy:
		http.Error(w, "The relay is full, please try again later.", http.StatusServiceUnavailable)
		return
	}
	if err != errBanned {
		http.Error(w, err.Error(), http.StatusTooManyRequests)
		return
	}
	banned, b := h.guard.Banned(ip)
	if !control || !banned || !h.guard.rate.Allow(ipKey(ip)) {
		http.Error(w, "banned", http.StatusForbidden)
		return
	}
	conn, aerr := h.accept(w, r, "")
	if aerr != nil {
		return
	}
	text := "This address is blocked by the relay operator."
	if !b.until.IsZero() {
		text = fmt.Sprintf("This address is blocked until %s UTC (%s). Please try again later.", b.until.UTC().Format("15:04"), b.reason)
	}
	msg, _ := json.Marshal(ctrlOut{Type: "error", Code: "banned", Message: text})
	wctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	defer cancel()
	_ = conn.Write(wctx, websocket.MessageText, msg)
	conn.Close(websocket.StatusPolicyViolation, "banned")
}

// clientIP: the address limits and bans apply to. Behind a reverse proxy (-trust-proxy) it is
// the last entry of X-Forwarded-For, the one the proxy added: the entries before it come from the
// client and could be made up to dodge a ban.
func (h *Hub) clientIP(r *http.Request) string {
	if h.cfg.TrustProxy {
		if fwd := r.Header.Values("X-Forwarded-For"); len(fwd) > 0 {
			parts := strings.Split(fwd[len(fwd)-1], ",")
			if ip := strings.TrimSpace(parts[len(parts)-1]); ip != "" {
				return ip
			}
		}
	} else if r.Header.Get("X-Forwarded-For") != "" {
		h.proxyWarning.Do(func() {
			log.Print("warning: requests come through a reverse proxy, but trustProxy is off: all players count as one address for limits and bans")
		})
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return host
}

// serveControl: the relay says "welcome", the client enters a room (handshake); after that
// binary messages are packets for other members and text messages are small JSON messages.
func (h *Hub) serveControl(w http.ResponseWriter, r *http.Request) {
	ip := h.clientIP(r)
	if h.closing.Load() {
		http.Error(w, "The relay is restarting, please try again in a moment.", http.StatusServiceUnavailable)
		return
	}
	if _, over := h.budget.state(time.Now()); over {
		http.Error(w, budgetText, http.StatusServiceUnavailable)
		return
	}
	ctx, cancel := context.WithCancel(r.Context())
	defer cancel()
	release, err := h.guard.Admit(ip, cancel, false)
	if err != nil {
		h.refuse(w, r, ip, err, true)
		return
	}
	defer release()
	joined, ok := h.wait(ip)
	if !ok {
		h.guard.Strike(ip, "too many waiting connections")
		http.Error(w, "too many connections from this address that are not in a room", http.StatusTooManyRequests)
		return
	}
	defer joined()
	conn, err := h.accept(w, r, "")
	if err != nil {
		return
	}
	defer conn.CloseNow() // also when the guard ended the connection from inside the read loop

	c := &Client{
		ip:      ip,
		traffic: traffic{start: time.Now(), handed: time.Now()},
		hub:     h,
		out:     make(chan outMsg, 256),
		quota:   NewBucket(h.cfg.MsgPerSec, 2*h.cfg.MsgPerSec),
		bytes:   NewBucket(h.cfg.BytePerSec, max(h.cfg.ByteBurst, 2*h.cfg.BytePerSec)),
		done:    make(chan struct{}),
		flushed: make(chan struct{}),
	}
	h.mu.Lock()
	h.clients[c] = struct{}{}
	h.mu.Unlock()
	defer func() {
		h.mu.Lock()
		delete(h.clients, c)
		h.mu.Unlock()
		c.drain() // runs after removeMember: nothing is pushed any more
	}()
	go c.writeLoop(ctx, conn)

	room, how, ok := h.handshake(ctx, conn, c)
	if !ok {
		return
	}
	defer h.removeMember(c)
	joined()

	room.mu.Lock()
	host := room.order[0]
	room.mu.Unlock()
	c.sendJSON(ctrlOut{Type: "joined", Room: room.code, Peer: c.peer, Token: c.token, Host: host, Num: c.num, Version: Version})
	room.broadcastMembers()
	h.logRoom("room %s: peer %d joined (%s)", room.code, c.peer, how)

	go keepAlive(ctx, conn)
	for {
		typ, data, err := conn.Read(ctx)
		if err != nil {
			return
		}
		if typ == websocket.MessageBinary {
			if len(data) >= 4 && c.admit(len(data), room.recipients(c.peer, binary.BigEndian.Uint32(data))) {
				c.forwardPacket(data)
			}
			continue
		}
		var msg ctrlIn
		if json.Unmarshal(data, &msg) != nil {
			c.admit(len(data), 0) // counts against the limits all the same
			continue
		}
		switch msg.Type {
		case "msg":
			if c.admit(len(data), room.recipients(c.peer, msg.To)) {
				c.forwardJSON(msg.To, msg.Data)
			}
		case "leave":
			conn.Close(websocket.StatusNormalClosure, "")
			return
		default:
			c.admit(len(data), 0)
		}
	}
}

// handshake: the relay speaks first (its version), then the client enters a room within
// JoinTimeout. A room that exists is joined at once. A new room costs a proof of work: the
// relay answers the first "enter" with "proof" (once per connection) and waits for a second
// "enter" with the solution. The relay knows no passwords: clients put everything that
// identifies a room into its name (RunThemAll: an ID derived from room name and password).
// ok false: the connection is finished (answered and closed here).
func (h *Hub) handshake(ctx context.Context, conn *websocket.Conn, c *Client) (room *Room, how string, ok bool) {
	ip := c.ip
	deadline := time.Now().Add(h.cfg.JoinTimeout) // for the whole handshake, the proof included
	c.sendJSON(ctrlOut{Type: "welcome", Version: Version})
	var challenge []byte // nil: no proof asked for yet
	bits := 0
	for {
		hello, err := readJSON(ctx, conn, time.Until(deadline))
		if err != nil {
			select {
			case <-c.done: // closed by the relay itself (shutdown): not the client's fault
			default:
				// A page closed while it solved the proof of work is no offence either (its
				// attempts are limited by the join and connection rates all the same).
				if challenge == nil || websocket.CloseStatus(err) == -1 {
					h.guard.Strike(ip, "broken handshake")
				}
			}
			conn.Close(websocket.StatusPolicyViolation, "expected enter")
			return nil, "", false
		}
		name := cleanRoomName(hello.Room)
		switch {
		case hello.Type != "enter":
			err = errProtocol
		case name == "":
			err = errNoName
		}
		if err != nil {
			h.guard.Strike(ip, "invalid requests")
			c.fail(conn, errCode(err), err.Error())
			return nil, "", false
		}
		if challenge == nil && !h.joins.Allow(ipKey(ip)) { // one attempt per connection
			h.guard.Strike(ip, "rate limit (joins)")
			c.fail(conn, "rate-limited", "Too many attempts, please wait a minute.")
			return nil, "", false
		}
		c.name = cleanName(hello.Name)
		proven := h.cfg.PowBits <= 0 || (challenge != nil && powOK(challenge, hello.Pow, bits))
		r, created, err := h.enter(name, ip, proven, c)
		switch err {
		case nil:
			if created {
				return r, "created", true
			}
			return r, "joined", true
		case errNeedProof:
			if challenge != nil {
				h.guard.Strike(ip, "missing proof of work")
				c.fail(conn, "proof-of-work", "Missing proof of work: please reload the page.")
				return nil, "", false
			}
			challenge = make([]byte, 16)
			_, _ = rand.Read(challenge)
			bits = h.powBits(ip) // fixed from here on, whatever happens until the answer
			c.sendJSON(ctrlOut{Type: "proof", Challenge: hex.EncodeToString(challenge), Bits: bits})
			continue
		case errRateLimited:
			h.guard.Strike(ip, "rate limit (rooms)")
		case errOwnRooms:
			h.guard.Strike(ip, "too many open rooms")
		}
		c.fail(conn, errCode(err), err.Error())
		return nil, "", false
	}
}

// wait counts a connection of the address that is not in a room yet (MaxWaitingPerIP); the
// returned function ends that (it may be called more than once).
func (h *Hub) wait(ip string) (done func(), ok bool) {
	if h.cfg.MaxWaitingPerIP <= 0 || h.guard.exempt(ip) {
		return func() {}, true
	}
	key := ipKey(ip)
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.waiting[key] >= h.cfg.MaxWaitingPerIP {
		return nil, false
	}
	h.waiting[key]++
	var once sync.Once
	return func() {
		once.Do(func() {
			h.mu.Lock()
			if h.waiting[key]--; h.waiting[key] <= 0 {
				delete(h.waiting, key)
			}
			h.mu.Unlock()
		})
	}, true
}

// recipients: how many members get data from peer `from` sent to `to` (0: everybody else).
func (r *Room) recipients(from, to uint32) int {
	r.mu.Lock()
	defer r.mu.Unlock()
	if to == 0 {
		return len(r.members) - 1
	}
	if _, ok := r.members[to]; ok && to != from {
		return 1
	}
	return 0
}

// admit counts data of this client against its limits and its traffic statistics: one message,
// and the bytes that leave the relay because of it (size times recipients, at least the size:
// a broadcast to 7 members costs 7 times as much). Over a limit the data is dropped.
func (c *Client) admit(size, recipients int) bool {
	cost := size * max(recipients, 1)
	if !c.quota.Take(1) || !c.bytes.Take(float64(cost)) {
		c.traffic.mu.Lock()
		c.traffic.dropped++
		c.traffic.mu.Unlock()
		c.overLimit(cost)
		return false
	}
	if recipients > 0 {
		c.room.active.Store(time.Now().UnixNano()) // something is passed on: the room is in use
	}
	if due := c.traffic.add(size, size*recipients, cost); due > 0 {
		c.hub.account(c.ip, due)
	}
	return true
}

// forwardPacket: [4 bytes target peer, big endian, 0 = everybody else][payload] is passed on
// as [4 bytes sender peer][payload].
func (c *Client) forwardPacket(data []byte) {
	if len(data) < 4 {
		return
	}
	to := binary.BigEndian.Uint32(data)
	binary.BigEndian.PutUint32(data, c.peer) // reuse the buffer: it is only read from now on
	msg := outMsg{binary: true, data: data}
	room := c.room
	room.mu.Lock()
	defer room.mu.Unlock()
	if to != 0 {
		if target, ok := room.members[to]; ok && target != c {
			target.push(msg)
		}
		return
	}
	for peer, m := range room.members {
		if peer != c.peer {
			m.push(msg)
		}
	}
}

func (c *Client) forwardJSON(to uint32, data json.RawMessage) {
	if len(data) == 0 {
		return
	}
	b, _ := json.Marshal(ctrlOut{Type: "msg", From: c.peer, Data: data})
	msg := outMsg{data: b}
	room := c.room
	room.mu.Lock()
	defer room.mu.Unlock()
	for peer, m := range room.members {
		if peer != c.peer && (to == 0 || to == peer) {
			m.push(msg)
		}
	}
}

// push never blocks: a client that does not read fast enough loses packets (like UDP), also
// when more than QueueBytes wait for it, or more than QueueTotal for all connections together.
func (c *Client) push(m outMsg) {
	n := int64(len(m.data))
	if limit := c.hub.cfg.QueueBytes; limit > 0 && c.queued.Load()+n > limit {
		return
	}
	if !c.hub.reserve(n) {
		return
	}
	c.queued.Add(n)
	select {
	case c.out <- m:
	default:
		c.unqueue(n)
	}
}

// unqueue: n bytes no longer wait in out.
func (c *Client) unqueue(n int64) {
	c.queued.Add(-n)
	c.hub.queued.Add(-n)
}

// drain empties the out queue of a client that is gone, so that its bytes no longer count
// against QueueTotal. Only when nothing pushes any more.
func (c *Client) drain() {
	for {
		select {
		case m := <-c.out:
			c.unqueue(int64(len(m.data)))
		default:
			return
		}
	}
}

func (c *Client) sendJSON(v ctrlOut) {
	b, _ := json.Marshal(v)
	c.push(outMsg{data: b})
}

func (c *Client) fail(conn *websocket.Conn, code, message string) {
	b, _ := json.Marshal(ctrlOut{Type: "error", Code: code, Message: message})
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_ = conn.Write(ctx, websocket.MessageText, b)
	conn.Close(websocket.StatusNormalClosure, code)
}

func (c *Client) writeLoop(ctx context.Context, conn *websocket.Conn) {
	defer c.markFlushed()
	for {
		select {
		case <-ctx.Done():
			return
		case <-c.done:
			reason := "room closed"
			if c.bye != nil {
				// What still waits in the queue is given up: the reason must get through.
				wctx, cancel := context.WithTimeout(ctx, 2*time.Second)
				_ = conn.Write(wctx, websocket.MessageText, c.bye)
				cancel()
				reason = "bye"
			}
			c.markFlushed() // Close waits for the client's answer, Shutdown need not
			conn.Close(websocket.StatusGoingAway, reason)
			return
		case m := <-c.out:
			c.unqueue(int64(len(m.data)))
			typ := websocket.MessageText
			if m.binary {
				typ = websocket.MessageBinary
			}
			wctx, cancel := context.WithTimeout(ctx, 10*time.Second)
			err := conn.Write(wctx, typ, m.data)
			cancel()
			if err != nil {
				return
			}
		}
	}
}

func (c *Client) markFlushed() { c.flushOnce.Do(func() { close(c.flushed) }) }

func (c *Client) close() { c.once.Do(func() { close(c.done) }) }

// Reasons the relay closes a control socket by itself, told to the client in a "bye" message
// just before (a ban closes without one).
const (
	byeIdle    = "idle"
	byeExpired = "expired"
	byeRestart = "restart"
)

var byeText = map[string]string{
	byeIdle:    "The room was closed because nothing happened in it for a long time.",
	byeExpired: "The room was closed because it was open for too long. Please enter it again.",
	byeRestart: "The relay is restarting. Please enter the room again in a moment.",
}

// closeWith tells the client why (a "bye" message the page can show) and closes the connection.
func (c *Client) closeWith(code string) {
	c.once.Do(func() {
		c.bye, _ = json.Marshal(ctrlOut{Type: "bye", Code: code, Message: byeText[code]})
		close(c.done)
	})
}

func keepAlive(ctx context.Context, conn *websocket.Conn) {
	t := time.NewTicker(25 * time.Second)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			pctx, cancel := context.WithTimeout(ctx, 10*time.Second)
			err := conn.Ping(pctx)
			cancel()
			if err != nil {
				conn.Close(websocket.StatusGoingAway, "no answer")
				return
			}
		}
	}
}

func readJSON(ctx context.Context, conn *websocket.Conn, timeout time.Duration) (ctrlIn, error) {
	rctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	typ, data, err := conn.Read(rctx)
	if err != nil {
		return ctrlIn{}, err
	}
	if typ != websocket.MessageText {
		return ctrlIn{}, errProtocol
	}
	var msg ctrlIn
	return msg, json.Unmarshal(data, &msg)
}

// --- rooms ----------------------------------------------------------------------

var (
	errProtocol    = errors.New("expected enter")
	errFull        = errors.New("The room is full.")
	errTooMany     = errors.New("The relay has no free rooms, please try later.")
	errNoName      = errors.New("Enter a room name.")
	errRateLimited = errors.New("Too many rooms created, please wait a minute.")
	errOwnRooms    = errors.New("Too many open rooms from this address: leave one first.")
	errNeedProof   = errors.New("proof of work needed") // not sent: the relay asks with "proof"
)

// powOK: SHA-256(challenge, nonce as 8 bytes big endian) starts with `bits` zero bits.
func powOK(challenge []byte, nonce uint64, bits int) bool {
	if bits <= 0 {
		return true
	}
	var buf [24]byte
	copy(buf[:16], challenge)
	binary.BigEndian.PutUint64(buf[16:], nonce)
	sum := sha256.Sum256(buf[:])
	for i := 0; i < bits; i++ {
		if sum[i/8]&(0x80>>(i%8)) != 0 {
			return false
		}
	}
	return true
}

// The proof of work gets harder by at most powExtra bits. Per address: one bit for every room
// more than powFree that it created within powAddrWindow.
const (
	powExtra      = 3
	powFree       = 3
	powBusyWindow = time.Minute
	powAddrWindow = 10 * time.Minute
)

// powBits: the proof of work a new room costs this address now. PowBits, and up to powExtra
// bits more (each bit doubles the work):
//   - for everybody while the relay is busy: 1 bit from PowBusy new rooms within a minute, 2
//     from twice as many, 3 from four times as many. A wave of new rooms slows itself down.
//   - for an address that opens many rooms: with m rooms created within 10 minutes, m-3 bits.
//     Players open a room or two; a bot pays more and more.
func (h *Hub) powBits(ip string) int {
	now := time.Now()
	h.mu.Lock()
	n := newerThan(h.created, now.Add(-powBusyWindow))
	m := newerThan(h.createdBy[ipKey(ip)], now.Add(-powAddrWindow))
	h.mu.Unlock()
	return h.cfg.PowBits + min(max(0, m-powFree)+h.busyBits(n), powExtra)
}

// busyBits: the bits everybody pays more while n rooms were created within the last minute.
func (h *Hub) busyBits(n int) int {
	extra := 0
	if busy := h.cfg.PowBusy; busy > 0 {
		for t := busy; n >= t && extra < powExtra; t *= 2 {
			extra++
		}
	}
	return extra
}

// powStatus for /healthz: what a new room costs now (for an address that opened none lately),
// and how many rooms were created within the last minute.
func (h *Hub) powStatus() map[string]any {
	h.mu.Lock()
	n := newerThan(h.created, time.Now().Add(-powBusyWindow))
	h.mu.Unlock()
	bits := 0
	if h.cfg.PowBits > 0 {
		bits = h.cfg.PowBits + h.busyBits(n)
	}
	return map[string]any{"bits": bits, "roomsLastMinute": n}
}

// newerThan: how many of the times (oldest first) are after t.
func newerThan(times []time.Time, t time.Time) int {
	n := 0
	for i := len(times) - 1; i >= 0 && times[i].After(t); i-- {
		n++
	}
	return n
}

// noteCreatedLocked remembers that the address created a room now, for powBits (h.mu held).
// Only the newest entries are kept, as many as the hardest proof needs: memory stays small
// however many rooms are opened.
func (h *Hub) noteCreatedLocked(ip string) {
	now := time.Now()
	if busy := h.cfg.PowBusy; busy > 0 {
		h.created = keepNewest(append(h.created, now), busy<<(powExtra-1))
	}
	if !h.guard.exempt(ip) {
		key := ipKey(ip)
		h.createdBy[key] = keepNewest(append(h.createdBy[key], now), powFree+powExtra)
	}
}

func keepNewest(times []time.Time, n int) []time.Time {
	if len(times) > n {
		times = append(times[:0], times[len(times)-n:]...)
	}
	return times
}

func errCode(err error) string {
	switch err {
	case errFull:
		return "full"
	case errTooMany:
		return "busy"
	case errRateLimited, errOwnRooms:
		return "rate-limited"
	}
	return "protocol"
}

// ownRoomLocked counts a new room of the address against MaxRoomsPerIP (h.mu held); it returns
// the key to give back when the room closes.
func (h *Hub) ownRoomLocked(ip string) (string, error) {
	if h.cfg.MaxRoomsPerIP <= 0 || h.guard.exempt(ip) {
		return "", nil
	}
	key := ipKey(ip)
	if h.owned[key] >= h.cfg.MaxRoomsPerIP {
		return "", errOwnRooms
	}
	h.owned[key]++
	return key, nil
}

// enter puts the client into the named room (name: cleaned, not empty), or creates the room
// when nobody is in it. Names are compared ignoring case. Finding (or creating) the room and
// becoming a member is one step, so a room cannot close in between. A new room needs
// `proven` (the proof of work is done, or none is asked for): without it errNeedProof.
func (h *Hub) enter(name, ip string, proven bool, c *Client) (room *Room, created bool, err error) {
	key := strings.ToUpper(name)
	h.mu.Lock()
	defer h.mu.Unlock()
	r := h.rooms[key]
	if r != nil {
		return r, false, h.addMemberLocked(r, c)
	}
	switch {
	case len(h.rooms) >= h.cfg.MaxRooms:
		return nil, false, errTooMany // before the proof: nobody should work for nothing
	case !proven:
		return nil, false, errNeedProof
	case !h.creates.Allow(ipKey(ip)):
		return nil, false, errRateLimited
	}
	owner, err := h.ownRoomLocked(ip)
	if err != nil {
		return nil, false, err
	}
	r = &Room{code: name, key: key, owner: owner, created: time.Now(), members: map[uint32]*Client{}, sw: NewSwitch(NewLAN(h.cfg.LAN))}
	h.rooms[key] = r
	h.noteCreatedLocked(ip)
	return r, true, h.addMemberLocked(r, c) // cannot fail: the room is empty
}

// cleanRoomName: printable characters, spaces collapsed, at most 32 characters.
func cleanRoomName(s string) string {
	var b strings.Builder
	n := 0
	for _, f := range strings.Fields(s) {
		for _, r := range f {
			if r < 32 || r == 127 || n >= 32 {
				continue
			}
			b.WriteRune(r)
			n++
		}
		if n < 32 {
			b.WriteRune(' ')
			n++
		}
	}
	return strings.TrimSpace(b.String())
}

// addMemberLocked makes the client a member of the room (h.mu held).
func (h *Hub) addMemberLocked(r *Room, c *Client) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if len(r.members) >= h.cfg.MaxMembers {
		return errFull
	}
	for c.peer == 0 || h.peers[c.peer] != nil {
		var b [4]byte
		_, _ = rand.Read(b[:])
		c.peer = binary.BigEndian.Uint32(b[:]) & 0x7fffffff // positive: js-dos parses it as a number
	}
	tok := make([]byte, 16)
	_, _ = rand.Read(tok)
	c.token = hex.EncodeToString(tok)
	c.room = r
	used := map[int]bool{}
	for _, m := range r.members {
		used[m.num] = true
	}
	for c.num = 1; used[c.num]; c.num++ {
	}
	r.members[c.peer] = c
	r.order = append(r.order, c.peer)
	h.peers[c.peer] = c
	h.tokens[c.token] = c
	// Somebody new counts as life in the room: nobody is thrown out the moment they come in.
	r.active.Store(time.Now().UnixNano())
	return nil
}

func (h *Hub) removeMember(c *Client) {
	r := c.room
	h.mu.Lock()
	delete(h.peers, c.peer)
	delete(h.tokens, c.token)
	r.mu.Lock()
	delete(r.members, c.peer)
	for i, p := range r.order {
		if p == c.peer {
			r.order = append(r.order[:i], r.order[i+1:]...)
			break
		}
	}
	empty := len(r.members) == 0
	ports := c.ports
	c.ports = nil
	r.mu.Unlock()
	if empty {
		delete(h.rooms, r.key)
		if r.owner != "" {
			if h.owned[r.owner]--; h.owned[r.owner] <= 0 {
				delete(h.owned, r.owner)
			}
		}
	}
	h.mu.Unlock()
	c.close()
	for _, p := range ports {
		p.close()
	}
	h.account(c.ip, c.traffic.take()) // what was not handed over yet
	h.logRoom("room %s: peer %d left (%s)", r.code, c.peer, &c.traffic)
	if !empty {
		r.broadcastMembers()
	} else {
		h.logRoom("room %s: closed", r.code)
	}
}

// broadcastMembers tells everybody who is in the room. The first member is the host
// (for js-dos: the one that runs the IPX server); if the host leaves, the next one is host.
func (r *Room) broadcastMembers() {
	r.mu.Lock()
	defer r.mu.Unlock()
	if len(r.order) == 0 {
		return
	}
	list := make([]member, 0, len(r.order))
	for i, p := range r.order {
		list = append(list, member{Peer: p, Name: r.members[p].name, Host: i == 0, Num: r.members[p].num})
	}
	b, _ := json.Marshal(ctrlOut{Type: "members", Room: r.code, Host: r.order[0], Members: list})
	for _, m := range r.members {
		m.push(outMsg{data: b})
	}
}

// Janitor cleans up once a minute (sweep) until ctx ends.
func (h *Hub) Janitor(ctx context.Context) {
	t := time.NewTicker(time.Minute)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case now := <-t.C:
			h.sweep(now)
		}
	}
}

// sweep closes rooms that are older than RoomTTL or idle for RoomIdle (their members get a
// "bye" first) and forgets old rate limit entries.
func (h *Hub) sweep(now time.Time) {
	h.creates.Forget(10 * time.Minute)
	h.joins.Forget(10 * time.Minute)
	h.guard.Forget()
	h.budget.state(now) // a new day is noticed (and logged) also when nobody connects
	closing := map[*Client]string{}
	h.mu.Lock()
	for key, times := range h.createdBy {
		if newerThan(times, now.Add(-powAddrWindow)) == 0 {
			delete(h.createdBy, key)
		}
	}
	for _, r := range h.rooms {
		why := ""
		switch {
		case now.Sub(r.created) > h.cfg.RoomTTL:
			why = byeExpired
		case h.cfg.RoomIdle > 0 && now.Sub(time.Unix(0, r.active.Load())) > h.cfg.RoomIdle:
			why = byeIdle
		default:
			continue
		}
		r.mu.Lock()
		for _, m := range r.members {
			closing[m] = why
		}
		r.mu.Unlock()
		h.logRoom("room %s: closed by the relay (%s)", r.code, why)
	}
	h.mu.Unlock()
	for c, why := range closing {
		c.closeWith(why) // the read loop ends and removes the member
	}
}

// Shutdown: the relay is about to end. No new connections; every client gets a "bye" (so the
// page can say why and come back by itself) and the write loops get up to `wait` to send it.
func (h *Hub) Shutdown(wait time.Duration) {
	h.closing.Store(true)
	h.mu.Lock()
	clients := make([]*Client, 0, len(h.clients))
	for c := range h.clients {
		clients = append(clients, c)
	}
	h.mu.Unlock()
	for _, c := range clients {
		c.closeWith(byeRestart)
	}
	timeout := time.After(wait)
	for _, c := range clients {
		select {
		case <-c.flushed:
		case <-timeout:
			return
		}
	}
}

func cleanName(s string) string {
	s = strings.TrimSpace(s)
	var b strings.Builder
	for _, r := range s {
		if r >= 32 && r != 127 {
			b.WriteRune(r)
		}
		if b.Len() >= 32 {
			break
		}
	}
	if b.Len() == 0 {
		return "Player"
	}
	return b.String()
}
