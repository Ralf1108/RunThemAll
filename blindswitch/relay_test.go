package main

import (
	"bytes"
	"context"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"
)

// startHub starts a relay in this process; base is its WebSocket address ("ws://127.0.0.1:port").
func startHub(t *testing.T, cfg Config) (hub *Hub, base string) {
	t.Helper()
	cfg.Origins = []string{"*"}
	hub = NewHub(cfg)
	srv := httptest.NewServer(hub.Routes())
	t.Cleanup(srv.Close)
	return hub, "ws" + strings.TrimPrefix(srv.URL, "http")
}

func startRelay(t *testing.T, cfg Config) string {
	t.Helper()
	_, base := startHub(t, cfg)
	return base
}

type testClient struct {
	t       *testing.T
	conn    *websocket.Conn
	welcome ctrlOut // the relay's first message
	proof   ctrlOut // the proof of work the relay asked for, if it did (sendJSON)
	pending []ctrlOut
}

// dial connects; on the control socket it reads the relay's welcome (a refused connection has
// none: that message stays for next).
func dial(t *testing.T, url string) *testClient {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	conn, _, err := websocket.Dial(ctx, url, nil)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { conn.CloseNow() })
	c := &testClient{t: t, conn: conn}
	if strings.HasSuffix(url, "/v1") {
		if msg, _ := c.next(); msg.Type == "welcome" {
			c.welcome = msg
		} else {
			c.pending = append(c.pending, msg)
		}
	}
	return c
}

// tryDialEth opens the Ethernet port of the member with this token, like the page does: the
// token goes as WebSocket subprotocol, not in the URL.
func tryDialEth(base, token string) (*websocket.Conn, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	conn, _, err := websocket.Dial(ctx, base+"/v1/eth", &websocket.DialOptions{Subprotocols: []string{"blindswitch." + token}})
	return conn, err
}

func dialEth(t *testing.T, base, token string) *testClient {
	t.Helper()
	conn, err := tryDialEth(base, token)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { conn.CloseNow() })
	if got := conn.Subprotocol(); got != "blindswitch."+token {
		t.Fatalf("the relay selected the subprotocol %q, a browser would give up", got)
	}
	return &testClient{t: t, conn: conn}
}

// solvePow finds the proof of work for a "proof" message, like the page does.
func solvePow(t *testing.T, p ctrlOut) uint64 {
	challenge, err := hex.DecodeString(p.Challenge)
	if err != nil || len(challenge) != 16 {
		t.Fatalf("bad challenge %q", p.Challenge)
	}
	for n := uint64(0); ; n++ {
		if powOK(challenge, n, p.Bits) {
			return n
		}
	}
}

// noPow finds a number that is no proof of work for a "proof" message.
func noPow(t *testing.T, p ctrlOut) uint64 {
	challenge, _ := hex.DecodeString(p.Challenge)
	for n := uint64(1); ; n++ {
		if !powOK(challenge, n, p.Bits) {
			return n
		}
	}
}

// write sends a message as it is.
func (c *testClient) write(v any) {
	c.t.Helper()
	b, _ := json.Marshal(v)
	if err := c.conn.Write(context.Background(), websocket.MessageText, b); err != nil {
		c.t.Fatal(err)
	}
}

// sendJSON sends a message. An "enter" without "pow" is done like the page does it: when the
// relay answers with "proof" (the room is new), the proof of work is solved and "enter" is
// sent again with it. The relay's answer to that stays for next.
func (c *testClient) sendJSON(v any) {
	c.t.Helper()
	c.write(v)
	b, _ := json.Marshal(v)
	var m map[string]any
	if json.Unmarshal(b, &m) != nil || m["type"] != "enter" || m["pow"] != nil {
		return
	}
	msg, _ := c.next()
	if msg.Type != "proof" {
		c.pending = append(c.pending, msg)
		return
	}
	c.proof = msg
	m["pow"] = solvePow(c.t, msg)
	c.write(m)
}

// next returns the next message; text messages are decoded.
func (c *testClient) next() (ctrlOut, []byte) {
	c.t.Helper()
	if len(c.pending) > 0 {
		msg := c.pending[0]
		c.pending = c.pending[1:]
		return msg, nil
	}
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	typ, data, err := c.conn.Read(ctx)
	if err != nil {
		c.t.Fatal(err)
	}
	if typ == websocket.MessageBinary {
		return ctrlOut{Type: "binary"}, data
	}
	var msg ctrlOut
	if err := json.Unmarshal(data, &msg); err != nil {
		c.t.Fatal(err)
	}
	return msg, nil
}

// expect skips "members" updates until a message of the given type arrives.
func (c *testClient) expect(typ string) (ctrlOut, []byte) {
	c.t.Helper()
	for {
		msg, data := c.next()
		if msg.Type == typ {
			return msg, data
		}
		if msg.Type != "members" {
			c.t.Fatalf("expected %s, got %+v", typ, msg)
		}
	}
}

func packet(to uint32, payload string) []byte {
	b := make([]byte, 4+len(payload))
	binary.BigEndian.PutUint32(b, to)
	copy(b[4:], payload)
	return b
}

// A room ID as RunThemAll derives it from room name and password: 32 hex digits.
const roomID = "3f9a1c0e5b7d2a4886f0c1d2e3a4b5c6"

func TestRoomAndPackets(t *testing.T) {
	url := startRelay(t, DefaultConfig()) + "/v1"
	host := dial(t, url)
	if host.welcome.Version == "" || host.welcome.Challenge != "" || host.welcome.Bits != 0 {
		t.Fatalf("welcome: %+v, want the version and nothing about a proof of work", host.welcome)
	}
	host.sendJSON(map[string]string{"type": "enter", "room": roomID, "name": "Host"})
	joined, _ := host.expect("joined")
	if joined.Host != joined.Peer || joined.Room != roomID || joined.Token == "" || joined.Num != 1 || joined.Version == "" {
		t.Fatalf("unexpected joined message %+v", joined)
	}
	if host.proof.Bits != DefaultConfig().PowBits || len(host.proof.Challenge) != 32 {
		t.Fatalf("a new room needs a proof of work, the relay asked for %+v", host.proof)
	}

	// The same ID in other letters is the same room; entering a room that exists needs no proof.
	guest := dial(t, url)
	guest.sendJSON(map[string]string{"type": "enter", "room": strings.ToUpper(roomID), "name": "Guest"})
	gj, _ := guest.expect("joined")
	if gj.Host != joined.Peer || gj.Room != roomID || gj.Num != 2 {
		t.Fatalf("the guest is not in the host's room: %+v", gj)
	}
	if guest.proof.Type != "" {
		t.Fatalf("proof of work asked for a room that exists: %+v", guest.proof)
	}
	members, _ := host.expect("members")
	for len(members.Members) < 2 {
		members, _ = host.expect("members")
	}
	if members.Members[1].Name != "Guest" || members.Members[0].Name != "Host" || !members.Members[0].Host {
		t.Fatalf("members: %+v", members)
	}

	// Unicast host -> guest arrives with the sender's peer ID in front.
	if err := host.conn.Write(context.Background(), websocket.MessageBinary, packet(gj.Peer, "hello")); err != nil {
		t.Fatal(err)
	}
	_, data := guest.expect("binary")
	if binary.BigEndian.Uint32(data) != joined.Peer || string(data[4:]) != "hello" {
		t.Fatalf("unexpected packet %q", data)
	}
	// Broadcast guest -> everybody else.
	if err := guest.conn.Write(context.Background(), websocket.MessageBinary, packet(0, "all")); err != nil {
		t.Fatal(err)
	}
	_, data = host.expect("binary")
	if binary.BigEndian.Uint32(data) != gj.Peer || string(data[4:]) != "all" {
		t.Fatalf("unexpected broadcast %q", data)
	}
	// JSON messages.
	guest.sendJSON(map[string]any{"type": "msg", "data": map[string]string{"hi": "there"}})
	msg, _ := host.expect("msg")
	if msg.From != gj.Peer || !bytes.Contains(msg.Data, []byte("there")) {
		t.Fatalf("unexpected msg %+v", msg)
	}

	// The host leaves: the guest becomes host.
	host.conn.Close(websocket.StatusNormalClosure, "")
	for {
		m, _ := guest.expect("members")
		if len(m.Members) == 1 {
			if m.Host != gj.Peer {
				t.Fatalf("guest should be host now: %+v", m)
			}
			break
		}
	}
}

// What is not "enter" with a room is refused: the old "create" and "join" too.
func TestHandshakeErrors(t *testing.T) {
	url := startRelay(t, DefaultConfig()) + "/v1"
	for name, hello := range map[string]map[string]string{
		"create":     {"type": "create"},
		"join":       {"type": "join", "room": "AAAAA-BBBBB"},
		"no room":    {"type": "enter"},
		"empty room": {"type": "enter", "room": "   "},
	} {
		c := dial(t, url)
		c.sendJSON(hello)
		if msg, _ := c.next(); msg.Type != "error" || msg.Code != "protocol" {
			t.Errorf("%s: expected the error protocol, got %+v", name, msg)
		}
		if !closedSoon(c.conn) {
			t.Errorf("%s: connection not closed after the error", name)
		}
	}
}

func TestRoomFull(t *testing.T) {
	cfg := DefaultConfig()
	cfg.MaxMembers = 1
	url := startRelay(t, cfg) + "/v1"
	host := dial(t, url)
	host.sendJSON(map[string]string{"type": "enter", "room": roomID})
	host.expect("joined")
	second := dial(t, url)
	second.sendJSON(map[string]string{"type": "enter", "room": roomID})
	if msg, _ := second.next(); msg.Code != "full" {
		t.Fatalf("expected full, got %+v", msg)
	}
}

func TestRelayFullOfRooms(t *testing.T) {
	cfg := DefaultConfig()
	cfg.MaxRooms = 1
	url := startRelay(t, cfg) + "/v1"
	host := dial(t, url)
	host.sendJSON(map[string]string{"type": "enter", "room": "one"})
	host.expect("joined")
	// "busy" comes at once: nobody is asked for a proof of work for a room there is no place for.
	second := dial(t, url)
	second.write(map[string]string{"type": "enter", "room": "two"})
	if msg, _ := second.next(); msg.Code != "busy" {
		t.Fatalf("expected busy, got %+v", msg)
	}
	// The room that exists can still be entered.
	guest := dial(t, url)
	guest.sendJSON(map[string]string{"type": "enter", "room": "one"})
	guest.expect("joined")
}

func TestCreateRateLimit(t *testing.T) {
	cfg := DefaultConfig()
	cfg.CreatePerMin = 2
	url := startRelay(t, cfg) + "/v1"
	var last ctrlOut
	for _, room := range []string{"a", "b", "c"} {
		c := dial(t, url)
		c.sendJSON(map[string]string{"type": "enter", "room": room})
		last, _ = c.next()
	}
	if last.Code != "rate-limited" {
		t.Fatalf("third room should be refused, got %+v", last)
	}
	// Entering a room that exists is no new room.
	c := dial(t, url)
	c.sendJSON(map[string]string{"type": "enter", "room": "a"})
	c.expect("joined")
}

func TestEthernetSwitch(t *testing.T) {
	base := startRelay(t, DefaultConfig())
	a := dial(t, base+"/v1")
	a.sendJSON(map[string]string{"type": "enter", "room": roomID})
	ja, _ := a.expect("joined")
	b := dial(t, base+"/v1")
	b.sendJSON(map[string]string{"type": "enter", "room": roomID})
	jb, _ := b.expect("joined")
	if ja.Num != 1 || jb.Num != 2 {
		t.Fatalf("numbers in the room: %d, %d", ja.Num, jb.Num)
	}

	ea := dialEth(t, base, ja.Token)
	eb := dialEth(t, base, jb.Token)
	time.Sleep(100 * time.Millisecond) // ports registered

	macA := []byte{2, 0, 0, 0, 0, 0xa}
	macB := []byte{2, 0, 0, 0, 0, 0xb}
	frame := func(dst, src []byte, body string) []byte {
		f := append(append(append([]byte{}, dst...), src...), 0x08, 0x00)
		return append(f, body...)
	}
	bcast := []byte{0xff, 0xff, 0xff, 0xff, 0xff, 0xff}
	ctx := context.Background()
	// Broadcast from A reaches B (and A's MAC is learned).
	_ = ea.conn.Write(ctx, websocket.MessageBinary, frame(bcast, macA, "who"))
	_, got := eb.expect("binary")
	if !bytes.HasSuffix(got, []byte("who")) {
		t.Fatalf("broadcast not forwarded: %q", got)
	}
	// Unicast reply from B to A.
	_ = eb.conn.Write(ctx, websocket.MessageBinary, frame(macA, macB, "me"))
	_, got = ea.expect("binary")
	if !bytes.HasSuffix(got, []byte("me")) {
		t.Fatalf("unicast not forwarded: %q", got)
	}
}

// The token of an Ethernet port comes as WebSocket subprotocol "blindswitch.<token>" only.
func TestEthernetToken(t *testing.T) {
	base := startRelay(t, DefaultConfig())
	a := dial(t, base+"/v1")
	a.sendJSON(map[string]string{"type": "enter", "room": roomID})
	ja, _ := a.expect("joined")

	dialEth(t, base, ja.Token) // checks the subprotocol the relay selected

	// Among other subprotocols it is found too.
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	conn, _, err := websocket.Dial(ctx, base+"/v1/eth", &websocket.DialOptions{Subprotocols: []string{"binary", "blindswitch." + ja.Token}})
	if err != nil {
		t.Fatalf("token as second subprotocol: %v", err)
	}
	if conn.Subprotocol() != "blindswitch."+ja.Token {
		t.Fatalf("selected subprotocol %q", conn.Subprotocol())
	}
	conn.CloseNow()

	// The URL is no place for a secret: ?token= is not read any more.
	if c, _, err := websocket.Dial(ctx, base+"/v1/eth?token="+ja.Token, nil); err == nil {
		c.CloseNow()
		t.Fatal("token in the URL was accepted")
	} else if !strings.Contains(err.Error(), "403") {
		t.Fatalf("token in the URL: %v, want HTTP 403", err)
	}
	for _, token := range []string{"wrong", ""} {
		if c, err := tryDialEth(base, token); err == nil {
			c.CloseNow()
			t.Fatalf("token %q was accepted", token)
		}
	}
	// A subprotocol without the prefix is no token.
	if c, _, err := websocket.Dial(ctx, base+"/v1/eth", &websocket.DialOptions{Subprotocols: []string{ja.Token}}); err == nil {
		c.CloseNow()
		t.Fatal("token without the prefix blindswitch. was accepted")
	}
}

// Room names: spaces collapsed, compared ignoring case, the room keeps its creator's spelling.
func TestRoomNames(t *testing.T) {
	url := startRelay(t, DefaultConfig()) + "/v1"
	a := dial(t, url)
	a.sendJSON(map[string]string{"type": "enter", "room": "  Doom   Night ", "name": "Alice"})
	ja, _ := a.expect("joined")
	if ja.Room != "Doom Night" || ja.Host != ja.Peer {
		t.Fatalf("unexpected joined message %+v", ja)
	}
	b := dial(t, url)
	b.sendJSON(map[string]string{"type": "enter", "room": "DOOM NIGHT", "name": "Bob"})
	jb, _ := b.expect("joined")
	if jb.Room != "Doom Night" || jb.Host != ja.Peer || jb.Num != 2 {
		t.Fatalf("Bob did not land in Alice's room: %+v", jb)
	}
	// The relay knows no passwords: a "password" field is ignored, like every unknown field.
	c := dial(t, url)
	c.sendJSON(map[string]string{"type": "enter", "room": "doom night", "password": "x"})
	if jc, _ := c.expect("joined"); jc.Host != ja.Peer {
		t.Fatalf("third member: %+v", jc)
	}
	long := dial(t, url)
	long.sendJSON(map[string]string{"type": "enter", "room": strings.Repeat("x", 40)})
	if jl, _ := long.expect("joined"); jl.Room != strings.Repeat("x", 32) {
		t.Fatalf("room name not cut to 32 characters: %+v", jl)
	}
}

func TestClientIPBehindProxy(t *testing.T) {
	h := NewHub(Config{TrustProxy: true})
	r := httptest.NewRequest("GET", "/v1", nil)
	r.RemoteAddr = "127.0.0.1:5000"
	r.Header.Set("X-Forwarded-For", "6.6.6.6, 203.0.113.7") // first entry made up by the client
	if got := h.clientIP(r); got != "203.0.113.7" {
		t.Fatalf("clientIP = %s, want the entry of the proxy", got)
	}
	h = NewHub(Config{})
	if got := h.clientIP(r); got != "127.0.0.1" {
		t.Fatalf("without -trust-proxy: %s", got)
	}
}
