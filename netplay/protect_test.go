package main

import (
	"context"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"
)

// Proof of work, open rooms per address, connections of the whole relay, join timeout, queue
// limits, soft auto-off, the clean-up of the ban list, the traffic budget of the day, idle
// rooms, "bye" and the limit of raw connections.

func TestProofOfWork(t *testing.T) {
	cfg := DefaultConfig()
	cfg.PowBits = 12
	url := startRelay(t, cfg) + "/v1"

	// A new room: the relay asks for a proof, once. A wrong answer ends the connection.
	c := dial(t, url)
	c.write(map[string]any{"type": "enter", "room": "pow"})
	proof, _ := c.next()
	if proof.Type != "proof" || proof.Bits != 12 || len(proof.Challenge) != 32 {
		t.Fatalf("expected a proof message, got %+v", proof)
	}
	c.write(map[string]any{"type": "enter", "room": "pow", "pow": noPow(t, proof)})
	if msg := expectError(c); msg.Code != "proof-of-work" {
		t.Fatalf("wrong proof of work: %+v", msg)
	}
	if !closedSoon(c.conn) {
		t.Fatal("connection not closed after a wrong proof of work")
	}

	// A "pow" in the first message proves nothing: there was no challenge yet.
	early := dial(t, url)
	early.write(map[string]any{"type": "enter", "room": "pow", "pow": 12345})
	if msg, _ := early.next(); msg.Type != "proof" {
		t.Fatalf("pow without a challenge: %+v", msg)
	}
	// No second chance: "enter" without proof again is refused.
	early.write(map[string]any{"type": "enter", "room": "pow"})
	if msg := expectError(early); msg.Code != "proof-of-work" {
		t.Fatalf("second enter without proof: %+v", msg)
	}

	// A proof for another connection's challenge does not count.
	a, b := dial(t, url), dial(t, url)
	a.write(map[string]any{"type": "enter", "room": "pow"})
	b.write(map[string]any{"type": "enter", "room": "pow"})
	pa, _ := a.next()
	pb, _ := b.next()
	if pa.Challenge == pb.Challenge {
		t.Fatal("two connections got the same challenge")
	}
	challengeA, _ := hex.DecodeString(pa.Challenge)
	challengeB, _ := hex.DecodeString(pb.Challenge)
	foreign := uint64(0) // solves a's challenge, not b's (1 in 4096 solves both)
	for !powOK(challengeA, foreign, pa.Bits) || powOK(challengeB, foreign, pb.Bits) {
		foreign++
	}
	b.write(map[string]any{"type": "enter", "room": "pow", "pow": foreign})
	if msg := expectError(b); msg.Code != "proof-of-work" {
		t.Fatalf("foreign proof: %+v", msg)
	}

	// With the right proof the room is created ...
	a.write(map[string]any{"type": "enter", "room": "pow", "name": "A", "pow": solvePow(t, pa)})
	joined, _ := a.expect("joined")
	if joined.Room != "pow" || joined.Host != joined.Peer {
		t.Fatalf("joined: %+v", joined)
	}
	// ... and entering it needs no proof: no new room.
	guest := dial(t, url)
	guest.write(map[string]any{"type": "enter", "room": "POW"})
	if msg := expectError(guest); msg.Type != "joined" || msg.Host != joined.Peer {
		t.Fatalf("entering a room that exists: %+v", msg)
	}
}

// Somebody else creates the room while the proof is being solved: the second "enter" just joins.
func TestProofNotNeededAnyMore(t *testing.T) {
	cfg := DefaultConfig()
	cfg.PowBits = 12
	url := startRelay(t, cfg) + "/v1"
	slow := dial(t, url)
	slow.write(map[string]any{"type": "enter", "room": "race"})
	if msg, _ := slow.next(); msg.Type != "proof" {
		t.Fatalf("expected proof, got %+v", msg)
	}
	fast := dial(t, url)
	fast.sendJSON(map[string]any{"type": "enter", "room": "race"})
	host, _ := fast.expect("joined")
	slow.write(map[string]any{"type": "enter", "room": "race"}) // no pow at all
	if msg := expectError(slow); msg.Type != "joined" || msg.Host != host.Peer {
		t.Fatalf("second enter into a room that exists by now: %+v", msg)
	}
}

// createRoom enters a new room and returns the bits of the proof of work the relay asked for.
func createRoom(t *testing.T, url, room string) int {
	t.Helper()
	c := dial(t, url)
	c.sendJSON(map[string]any{"type": "enter", "room": room})
	c.expect("joined")
	if c.proof.Type != "proof" {
		t.Fatalf("room %s: no proof of work asked", room)
	}
	return c.proof.Bits
}

// A busy relay asks everybody for more: 1 bit from proofOfWorkBusy new rooms within a minute,
// 2 from twice as many, 3 from four times as many, and no more than 3.
func TestProofOfWorkBusyRelay(t *testing.T) {
	cfg := guardConfig()
	cfg.PowBits = 4
	cfg.PowBusy = 2
	cfg.CreatePerMin, cfg.JoinPerMin = 1000, 1000
	// Exempt: nothing is added for this address, only for the busy relay.
	cfg.Guard.BanExempt = []netip.Prefix{netip.MustParsePrefix("127.0.0.0/8"), netip.MustParsePrefix("::1/128")}
	url := startRelay(t, cfg) + "/v1"
	want := []int{4, 4, 5, 5, 6, 6, 6, 6, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7}
	for i, bits := range want {
		if got := createRoom(t, url, fmt.Sprint("room", i)); got != bits {
			t.Fatalf("room %d (%d created within the minute): %d bits, want %d", i+1, i, got, bits)
		}
	}
}

// An address that opens many rooms pays more: with m rooms created within 10 minutes m-3 bits,
// at most 3.
func TestProofOfWorkPerAddress(t *testing.T) {
	cfg := guardConfig()
	cfg.PowBits = 4
	cfg.PowBusy = 0 // never harder for everybody
	cfg.CreatePerMin = 1000
	hub, base := startHub(t, cfg)
	want := []int{4, 4, 4, 4, 5, 6, 7, 7, 7}
	for i, bits := range want {
		if got := createRoom(t, base+"/v1", fmt.Sprint("room", i)); got != bits {
			t.Fatalf("room %d (%d created by this address): %d bits, want %d", i+1, i, got, bits)
		}
	}
	// Another address still pays the base price, and old rooms are forgotten.
	if got := hub.powBits("203.0.113.7"); got != 4 {
		t.Fatalf("another address: %d bits, want 4", got)
	}
	hub.mu.Lock()
	for key, times := range hub.createdBy {
		for i := range times {
			times[i] = times[i].Add(-11 * time.Minute)
		}
		hub.createdBy[key] = times
	}
	hub.mu.Unlock()
	if got := hub.powBits("127.0.0.1"); got != 4 {
		t.Fatalf("after 10 minutes: %d bits, want 4", got)
	}
	hub.sweep(time.Now())
	hub.mu.Lock()
	left := len(hub.createdBy)
	hub.mu.Unlock()
	if left != 0 {
		t.Fatalf("%d address(es) still remembered after 10 minutes", left)
	}
}

// Busy relay and busy address together: still at most 3 bits more.
func TestProofOfWorkCap(t *testing.T) {
	cfg := guardConfig()
	cfg.PowBits = 10
	cfg.PowBusy = 1
	hub := NewHub(cfg)
	hub.mu.Lock()
	for range 20 {
		hub.noteCreatedLocked("203.0.113.7")
	}
	stored, storedBy := len(hub.created), len(hub.createdBy["203.0.113.7"])
	hub.mu.Unlock()
	if got := hub.powBits("203.0.113.7"); got != 13 {
		t.Fatalf("%d bits, want 13", got)
	}
	if stored > 4 || storedBy > 6 {
		t.Fatalf("remembered %d and %d rooms: more than the hardest proof needs", stored, storedBy)
	}
	cfg.PowBits = 0
	if got := NewHub(cfg).powBits("203.0.113.7"); got != 0 {
		t.Fatalf("proof of work off: %d bits", got)
	}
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
	cfg.JoinTimeout = time.Second
	url := startRelay(t, cfg) + "/v1"
	c := dial(t, url)
	start := time.Now()
	if !closedSoon(c.conn) {
		t.Fatal("idle connection not closed")
	}
	if d := time.Since(start); d > 3*time.Second {
		t.Fatalf("closed after %v", d)
	}

	// The time is for the whole handshake: asking for the proof of work does not start it again.
	c = dial(t, url)
	start = time.Now()
	time.Sleep(700 * time.Millisecond)
	c.write(map[string]any{"type": "enter", "room": "slow"})
	if msg, _ := c.next(); msg.Type != "proof" {
		t.Fatalf("expected proof, got %+v", msg)
	}
	if !closedSoon(c.conn) {
		t.Fatal("connection that never sends its proof not closed")
	}
	if d := time.Since(start); d > 1400*time.Millisecond {
		t.Fatalf("closed %v after connecting: the proof message started the timeout again", d)
	}
}

func TestQueueLimit(t *testing.T) {
	cfg := DefaultConfig()
	cfg.QueueBytes = 100
	cfg.QueueTotal = 0
	hub := NewHub(cfg)
	c := &Client{hub: hub, out: make(chan outMsg, 256)}
	for range 3 {
		c.push(outMsg{data: make([]byte, 40)})
	}
	if len(c.out) != 2 || c.queued.Load() != 80 {
		t.Fatalf("queued %d messages, %d bytes; want 2, 80", len(c.out), c.queued.Load())
	}
	p := &EthPort{hub: hub, out: make(chan []byte, 256)}
	for range 3 {
		p.push(make([]byte, 60))
	}
	if len(p.out) != 1 {
		t.Fatalf("Ethernet port queued %d frames, want 1", len(p.out))
	}
}

// All queues together hold at most connections.queueTotal.
func TestQueueTotal(t *testing.T) {
	cfg := DefaultConfig()
	cfg.QueueBytes = 100
	cfg.QueueTotal = 150
	hub := NewHub(cfg)
	a := &Client{hub: hub, out: make(chan outMsg, 256)}
	b := &Client{hub: hub, out: make(chan outMsg, 256)}
	p := &EthPort{hub: hub, out: make(chan []byte, 256)}
	a.push(outMsg{data: make([]byte, 60)})
	b.push(outMsg{data: make([]byte, 60)})
	p.push(make([]byte, 60)) // 180 in all: dropped
	b.push(outMsg{data: make([]byte, 40)})
	if len(a.out) != 1 || len(b.out) != 1 || len(p.out) != 0 || hub.queued.Load() != 120 {
		t.Fatalf("queued: a %d, b %d, port %d, %d bytes in all; want 1, 1, 0, 120", len(a.out), len(b.out), len(p.out), hub.queued.Load())
	}
	p.push(make([]byte, 30)) // exactly 150: fits
	if len(p.out) != 1 || hub.queued.Load() != 150 {
		t.Fatalf("a frame that just fits: %d frames, %d bytes", len(p.out), hub.queued.Load())
	}
	// What a connection that is gone still had waiting no longer counts.
	a.drain()
	p.drain()
	if hub.queued.Load() != 60 || a.queued.Load() != 0 || p.queued.Load() != 0 {
		t.Fatalf("after two connections left: %d bytes in all, want 60", hub.queued.Load())
	}
	p.push(make([]byte, 60))
	if len(p.out) != 1 {
		t.Fatal("no room in the queues although two of them were emptied")
	}
}

// The counter of all queues goes back to 0 when the connections of a real room are gone.
func TestQueueTotalGivenBack(t *testing.T) {
	hub, base := startHub(t, guardConfig())
	a, b := dial(t, base+"/v1"), dial(t, base+"/v1")
	a.sendJSON(map[string]any{"type": "enter", "room": "q"})
	ja, _ := a.expect("joined")
	b.sendJSON(map[string]any{"type": "enter", "room": "q"})
	b.expect("joined")
	ea := dialEth(t, base, ja.Token)
	for i := range 50 {
		a.conn.Write(t.Context(), websocket.MessageBinary, packet(0, fmt.Sprint("packet ", i)))
	}
	a.conn.CloseNow()
	b.conn.CloseNow()
	ea.conn.CloseNow()
	deadline := time.Now().Add(3 * time.Second)
	for {
		hub.mu.Lock()
		clients := len(hub.clients)
		hub.mu.Unlock()
		_, conns := hub.guard.Stats()
		if clients == 0 && conns == 0 {
			break
		}
		if time.Now().After(deadline) {
			t.Fatalf("%d clients, %d connections still open", clients, conns)
		}
		time.Sleep(20 * time.Millisecond)
	}
	if n := hub.queued.Load(); n != 0 {
		t.Fatalf("%d bytes still counted as waiting after everybody left", n)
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
	eth, err := tryDialEth(base, joined.Token)
	if err != nil {
		t.Fatalf("Ethernet port of a member while soft off: %v", err)
	}
	eth.CloseNow()
	status, health := healthz(t, srv.URL)
	if status != http.StatusServiceUnavailable || health["connections"] == nil || health["off"] == nil {
		t.Fatalf("/healthz while soft off: %d %v", status, health)
	}
}

// /healthz shows what a new room costs now and how many rooms were created within the minute.
func TestHealthzShowsProofOfWork(t *testing.T) {
	cfg := guardConfig()
	cfg.PowBits, cfg.PowBusy = 4, 2
	cfg.CreatePerMin, cfg.JoinPerMin = 1000, 1000
	cfg.Guard.BanExempt = []netip.Prefix{netip.MustParsePrefix("127.0.0.0/8"), netip.MustParsePrefix("::1/128")}
	base := startRelay(t, cfg)
	url := base + "/v1"
	check := func(bits, rooms float64) {
		t.Helper()
		_, health := healthz(t, "http"+strings.TrimPrefix(base, "ws"))
		pow, _ := health["proofOfWork"].(map[string]any)
		if pow["bits"] != bits || pow["roomsLastMinute"] != rooms {
			t.Fatalf("proofOfWork in /healthz: %v, want %v bits after %v rooms", health["proofOfWork"], bits, rooms)
		}
	}
	check(4, 0)
	createRoom(t, url, "h1")
	createRoom(t, url, "h2")
	check(5, 2) // busy from 2 rooms within the minute
}

func healthz(t *testing.T, httpURL string) (int, map[string]any) {
	t.Helper()
	resp, err := http.Get(httpURL + "/healthz")
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	var health map[string]any
	_ = json.NewDecoder(resp.Body).Decode(&health)
	return resp.StatusCode, health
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
	eth, err := tryDialEth(base, joined.Token)
	if err != nil {
		t.Fatalf("Ethernet port of a member on a full relay: %v", err)
	}
	eth.CloseNow()
}

// Over traffic.perDay nobody new gets in until midnight UTC; running games go on.
func TestDayBudget(t *testing.T) {
	cfg := guardConfig()
	cfg.DayBytes = 10_000
	hub, base := startHub(t, cfg)
	httpURL := "http" + strings.TrimPrefix(base, "ws")

	a, b := dial(t, base+"/v1"), dial(t, base+"/v1")
	a.sendJSON(map[string]any{"type": "enter", "room": "game"})
	joined, _ := a.expect("joined")
	b.sendJSON(map[string]any{"type": "enter", "room": "game"})
	b.expect("joined")
	if status, health := healthz(t, httpURL); status != http.StatusOK || health["ok"] != true || health["trafficToday"] == nil || health["budget"] != nil {
		t.Fatalf("/healthz before: %d %v", status, health)
	}

	// 12 KB delivered. The relay counts it when the member leaves or about a second later.
	payload := strings.Repeat("x", 3000)
	for range 4 {
		a.conn.Write(t.Context(), websocket.MessageBinary, packet(0, payload))
		b.expect("binary")
	}
	deadline := time.Now().Add(3 * time.Second)
	for {
		if _, over := hub.budget.state(time.Now()); over {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("12 KB delivered, but the budget of 10 KB is not used up")
		}
		time.Sleep(200 * time.Millisecond)
		a.conn.Write(t.Context(), websocket.MessageBinary, packet(0, "tick"))
		b.expect("binary")
	}

	// Nobody new gets in, with a text that says until when ...
	if _, err := tryDial(base + "/v1"); err == nil || !strings.Contains(err.Error(), "503") {
		t.Fatalf("new connection over the budget: %v, want HTTP 503", err)
	}
	resp, err := http.Get(httpURL + "/v1")
	if err != nil {
		t.Fatal(err)
	}
	text, _ := io.ReadAll(resp.Body)
	resp.Body.Close()
	if resp.StatusCode != http.StatusServiceUnavailable || !strings.Contains(string(text), "00:00 UTC") {
		t.Fatalf("answer over the budget: %d %q", resp.StatusCode, text)
	}
	status, health := healthz(t, httpURL)
	if status != http.StatusServiceUnavailable || health["ok"] != false || health["budget"] != true || health["trafficToday"].(float64) < 12000 {
		t.Fatalf("/healthz over the budget: %d %v", status, health)
	}
	// ... but the running game goes on, and its PC may still plug in its network card.
	a.conn.Write(t.Context(), websocket.MessageBinary, packet(0, "still here"))
	if _, data := b.expect("binary"); string(data[4:]) != "still here" {
		t.Fatalf("packet: %q", data)
	}
	eth, err := tryDialEth(base, joined.Token)
	if err != nil {
		t.Fatalf("Ethernet port of a member over the budget: %v", err)
	}
	eth.CloseNow()
	if c, err := tryDialEth(base, "wrong"); err == nil {
		c.CloseNow()
		t.Fatal("Ethernet port without a member's token accepted over the budget")
	}

	// Midnight UTC: it ends by itself.
	hub.budget.mu.Lock()
	hub.budget.day-- // what was counted is from yesterday now
	hub.budget.mu.Unlock()
	if status, health := healthz(t, httpURL); status != http.StatusOK || health["ok"] != true || health["budget"] != nil || health["trafficToday"].(float64) != 0 {
		t.Fatalf("/healthz on the next day: %d %v", status, health)
	}
	c := dial(t, base+"/v1")
	c.sendJSON(map[string]any{"type": "enter", "room": "game"})
	c.expect("joined")
}

func TestDayBudgetOff(t *testing.T) {
	b := dayBudget{}
	b.add(1<<40, time.Now())
	if used, over := b.state(time.Now()); over || used != 1<<40 {
		t.Fatalf("no budget set: used %d, over %v", used, over)
	}
}

// A room in which nothing is passed on for rooms.idle is closed, with a "bye" for its members.
func TestIdleRoom(t *testing.T) {
	cfg := guardConfig()
	cfg.RoomIdle = 400 * time.Millisecond
	hub, base := startHub(t, cfg)

	lonely := dial(t, base+"/v1")
	lonely.sendJSON(map[string]any{"type": "enter", "room": "forgotten"})
	lonely.expect("joined")
	a, b := dial(t, base+"/v1"), dial(t, base+"/v1")
	a.sendJSON(map[string]any{"type": "enter", "room": "game"})
	a.expect("joined")
	b.sendJSON(map[string]any{"type": "enter", "room": "game"})
	b.expect("joined")

	hub.sweep(time.Now()) // nothing is idle yet
	time.Sleep(500 * time.Millisecond)
	// Somebody alone sends to nobody: nothing is passed on, that keeps no room open.
	lonely.conn.Write(t.Context(), websocket.MessageBinary, packet(0, "anybody?"))
	a.conn.Write(t.Context(), websocket.MessageBinary, packet(0, "move"))
	b.expect("binary")
	hub.sweep(time.Now())

	bye, _ := lonely.expect("bye")
	if bye.Code != "idle" || bye.Message == "" {
		t.Fatalf("bye: %+v", bye)
	}
	if !closedSoon(lonely.conn) {
		t.Fatal("connection of the idle room not closed")
	}
	// The room in use goes on.
	b.conn.Write(t.Context(), websocket.MessageBinary, packet(0, "still playing"))
	if _, data := a.expect("binary"); string(data[4:]) != "still playing" {
		t.Fatalf("packet: %q", data)
	}
	deadline := time.Now().Add(3 * time.Second)
	for {
		hub.mu.Lock()
		rooms := len(hub.rooms)
		hub.mu.Unlock()
		if rooms == 1 {
			break
		}
		if time.Now().After(deadline) {
			t.Fatalf("%d rooms, want only the one in use", rooms)
		}
		time.Sleep(20 * time.Millisecond)
	}
}

func TestIdleRoomsOff(t *testing.T) {
	cfg := guardConfig()
	cfg.RoomIdle = 0
	hub, base := startHub(t, cfg)
	c := dial(t, base+"/v1")
	c.sendJSON(map[string]any{"type": "enter", "room": "quiet"})
	c.expect("joined")
	hub.sweep(time.Now().Add(10 * time.Hour)) // below rooms.ttl
	ctx, cancel := context.WithTimeout(context.Background(), 300*time.Millisecond)
	defer cancel()
	for {
		_, data, err := c.conn.Read(ctx)
		if err != nil {
			break // nothing more comes: still open
		}
		if strings.Contains(string(data), `"bye"`) {
			t.Fatalf("room closed although rooms.idle is off: %s", data)
		}
	}
}

// A room older than rooms.ttl is closed with the bye "expired".
func TestExpiredRoom(t *testing.T) {
	cfg := guardConfig()
	cfg.RoomTTL = 200 * time.Millisecond
	hub, base := startHub(t, cfg)
	a, b := dial(t, base+"/v1"), dial(t, base+"/v1")
	a.sendJSON(map[string]any{"type": "enter", "room": "long"})
	a.expect("joined")
	b.sendJSON(map[string]any{"type": "enter", "room": "long"})
	b.expect("joined")
	time.Sleep(300 * time.Millisecond)
	hub.sweep(time.Now())
	for _, c := range []*testClient{a, b} {
		if bye, _ := c.expect("bye"); bye.Code != "expired" || bye.Message == "" {
			t.Fatalf("bye: %+v", bye)
		}
		if !closedSoon(c.conn) {
			t.Fatal("connection of the expired room not closed")
		}
	}
}

// Shutdown: everybody gets the bye "restart", also who is not in a room yet.
func TestShutdownSaysBye(t *testing.T) {
	hub, base := startHub(t, guardConfig())
	member := dial(t, base+"/v1")
	member.sendJSON(map[string]any{"type": "enter", "room": "game"})
	member.expect("joined")
	waiting := dial(t, base+"/v1")

	start := time.Now()
	hub.Shutdown(time.Second)
	if d := time.Since(start); d > 900*time.Millisecond {
		t.Fatalf("Shutdown took %v with two clients that listen", d)
	}
	for name, c := range map[string]*testClient{"member": member, "waiting": waiting} {
		if bye, _ := c.expect("bye"); bye.Code != "restart" || bye.Message == "" {
			t.Fatalf("%s: bye %+v", name, bye)
		}
		if !closedSoon(c.conn) {
			t.Fatalf("%s: connection not closed", name)
		}
	}
	if _, err := tryDial(base + "/v1"); err == nil || !strings.Contains(err.Error(), "503") {
		t.Fatalf("new connection during the shutdown: %v, want HTTP 503", err)
	}
	// Ending the handshake was the relay's doing: no strike for it.
	hub.guard.mu.Lock()
	strikes := len(hub.guard.strikes)
	hub.guard.mu.Unlock()
	if strikes != 0 {
		t.Fatal("the client that was still waiting got a strike for the shutdown")
	}
}

// The listener takes only so many TCP connections; WebSockets (hijacked connections) give
// their place back when they close.
func TestLimitListener(t *testing.T) {
	inner, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	ln := newLimitListener(inner, 2)
	cfg := guardConfig()
	cfg.Origins = []string{"*"}
	srv := &http.Server{Handler: NewHub(cfg).Routes()}
	go srv.Serve(ln)
	defer srv.Close()
	addr := inner.Addr().String()
	free := func() int { return len(ln.(*limitListener).free) }

	// refused: the relay closes the connection without an answer.
	refused := func() bool {
		conn, err := net.DialTimeout("tcp", addr, 2*time.Second)
		if err != nil {
			return true
		}
		defer conn.Close()
		fmt.Fprintf(conn, "GET /healthz HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n")
		conn.SetReadDeadline(time.Now().Add(2 * time.Second))
		data, _ := io.ReadAll(conn)
		return !strings.Contains(string(data), "200 OK")
	}

	a, b := dial(t, "ws://"+addr+"/v1"), dial(t, "ws://"+addr+"/v1")
	if free() != 0 {
		t.Fatalf("%d places free with two WebSockets open, want 0", free())
	}
	if !refused() {
		t.Fatal("third connection was answered")
	}
	// A WebSocket that closes gives its place back, once.
	a.conn.CloseNow()
	deadline := time.Now().Add(3 * time.Second)
	for free() != 1 {
		if time.Now().After(deadline) {
			t.Fatalf("%d places free after one WebSocket closed, want 1", free())
		}
		time.Sleep(20 * time.Millisecond)
	}
	if refused() {
		t.Fatal("no connection possible after one WebSocket closed")
	}
	b.conn.CloseNow()
	for free() != 2 {
		if time.Now().After(deadline) {
			t.Fatalf("%d places free after everything closed, want 2", free())
		}
		time.Sleep(20 * time.Millisecond)
	}

	// Closing twice gives one place back, not two.
	client, server := net.Pipe()
	defer client.Close()
	<-ln.(*limitListener).free
	c := &limitConn{Conn: server, free: ln.(*limitListener).free}
	c.Close()
	c.Close()
	if free() != 2 {
		t.Fatalf("%d places free after closing one connection twice, want 2", free())
	}
}
