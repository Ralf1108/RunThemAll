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
)

func writeFile(t *testing.T, name, content string) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), name)
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
	return path
}

func TestConfigDefaultsRoundTrip(t *testing.T) {
	data, err := json.MarshalIndent(fileFromConfig(DefaultConfig()), "", "  ")
	if err != nil {
		t.Fatal(err)
	}
	cfg, err := LoadConfig(writeFile(t, "config.json", string(data)))
	if err != nil {
		t.Fatal(err)
	}
	if cfg.BytePerSec != 64<<10 || cfg.Guard.VolumeBytes != 200<<20 || cfg.Guard.BanTime != 10*time.Minute ||
		cfg.Guard.AutoOffBans != 10 || cfg.MaxMembers != 8 || cfg.LAN.String() != "192.168.77.0/24" ||
		cfg.RoomIdle != 30*time.Minute || cfg.PowBusy != 30 || cfg.QueueTotal != 256<<20 || cfg.DayBytes != 100<<30 ||
		cfg.Guard.IPv6Wide != 4 || cfg.LogRooms {
		t.Fatalf("defaults changed on the way: %+v", cfg)
	}
	for _, want := range []string{`"perSecond": "64KB"`, `"volume": "200MB"`, `"time": "10m"`, `"maxBans": 10`,
		`"idle": "30m"`, `"proofOfWorkBusy": 30`, `"queueTotal": "256MB"`, `"perDay": "100GB"`, `"ipv6Wide": 4`, `"rooms": false`} {
		if !strings.Contains(string(data), want) {
			t.Errorf("printed config lacks %s:\n%s", want, data)
		}
	}
}

func TestConfigPartialFile(t *testing.T) {
	cfg, err := LoadConfig(writeFile(t, "config.json", `{
		"origins": ["ralf1108.github.io", "localhost:*"],
		"trustProxy": true,
		"rooms": {"maxMembers": 4, "idle": 0, "proofOfWorkBusy": 100},
		"connections": {"queueTotal": 0},
		"traffic": {"perSecond": "32KB", "volume": 104857600, "perDay": "1.5GB"},
		"bans": {"time": "5m", "factor": 2, "exempt": ["192.168.0.0/16"], "ipv6Wide": 0},
		"autoOff": {"maxBans": 3, "window": 600},
		"log": {"rooms": true},
		"lan": "off"
	}`))
	if err != nil {
		t.Fatal(err)
	}
	if !cfg.TrustProxy || len(cfg.Origins) != 2 || cfg.MaxMembers != 4 || cfg.MaxRooms != 1000 ||
		cfg.BytePerSec != 32<<10 || cfg.Guard.VolumeBytes != 100<<20 || cfg.Guard.BanTime != 5*time.Minute ||
		cfg.Guard.BanFactor != 2 || len(cfg.Guard.BanExempt) != 1 || cfg.Guard.AutoOffBans != 3 ||
		cfg.Guard.AutoOffWindow != 10*time.Minute || cfg.LAN.IsValid() ||
		cfg.RoomIdle != 0 || cfg.PowBusy != 100 || cfg.QueueTotal != 0 || cfg.DayBytes != 3<<29 || cfg.Guard.IPv6Wide != 0 ||
		!cfg.LogRooms || cfg.PowBits != 18 || cfg.RoomTTL != 12*time.Hour {
		t.Fatalf("partial config: %+v", cfg)
	}
}

func TestConfigErrors(t *testing.T) {
	for name, content := range map[string]string{
		"unknown field": `{"trustProxi": true}`,
		"bad size":      `{"traffic": {"perSecond": "lots"}}`,
		"bad duration":  `{"bans": {"time": "ten minutes"}}`,
		"bad address":   `{"bans": {"always": ["not-an-ip"]}}`,
		"no origins":    `{"origins": []}`,
		"half tls":      `{"tls": {"cert": "a.pem"}}`,
		"small total":   `{"connections": {"queue": "1MB", "queueTotal": "512KB"}}`,
		"short idle":    `{"rooms": {"idle": "10s"}}`,
		"busy below 0":  `{"rooms": {"proofOfWorkBusy": -1}}`,
		"one network":   `{"bans": {"ipv6Wide": 1}}`,
		"password":      `{"rooms": {"password": true}}`,
	} {
		if _, err := LoadConfig(writeFile(t, "config.json", content)); err == nil {
			t.Errorf("%s: accepted", name)
		} else {
			t.Logf("%s: %v", name, err)
		}
	}
}

func TestBanLogSurvivesRestart(t *testing.T) {
	dir := t.TempDir()
	cfg := GuardConfig{BanStrikes: 1, BanWindow: time.Minute, BanTime: 10 * time.Minute, BanFactor: 3, BanMax: 24 * time.Hour,
		BanLog: filepath.Join(dir, "bans.jsonl")}
	g := NewGuard(cfg)
	if err := g.Open(); err != nil {
		t.Fatal(err)
	}
	g.Strike("203.0.113.7", "invalid requests")
	g.Strike("203.0.113.7", "invalid requests") // ban 1
	g.logFile.Close()
	data, _ := os.ReadFile(cfg.BanLog)
	if !strings.Contains(string(data), `"event":"ban","address":"203.0.113.7"`) || !strings.Contains(string(data), `"reason":"invalid requests"`) {
		t.Fatalf("ban log: %s", data)
	}

	// A new relay (restart): the ban still runs, and the next ban counts as the second one today.
	g2 := NewGuard(cfg)
	if err := g2.Open(); err != nil {
		t.Fatal(err)
	}
	defer g2.logFile.Close()
	if banned, _ := g2.Banned("203.0.113.7"); !banned {
		t.Fatal("ban lost after a restart")
	}
	g2.mu.Lock()
	delete(g2.bans, "203.0.113.7") // ban over
	g2.mu.Unlock()
	g2.Strike("203.0.113.7", "again")
	g2.Strike("203.0.113.7", "again")
	_, b := g2.Banned("203.0.113.7")
	if got := time.Until(b.until).Round(time.Minute); got != 30*time.Minute {
		t.Fatalf("second ban after restart: %v, want 30m", got)
	}
}

func TestAutoOff(t *testing.T) {
	dir := t.TempDir()
	cfg := guardConfig()
	cfg.Guard.BanStrikes = 1
	cfg.Guard.AutoOffBans = 2
	cfg.Guard.AutoOffWindow = time.Hour
	cfg.Guard.StateFile = filepath.Join(dir, "auto-off.json")
	cfg.Guard.BanLog = filepath.Join(dir, "bans.jsonl")
	cfg.Origins = []string{"*"}
	hub := NewHub(cfg)
	if err := hub.guard.Open(); err != nil {
		t.Fatal(err)
	}
	srv := httptest.NewServer(hub.Routes())
	defer srv.Close()
	base := "ws" + strings.TrimPrefix(srv.URL, "http")

	// Somebody exempt is in a room: auto-off closes even that connection.
	member := dial(t, base+"/v1")
	member.sendJSON(map[string]any{"type": "enter", "room": "lan"})
	member.next()

	// Three addresses get banned (more than 2 bans within an hour).
	for _, ip := range []string{"203.0.113.1", "203.0.113.2", "203.0.113.3"} {
		hub.guard.Strike(ip, "test")
		hub.guard.Strike(ip, "test")
	}
	if hub.guard.Off() == nil {
		t.Fatal("not switched off after 3 bans")
	}
	if !closedSoon(member.conn) {
		t.Fatal("open connection not closed by auto-off")
	}
	if _, err := tryDial(base + "/v1"); err == nil {
		t.Fatal("new connection accepted while switched off")
	}
	resp, err := http.Get(srv.URL + "/healthz")
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusServiceUnavailable {
		t.Fatalf("/healthz while off: %d", resp.StatusCode)
	}
	state, err := os.ReadFile(cfg.Guard.StateFile)
	if err != nil || !strings.Contains(string(state), "3 bans within 1 hour") {
		t.Fatalf("state file: %s %v", state, err)
	}
	hub.guard.logFile.Close()
	logData, _ := os.ReadFile(cfg.Guard.BanLog)
	if strings.Count(string(logData), `"event":"ban"`) != 3 || !strings.Contains(string(logData), `"event":"auto-off"`) {
		t.Fatalf("ban log: %s", logData)
	}

	// After a restart it stays off, until the state file is gone.
	g := NewGuard(cfg.Guard)
	if err := g.Open(); err != nil {
		t.Fatal(err)
	}
	if g.Off() == nil {
		t.Fatal("switched on again by a restart")
	}
	g.logFile.Close()
	os.Remove(cfg.Guard.StateFile)
	g = NewGuard(cfg.Guard)
	if err := g.Open(); err != nil {
		t.Fatal(err)
	}
	defer g.logFile.Close()
	if g.Off() != nil {
		t.Fatal("still off after the state file was deleted")
	}
}
