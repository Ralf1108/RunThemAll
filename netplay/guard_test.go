package main

import (
	"context"
	"net/netip"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"
)

func guardConfig() Config {
	cfg := DefaultConfig()
	cfg.Guard = GuardConfig{MaxConnsPerIP: 20, ConnPerMin: 600, BanStrikes: 3, BanWindow: time.Minute, BanTime: time.Minute, BanMax: time.Hour}
	return cfg
}

// tryDial returns the connection or the dial error (refused by the guard: HTTP status).
func tryDial(url string) (*websocket.Conn, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	conn, _, err := websocket.Dial(ctx, url, nil)
	return conn, err
}

// closedSoon: the connection is closed by the relay within a few seconds.
func closedSoon(conn *websocket.Conn) bool {
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	for {
		if _, _, err := conn.Read(ctx); err != nil {
			return ctx.Err() == nil
		}
	}
}

func TestGuardBansInvalidRequests(t *testing.T) {
	base := startRelay(t, guardConfig())
	// A member that is already in a room: its connection ends with the ban.
	member := dial(t, base+"/v1")
	member.sendJSON(map[string]any{"type": "enter", "room": "lan", "name": "A"})
	if m, _ := member.next(); m.Type != "joined" {
		t.Fatalf("member: %+v", m)
	}
	member.next() // members

	// Not our protocol: three strikes are allowed, the fourth bans.
	for i := 0; i < 4; i++ {
		c := dial(t, base+"/v1")
		c.sendJSON(map[string]any{"type": "join", "room": "AAAAA-BBBBB"})
		if m, _ := c.next(); m.Code != "protocol" {
			t.Fatalf("attempt %d: %+v", i, m)
		}
	}
	if !closedSoon(member.conn) {
		t.Fatal("the open connection of the banned address was not closed")
	}
	// New connections get a readable error.
	c := dial(t, base+"/v1")
	if m, _ := c.next(); m.Type != "error" || m.Code != "banned" {
		t.Fatalf("after ban: %+v", m)
	} else {
		t.Log(m.Message)
	}
	// The Ethernet port is refused with a plain status.
	if _, err := tryDialEth(base, "x"); err == nil || !strings.Contains(err.Error(), "403") {
		t.Fatalf("Ethernet port of a banned address: %v, want HTTP 403", err)
	}
}

// Asking for new rooms without doing the proof of work is a strike each time.
func TestGuardBansMissingProof(t *testing.T) {
	cfg := guardConfig()
	cfg.PowBits = 8
	base := startRelay(t, cfg)
	for i := 0; i < 4; i++ {
		c := dial(t, base+"/v1")
		c.write(map[string]any{"type": "enter", "room": "new"})
		proof, _ := c.next()
		if proof.Type != "proof" {
			t.Fatalf("attempt %d: %+v", i, proof)
		}
		c.write(map[string]any{"type": "enter", "room": "new", "pow": noPow(t, proof)})
		if m, _ := c.next(); m.Code != "proof-of-work" {
			t.Fatalf("attempt %d: %+v", i, m)
		}
	}
	c := dial(t, base+"/v1")
	if m, _ := c.next(); m.Code != "banned" || !strings.Contains(m.Message, "missing proof of work") {
		t.Fatalf("after 4 missing proofs: %+v", m)
	}
}

func TestGuardConnectionLimit(t *testing.T) {
	cfg := guardConfig()
	cfg.Guard.MaxConnsPerIP = 2
	base := startRelay(t, cfg)
	dial(t, base+"/v1")
	dial(t, base+"/v1")
	if _, err := tryDial(base + "/v1"); err == nil {
		t.Fatal("third connection accepted")
	}
}

func TestGuardConnectionRate(t *testing.T) {
	cfg := guardConfig()
	cfg.Guard.ConnPerMin = 3
	cfg.Guard.BanStrikes = 100
	base := startRelay(t, cfg)
	for i := 0; i < 3; i++ {
		c, err := tryDial(base + "/v1")
		if err != nil {
			t.Fatal(err)
		}
		c.CloseNow()
	}
	if _, err := tryDial(base + "/v1"); err == nil {
		t.Fatal("fourth connection in a minute accepted")
	}
}

func TestGuardBansFlooding(t *testing.T) {
	cfg := guardConfig()
	cfg.MsgPerSec = 20
	cfg.Guard.BanStrikes = 2
	base := startRelay(t, cfg)
	c := dial(t, base+"/v1")
	c.sendJSON(map[string]any{"type": "enter", "room": "flood"})
	c.next()
	c.next()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	for i := 0; i < 500; i++ {
		if c.conn.Write(ctx, websocket.MessageBinary, []byte{0, 0, 0, 0, 1}) != nil {
			break // closed: banned
		}
	}
	if !closedSoon(c.conn) {
		t.Fatal("flooding client not disconnected")
	}
	if m, _ := dial(t, base+"/v1").next(); m.Code != "banned" {
		t.Fatalf("flooding address not banned: %+v", m)
	}
}

func TestGuardExemptAndStaticBan(t *testing.T) {
	cfg := guardConfig()
	cfg.Guard.BanExempt = []netip.Prefix{netip.MustParsePrefix("127.0.0.0/8"), netip.MustParsePrefix("::1/128")}
	base := startRelay(t, cfg)
	for i := 0; i < 6; i++ {
		c := dial(t, base+"/v1")
		c.sendJSON(map[string]any{"type": "join", "room": "AAAAA-BBBBB"})
		if m, _ := c.next(); m.Code != "protocol" {
			t.Fatalf("attempt %d: %+v", i, m)
		}
	}
	c := dial(t, base+"/v1")
	c.sendJSON(map[string]any{"type": "enter", "room": "ok"})
	if m, _ := c.next(); m.Type != "joined" {
		t.Fatalf("exempt address limited: %+v", m)
	}

	cfg = guardConfig()
	cfg.Guard.Bans = []netip.Prefix{netip.MustParsePrefix("127.0.0.1/32"), netip.MustParsePrefix("::1/128")}
	base = startRelay(t, cfg)
	if m, _ := dial(t, base+"/v1").next(); m.Code != "banned" {
		t.Fatalf("statically banned address let in: %+v", m)
	}
}

func TestGuardEscalation(t *testing.T) {
	g := NewGuard(GuardConfig{BanStrikes: 1, BanWindow: time.Minute, BanTime: 10 * time.Minute, BanMax: 30 * time.Minute})
	ban := func() time.Duration {
		g.Strike("203.0.113.7", "test")
		g.Strike("203.0.113.7", "test")
		_, b := g.Banned("203.0.113.7")
		d := time.Until(b.until).Round(time.Minute)
		g.mu.Lock()
		delete(g.bans, "203.0.113.7") // ban over
		g.mu.Unlock()
		return d
	}
	for i, want := range []time.Duration{10 * time.Minute, 20 * time.Minute, 30 * time.Minute, 30 * time.Minute} {
		if got := ban(); got != want {
			t.Fatalf("ban %d: %v, want %v", i+1, got, want)
		}
	}
	if banned, _ := g.Banned("203.0.113.8"); banned {
		t.Fatal("neighbour address banned")
	}
}

func TestIPKeyAndPrefixes(t *testing.T) {
	for in, want := range map[string]string{
		"203.0.113.7":                 "203.0.113.7",
		"::ffff:203.0.113.7":          "203.0.113.7",
		"2001:db8:1:2:aaaa::1":        "2001:db8:1:2::/64",
		"2001:db8:1:2:bbbb:cccc::999": "2001:db8:1:2::/64",
	} {
		if got := ipKey(in); got != want {
			t.Errorf("ipKey(%s) = %s, want %s", in, got, want)
		}
	}
	p, err := ParsePrefixes("203.0.113.7, 198.51.100.0/24 ,2001:db8::/32")
	if err != nil || len(p) != 3 || p[0].Bits() != 32 || !inAny("198.51.100.99", p) || !inAny("2001:db8::5", p) || inAny("203.0.113.8", p) {
		t.Fatalf("ParsePrefixes: %v %v", p, err)
	}
	if _, err := ParsePrefixes("not-an-ip"); err == nil {
		t.Fatal("bad entry accepted")
	}
}

func TestBroadcastCostsPerRecipient(t *testing.T) {
	cfg := guardConfig()
	cfg.BytePerSec = 100 // practically no refill during the test
	cfg.ByteBurst = 3000
	base := startRelay(t, cfg)
	var members []*testClient
	for _, who := range []string{"A", "B", "C"} {
		c := dial(t, base+"/v1")
		c.sendJSON(map[string]any{"type": "enter", "room": "fanout", "name": who})
		c.next() // joined
		members = append(members, c)
	}
	for _, c := range members {
		for {
			if m, _ := c.next(); m.Type == "members" && len(m.Members) == 3 {
				break
			}
		}
	}
	packet := make([]byte, 4+996) // 1000 bytes to everybody else: costs 2000
	ctx := context.Background()
	for i := 0; i < 2; i++ {
		if err := members[0].conn.Write(ctx, websocket.MessageBinary, packet); err != nil {
			t.Fatal(err)
		}
	}
	if typ, _ := members[1].next(); typ.Type != "binary" {
		t.Fatalf("first broadcast not delivered: %+v", typ)
	}
	rctx, cancel := context.WithTimeout(ctx, 500*time.Millisecond)
	defer cancel()
	if _, _, err := members[1].conn.Read(rctx); err == nil {
		t.Fatal("second broadcast delivered: 2 × 2000 bytes are over the reserve of 3000")
	}
}

func TestGuardBansVolume(t *testing.T) {
	cfg := guardConfig()
	cfg.Guard.VolumeBytes = 50 << 10
	cfg.Guard.VolumeWindow = time.Hour
	base := startRelay(t, cfg)
	a := dial(t, base+"/v1")
	a.sendJSON(map[string]any{"type": "enter", "room": "volume", "name": "A"})
	a.next()
	a.next()
	b := dial(t, base+"/v1")
	b.sendJSON(map[string]any{"type": "enter", "room": "volume", "name": "B"})
	b.next()
	packet := make([]byte, 4+4096)
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	for i := 0; i < 20; i++ { // 80 KB: over 50 KB
		if a.conn.Write(ctx, websocket.MessageBinary, packet) != nil {
			break
		}
	}
	// The relay hands the traffic of a member to the guard about once a second, not for every
	// packet: the ban comes with the first packet after that second.
	for i := 0; i < 15; i++ {
		time.Sleep(100 * time.Millisecond)
		if a.conn.Write(ctx, websocket.MessageBinary, packet[:8]) != nil {
			break
		}
	}
	if !closedSoon(a.conn) {
		t.Fatal("connection over the volume not closed")
	}
	if m, _ := dial(t, base+"/v1").next(); m.Code != "banned" || !strings.Contains(m.Message, "traffic") {
		t.Fatalf("address over the volume not banned: %+v", m)
	} else {
		t.Log(m.Message)
	}
}

func TestBanFactor(t *testing.T) {
	g := NewGuard(GuardConfig{BanStrikes: 1, BanWindow: time.Minute, BanTime: 10 * time.Minute, BanFactor: 3, BanMax: 24 * time.Hour})
	for i, want := range []time.Duration{10 * time.Minute, 30 * time.Minute, 90 * time.Minute, 270 * time.Minute} {
		g.Strike("203.0.113.9", "test")
		g.Strike("203.0.113.9", "test")
		_, b := g.Banned("203.0.113.9")
		if got := time.Until(b.until).Round(time.Minute); got != want {
			t.Fatalf("ban %d: %v, want %v", i+1, got, want)
		}
		g.mu.Lock()
		delete(g.bans, "203.0.113.9")
		g.mu.Unlock()
	}
}

// The cost of a member reaches the guard and the budget of the day in portions: when 256 KB
// have gathered, a second after the last time, and when the member leaves.
func TestTrafficHandedOverInPortions(t *testing.T) {
	tr := traffic{start: time.Now(), handed: time.Now()}
	for i := 0; i < 100; i++ {
		if due := tr.add(1000, 2000, 2000); due != 0 {
			t.Fatalf("packet %d: %d bytes handed over, want nothing yet", i, due)
		}
	}
	// 200 KB wait. 70 KB more: over 256 KB, all of it is due.
	if due := tr.add(1000, 70_000, 70_000); due != 270_000 {
		t.Fatalf("over 256 KB: %d bytes due, want 270000", due)
	}
	if due := tr.add(10, 10, 10); due != 0 {
		t.Fatalf("right after a hand-over: %d bytes due", due)
	}
	tr.handed = time.Now().Add(-1100 * time.Millisecond) // a second later
	if due := tr.add(10, 10, 10); due != 20 {
		t.Fatalf("a second after the last hand-over: %d bytes due, want 20", due)
	}
	tr.add(5, 5, 5)
	if due := tr.take(); due != 5 {
		t.Fatalf("when the member leaves: %d bytes due, want 5", due)
	}
	if due := tr.take(); due != 0 {
		t.Fatalf("handed over twice: %d", due)
	}

	// In a real room: nothing reaches the guard per packet, everything when the member leaves.
	cfg := guardConfig()
	cfg.Guard.VolumeBytes = 1 << 30
	hub, base := startHub(t, cfg)
	a, b := dial(t, base+"/v1"), dial(t, base+"/v1")
	a.sendJSON(map[string]any{"type": "enter", "room": "portions"})
	a.expect("joined")
	b.sendJSON(map[string]any{"type": "enter", "room": "portions"})
	b.expect("joined")
	a.conn.Write(t.Context(), websocket.MessageBinary, make([]byte, 1000))
	b.expect("binary")
	a.conn.CloseNow()
	deadline := time.Now().Add(3 * time.Second)
	for {
		if used, _ := hub.budget.state(time.Now()); used == 1000 {
			break
		} else if time.Now().After(deadline) {
			t.Fatalf("%d bytes counted after the member left, want 1000", used)
		}
		time.Sleep(20 * time.Millisecond)
	}
}

// IPv6: several banned /64 networks of one /48 ban the whole /48.
func TestGuardBansWideIPv6(t *testing.T) {
	cfg := GuardConfig{BanStrikes: 1, BanWindow: time.Minute, BanTime: 10 * time.Minute, BanMax: time.Hour,
		IPv6Wide: 3, AutoOffBans: 2, AutoOffWindow: time.Hour, AutoOffSoft: true,
		BanLog: filepath.Join(t.TempDir(), "bans.jsonl")}
	g := NewGuard(cfg)
	if err := g.Open(); err != nil {
		t.Fatal(err)
	}
	ban := func(ip string) {
		g.Strike(ip, "test")
		g.Strike(ip, "test")
		if banned, _ := g.Banned(ip); !banned {
			t.Fatalf("%s not banned", ip)
		}
	}
	// Somebody else in the same /48 is connected.
	closed := make(chan struct{})
	if _, err := g.Admit("2001:db8:1:9::1", func() { close(closed) }, false); err != nil {
		t.Fatal(err)
	}
	other := make(chan struct{})
	if _, err := g.Admit("2001:db8:2:9::1", func() { close(other) }, false); err != nil {
		t.Fatal(err)
	}

	ban("2001:db8:1:1::1")
	ban("2001:db8:1:2::1")
	if banned, _ := g.Banned("2001:db8:1:9::1"); banned {
		t.Fatal("/48 banned after two of its networks")
	}
	ban("2001:db8:1:3::1")
	banned, b := g.Banned("2001:db8:1:ffff::5")
	if !banned || b.reason != "3 networks of this /48 banned" {
		t.Fatalf("an address of the /48 after three of its networks were banned: %v %+v", banned, b)
	}
	if d := time.Until(b.until).Round(time.Minute); d != 10*time.Minute {
		t.Fatalf("the /48 is banned for %v, want as long as the last of the three bans (10m)", d)
	}
	select {
	case <-closed:
	case <-time.After(time.Second):
		t.Fatal("open connection from the /48 not closed")
	}
	if _, err := g.Admit("2001:db8:1:8::1", func() {}, false); err != errBanned {
		t.Fatalf("new connection from the /48: %v", err)
	}
	// Others are not touched.
	for _, ip := range []string{"2001:db8:2:1::1", "2001:db9:1:1::1", "203.0.113.7"} {
		if banned, _ := g.Banned(ip); banned {
			t.Fatalf("%s banned too", ip)
		}
	}
	select {
	case <-other:
		t.Fatal("connection from another /48 closed")
	default:
	}
	// Strikes inside the banned /48 are no new bans.
	g.Strike("2001:db8:1:4::1", "test")
	g.Strike("2001:db8:1:4::1", "test")
	g.Volume("2001:db8:1:5::1", 1)

	// For auto-off the /48 is one offender: with a ban of somebody else that makes two bans,
	// not more than autoOff.maxBans (2).
	ban("2001:db8:2:1::1")
	if g.Off() != nil {
		t.Fatalf("auto-off: the /48 was counted more than once (%+v)", g.banTimes)
	}
	ban("203.0.113.7")
	if g.Off() == nil {
		t.Fatal("no auto-off after bans of three offenders")
	}

	// It is in the ban log, so it survives a restart.
	g.logFile.Close()
	data, _ := os.ReadFile(cfg.BanLog)
	if !strings.Contains(string(data), `"address":"2001:db8:1::/48"`) || !strings.Contains(string(data), `"reason":"3 networks of this /48 banned"`) ||
		strings.Count(string(data), `"event":"ban"`) != 6 {
		t.Fatalf("ban log:\n%s", data)
	}
	g2 := NewGuard(cfg)
	if err := g2.Open(); err != nil {
		t.Fatal(err)
	}
	defer g2.logFile.Close()
	if banned, _ := g2.Banned("2001:db8:1:ffff::5"); !banned {
		t.Fatal("ban of the /48 lost after a restart")
	}

	// Switched off (the default before this setting): networks are banned one by one.
	cfg.IPv6Wide, cfg.BanLog, cfg.AutoOffBans = 0, "", 0
	g = NewGuard(cfg)
	for _, ip := range []string{"2001:db8:1:1::1", "2001:db8:1:2::1", "2001:db8:1:3::1", "2001:db8:1:4::1"} {
		g.Strike(ip, "test")
		g.Strike(ip, "test")
	}
	if banned, _ := g.Banned("2001:db8:1:9::1"); banned {
		t.Fatal("/48 banned although bans.ipv6Wide is 0")
	}
}
