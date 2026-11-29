package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"
)

// Proof of work, open rooms per address, connections of the whole relay, join timeout, queue
// limit, soft auto-off and the clean-up of the ban list.

func TestProofOfWork(t *testing.T) {
	cfg := DefaultConfig()
	cfg.PowBits = 12
	url := startRelay(t, cfg) + "/v1"

	c := dial(t, url)
	if c.welcome.Bits != 12 || len(c.welcome.Challenge) != 32 {
		t.Fatalf("welcome: %+v", c.welcome)
	}
	c.sendJSON(map[string]any{"type": "enter", "room": "pow", "pow": 0}) // 0 is no proof (or 1 in 4096)
	if msg := expectError(c); msg.Code != "proof-of-work" && msg.Type != "joined" {
		t.Fatalf("without proof of work: %+v", msg)
	}

	// A proof for another connection's challenge does not count.
	a, b := dial(t, url), dial(t, url)
	b.sendJSON(map[string]any{"type": "create", "pow": solvePow(t, a.welcome)})
	if msg := expectError(b); msg.Code != "proof-of-work" && msg.Type != "joined" {
		t.Fatalf("foreign proof: %+v", msg)
	}

	host := dial(t, url)
	host.sendJSON(map[string]any{"type": "create"}) // with the right proof (sendJSON)
	joined, _ := host.expect("joined")

	// Joining a room by its code needs no proof: no new room.
	guest := dial(t, url)
	guest.sendJSON(map[string]any{"type": "join", "room": joined.Room})
	guest.expect("joined")
}

// expectError: the next message other than "members".
func expectError(c *testClient) ctrlOut {
	for {
		msg, _ := c.next()
		if msg.Type != "members" {
			return msg
		}
	}
}

func TestOpenRoomsPerAddress(t *testing.T) {
	cfg := guardConfig()
	cfg.MaxRoomsPerIP = 2
	cfg.CreatePerMin = 1000
	cfg.Guard.BanStrikes = 100
	url := startRelay(t, cfg) + "/v1"

	var open []*testClient
	for _, name := range []string{"one", "two"} {
		c := dial(t, url)
		c.sendJSON(map[string]any{"type": "enter", "room": name})
		c.expect("joined")
		open = append(open, c)
	}
	third := dial(t, url)
	third.sendJSON(map[string]any{"type": "enter", "room": "three"})
	if msg := expectError(third); msg.Code != "rate-limited" || !strings.Contains(msg.Message, "open rooms") {
		t.Fatalf("third room: %+v", msg)
	}
	// Joining a room that exists is no new room.
	join := dial(t, url)
	join.sendJSON(map[string]any{"type": "enter", "room": "one"})
	join.expect("joined")

	// A room that closes gives its place back.
	open[1].sendJSON(map[string]any{"type": "leave"})
	closedSoon(open[1].conn)
	deadline := time.Now().Add(3 * time.Second)
	for {
		c := dial(t, url)
		c.sendJSON(map[string]any{"type": "enter", "room": "three"})
		if msg := expectError(c); msg.Type == "joined" {
			break
		} else if time.Now().After(deadline) {
			t.Fatalf("no new room after one closed: %+v", msg)
		}
		time.Sleep(50 * time.Millisecond)
	}
}

func TestMaxConnections(t *testing.T) {
	cfg := guardConfig()
	cfg.Guard.MaxConns = 2
	url := startRelay(t, cfg) + "/v1"
	dial(t, url)
	second := dial(t, url)
	if _, err := tryDial(url); err == nil || !strings.Contains(err.Error(), "503") {
		t.Fatalf("third connection: %v, want HTTP 503", err)
	}
	second.conn.CloseNow()
	time.Sleep(100 * time.Millisecond)
	if c, err := tryDial(url); err != nil {
		t.Fatalf("after one left: %v", err)
	} else {
		c.CloseNow()
	}
}

func TestJoinTimeout(t *testing.T) {
	cfg := DefaultConfig()
	cfg.JoinTimeout = 300 * time.Millisecond
	c := dial(t, startRelay(t, cfg)+"/v1")
	start := time.Now()
	if !closedSoon(c.conn) {
		t.Fatal("idle connection not closed")
	}
	if d := time.Since(start); d > 2*time.Second {
		t.Fatalf("closed after %v", d)
	}
}

func TestQueueLimit(t *testing.T) {
	cfg := DefaultConfig()
	cfg.QueueBytes = 100
	c := &Client{hub: NewHub(cfg), out: make(chan outMsg, 256)}
	for range 3 {
		c.push(outMsg{data: make([]byte, 40)})
	}
	if len(c.out) != 2 || c.queued.Load() != 80 {
		t.Fatalf("queued %d messages, %d bytes; want 2, 80", len(c.out), c.queued.Load())
	}
	p := &EthPort{out: make(chan []byte, 256), limit: 100}
	for range 3 {
		p.push(make([]byte, 60))
	}
	if len(p.out) != 1 {
		t.Fatalf("Ethernet port queued %d frames, want 1", len(p.out))
	}
}

func TestSoftAutoOff(t *testing.T) {
	cfg := guardConfig()
	cfg.Guard.BanStrikes = 1
	cfg.Guard.AutoOffBans = 2
	cfg.Guard.AutoOffSoft = true
	cfg.Guard.StateFile = filepath.Join(t.TempDir(), "auto-off.json")
	cfg.Origins = []string{"*"}
	hub := NewHub(cfg)
	if err := hub.guard.Open(); err != nil {
		t.Fatal(err)
	}
	srv := httptest.NewServer(hub.Routes())
	defer srv.Close()
	base := "ws" + strings.TrimPrefix(srv.URL, "http")

	a, b := dial(t, base+"/v1"), dial(t, base+"/v1")
	a.sendJSON(map[string]any{"type": "enter", "room": "game"})
	joined, _ := a.expect("joined")
	b.sendJSON(map[string]any{"type": "enter", "room": "game"})
	b.expect("joined")

	for _, ip := range []string{"203.0.113.1", "203.0.113.2", "203.0.113.3"} {
		hub.guard.Strike(ip, "test")
		hub.guard.Strike(ip, "test")
	}
	if hub.guard.Off() == nil {
		t.Fatal("not switched off")
	}
	// Nobody new gets in ...
	_, err := tryDial(base + "/v1")
	if err == nil || !strings.Contains(err.Error(), "503") {
		t.Fatalf("new connection while off: %v", err)
	}
	// ... but the running game goes on, and its PC may still plug in its network card.
	a.conn.Write(t.Context(), websocket.MessageBinary, packet(0, "still here"))
	if _, data := b.expect("binary"); string(data[4:]) != "still here" {
		t.Fatalf("packet: %q", data)
	}
	eth, err := tryDial(base + "/v1/eth?token=" + joined.Token)
	if err != nil {
		t.Fatalf("Ethernet port of a member while soft off: %v", err)
	}
	eth.CloseNow()
	resp, err := http.Get(srv.URL + "/healthz")
	if err != nil {
		t.Fatal(err)
	}
	var health map[string]any
	_ = json.NewDecoder(resp.Body).Decode(&health)
	resp.Body.Close()
	if resp.StatusCode != http.StatusServiceUnavailable || health["connections"] == nil {
		t.Fatalf("/healthz while soft off: %d %v", resp.StatusCode, health)
	}
}

func TestBanLogCleanUp(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "bans.jsonl")
	now := time.Now()
	entries := []logEntry{
		{Time: now.Add(-48 * time.Hour), Event: "ban", Address: "203.0.113.1", Until: now.Add(-47 * time.Hour), Ban: 1, Reason: "old"},
		{Time: now.Add(-30 * time.Hour), Event: "auto-off", Reason: "old"},
		{Time: now.Add(-30 * time.Hour), Event: "ban", Address: "203.0.113.2", Until: now.Add(time.Hour), Ban: 6, Reason: "still running"},
		{Time: now.Add(-time.Hour), Event: "ban", Address: "203.0.113.3", Until: now.Add(-50 * time.Minute), Ban: 1, Reason: "recent"},
	}
	var lines []string
	for _, e := range entries {
		b, _ := json.Marshal(e)
		lines = append(lines, string(b))
	}
	if err := os.WriteFile(path, []byte(strings.Join(lines, "\n")+"\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	g := NewGuard(GuardConfig{BanLog: path, BanKeep: 24 * time.Hour, BanStrikes: 1, BanTime: time.Minute, BanMax: time.Hour})
	if err := g.Open(); err != nil {
		t.Fatal(err)
	}
	g.Strike("203.0.113.4", "new")
	g.Strike("203.0.113.4", "new") // banned: the log stays writable after the clean-up
	g.logFile.Close()
	data, _ := os.ReadFile(path)
	text := string(data)
	if strings.Contains(text, `"old"`) || !strings.Contains(text, "still running") || !strings.Contains(text, "recent") ||
		!strings.Contains(text, "203.0.113.4") {
		t.Fatalf("ban log after the clean-up:\n%s", text)
	}
	if banned, _ := g.Banned("203.0.113.2"); !banned {
		t.Fatal("running ban lost")
	}
}

func TestWaitingConnectionsPerAddress(t *testing.T) {
	cfg := guardConfig()
	cfg.MaxWaitingPerIP = 2
	cfg.Guard.BanStrikes = 100
	url := startRelay(t, cfg) + "/v1"
	a := dial(t, url)
	dial(t, url)
	if _, err := tryDial(url); err == nil || !strings.Contains(err.Error(), "429") {
		t.Fatalf("third waiting connection: %v, want HTTP 429", err)
	}
	// In a room it no longer waits: room for a new one.
	a.sendJSON(map[string]any{"type": "enter", "room": "w"})
	a.expect("joined")
	if c, err := tryDial(url); err != nil {
		t.Fatalf("after one joined: %v", err)
	} else {
		c.CloseNow()
	}
}

func TestFullRelayLetsMembersPlugIn(t *testing.T) {
	cfg := guardConfig()
	cfg.Guard.MaxConns = 1
	base := startRelay(t, cfg)
	a := dial(t, base+"/v1")
	a.sendJSON(map[string]any{"type": "enter", "room": "pc"})
	joined, _ := a.expect("joined")
	if _, err := tryDial(base + "/v1"); err == nil {
		t.Fatal("full relay took a new player")
	}
	eth, err := tryDial(base + "/v1/eth?token=" + joined.Token)
	if err != nil {
		t.Fatalf("Ethernet port of a member on a full relay: %v", err)
	}
	eth.CloseNow()
}
