package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/netip"
	"os"
	"strconv"
	"strings"
	"time"
)

// FileConfig is config.json: every setting of the relay. Missing fields keep their defaults
// (DefaultConfig); unknown fields are an error, so typos do not go unnoticed. Durations are
// strings like "10m" or "12h", sizes strings like "64KB" or "200MB" (or plain numbers: seconds,
// bytes). `blindswitch -print-config` prints the defaults as a starting point.
type FileConfig struct {
	Listen     string   `json:"listen"`
	TLS        tlsFile  `json:"tls"`
	Origins    []string `json:"origins"`
	TrustProxy bool     `json:"trustProxy"`
	Rooms      struct {
		Max             int      `json:"max"`
		MaxMembers      int      `json:"maxMembers"`
		TTL             Duration `json:"ttl"`
		Idle            Duration `json:"idle"`
		ProofOfWork     int      `json:"proofOfWork"`
		ProofOfWorkBusy int      `json:"proofOfWorkBusy"`
	} `json:"rooms"`
	Connections struct {
		Max         int      `json:"max"`
		JoinTimeout Duration `json:"joinTimeout"`
		Queue       Size     `json:"queue"`
		QueueTotal  Size     `json:"queueTotal"`
	} `json:"connections"`
	Messages struct {
		MaxSize   Size    `json:"maxSize"`
		PerSecond float64 `json:"perSecond"`
	} `json:"messages"`
	Traffic struct {
		PerSecond    Size     `json:"perSecond"`
		Burst        Size     `json:"burst"`
		Volume       Size     `json:"volume"`
		VolumeWindow Duration `json:"volumeWindow"`
		PerDay       Size     `json:"perDay"`
	} `json:"traffic"`
	PerAddress struct {
		RoomsPerMinute       float64 `json:"roomsPerMinute"`
		JoinsPerMinute       float64 `json:"joinsPerMinute"`
		ConnectionsPerMinute float64 `json:"connectionsPerMinute"`
		MaxConnections       int     `json:"maxConnections"`
		MaxRooms             int     `json:"maxRooms"`
		MaxWaiting           int     `json:"maxWaiting"`
	} `json:"perAddress"`
	Bans struct {
		Strikes  int      `json:"strikes"`
		Window   Duration `json:"window"`
		Time     Duration `json:"time"`
		Factor   float64  `json:"factor"`
		Max      Duration `json:"max"`
		IPv6Wide int      `json:"ipv6Wide"`
		Always   []string `json:"always"`
		Exempt   []string `json:"exempt"`
		Log      string   `json:"log"`
		Keep     Duration `json:"keep"`
	} `json:"bans"`
	AutoOff struct {
		MaxBans   int      `json:"maxBans"`
		Window    Duration `json:"window"`
		Mode      string   `json:"mode"`
		StateFile string   `json:"stateFile"`
	} `json:"autoOff"`
	Log struct {
		Rooms bool `json:"rooms"`
	} `json:"log"`
	LAN string `json:"lan"`
}

type tlsFile struct {
	Cert string `json:"cert"`
	Key  string `json:"key"`
}

// Duration in JSON: "90s", "10m", "12h", or a number of seconds.
type Duration time.Duration

func (d Duration) MarshalJSON() ([]byte, error) {
	return json.Marshal(formatDuration(time.Duration(d)))
}

func (d *Duration) UnmarshalJSON(b []byte) error {
	var s string
	if json.Unmarshal(b, &s) == nil {
		v, err := time.ParseDuration(s)
		if err != nil || v < 0 {
			return fmt.Errorf("not a duration: %q (e.g. \"10m\", \"12h\")", s)
		}
		*d = Duration(v)
		return nil
	}
	var secs float64
	if err := json.Unmarshal(b, &secs); err != nil || secs < 0 {
		return fmt.Errorf("not a duration: %s", b)
	}
	*d = Duration(secs * float64(time.Second))
	return nil
}

// Size in JSON: "64KB", "8MB", "200MB", "1GB" (1024-based), or a number of bytes.
type Size int64

func (s Size) MarshalJSON() ([]byte, error) { return json.Marshal(formatSize(int64(s))) }

func (s *Size) UnmarshalJSON(b []byte) error {
	var text string
	if json.Unmarshal(b, &text) == nil {
		v, err := parseSize(text)
		if err != nil {
			return err
		}
		*s = Size(v)
		return nil
	}
	var n float64
	if err := json.Unmarshal(b, &n); err != nil || n < 0 {
		return fmt.Errorf("not a size: %s", b)
	}
	*s = Size(n)
	return nil
}

// fileFromConfig: the settings of cfg as config.json.
func fileFromConfig(cfg Config) FileConfig {
	var f FileConfig
	f.Listen = cfg.Addr
	f.TLS = tlsFile{Cert: cfg.TLSCert, Key: cfg.TLSKey}
	f.Origins = cfg.Origins
	f.TrustProxy = cfg.TrustProxy
	f.Rooms.Max, f.Rooms.MaxMembers, f.Rooms.TTL = cfg.MaxRooms, cfg.MaxMembers, Duration(cfg.RoomTTL)
	f.Rooms.Idle, f.Rooms.ProofOfWork, f.Rooms.ProofOfWorkBusy = Duration(cfg.RoomIdle), cfg.PowBits, cfg.PowBusy
	f.Connections.Max, f.Connections.JoinTimeout = cfg.Guard.MaxConns, Duration(cfg.JoinTimeout)
	f.Connections.Queue, f.Connections.QueueTotal = Size(cfg.QueueBytes), Size(cfg.QueueTotal)
	f.Messages.MaxSize, f.Messages.PerSecond = Size(cfg.MaxMessage), cfg.MsgPerSec
	f.Traffic.PerSecond, f.Traffic.Burst = Size(cfg.BytePerSec), Size(cfg.ByteBurst)
	f.Traffic.Volume, f.Traffic.VolumeWindow = Size(cfg.Guard.VolumeBytes), Duration(cfg.Guard.VolumeWindow)
	f.Traffic.PerDay = Size(cfg.DayBytes)
	f.PerAddress.RoomsPerMinute, f.PerAddress.JoinsPerMinute = cfg.CreatePerMin, cfg.JoinPerMin
	f.PerAddress.ConnectionsPerMinute, f.PerAddress.MaxConnections = cfg.Guard.ConnPerMin, cfg.Guard.MaxConnsPerIP
	f.PerAddress.MaxRooms, f.PerAddress.MaxWaiting = cfg.MaxRoomsPerIP, cfg.MaxWaitingPerIP
	g := cfg.Guard
	f.Bans.Strikes, f.Bans.Window, f.Bans.Time = g.BanStrikes, Duration(g.BanWindow), Duration(g.BanTime)
	f.Bans.Factor, f.Bans.Max, f.Bans.Log, f.Bans.Keep = g.BanFactor, Duration(g.BanMax), g.BanLog, Duration(g.BanKeep)
	f.Bans.Always, f.Bans.Exempt, f.Bans.IPv6Wide = prefixStrings(g.Bans), prefixStrings(g.BanExempt), g.IPv6Wide
	f.Log.Rooms = cfg.LogRooms
	f.AutoOff.MaxBans, f.AutoOff.Window, f.AutoOff.StateFile = g.AutoOffBans, Duration(g.AutoOffWindow), g.StateFile
	f.AutoOff.Mode = "hard"
	if g.AutoOffSoft {
		f.AutoOff.Mode = "soft"
	}
	f.LAN = "off"
	if cfg.LAN.IsValid() {
		f.LAN = cfg.LAN.String()
	}
	return f
}

// toConfig checks the file values and turns them into the relay's settings.
func (f FileConfig) toConfig() (Config, error) {
	cfg := Config{
		Addr: f.Listen, TLSCert: f.TLS.Cert, TLSKey: f.TLS.Key, Origins: f.Origins, TrustProxy: f.TrustProxy,
		MaxRooms: f.Rooms.Max, MaxMembers: f.Rooms.MaxMembers, RoomTTL: time.Duration(f.Rooms.TTL),
		MaxMessage: int(f.Messages.MaxSize), MsgPerSec: f.Messages.PerSecond,
		BytePerSec: float64(f.Traffic.PerSecond), ByteBurst: float64(f.Traffic.Burst),
		CreatePerMin: f.PerAddress.RoomsPerMinute, JoinPerMin: f.PerAddress.JoinsPerMinute,
		MaxRoomsPerIP: f.PerAddress.MaxRooms, MaxWaitingPerIP: f.PerAddress.MaxWaiting, PowBits: f.Rooms.ProofOfWork,
		JoinTimeout: time.Duration(f.Connections.JoinTimeout), QueueBytes: int64(f.Connections.Queue),
		QueueTotal: int64(f.Connections.QueueTotal), RoomIdle: time.Duration(f.Rooms.Idle), PowBusy: f.Rooms.ProofOfWorkBusy,
		DayBytes: int64(f.Traffic.PerDay), LogRooms: f.Log.Rooms,
		Guard: GuardConfig{
			MaxConns:      f.Connections.Max,
			MaxConnsPerIP: f.PerAddress.MaxConnections, ConnPerMin: f.PerAddress.ConnectionsPerMinute,
			BanStrikes: f.Bans.Strikes, BanWindow: time.Duration(f.Bans.Window), BanTime: time.Duration(f.Bans.Time),
			BanFactor: f.Bans.Factor, BanMax: time.Duration(f.Bans.Max), BanLog: f.Bans.Log,
			VolumeBytes: int64(f.Traffic.Volume), VolumeWindow: time.Duration(f.Traffic.VolumeWindow),
			AutoOffBans: f.AutoOff.MaxBans, AutoOffWindow: time.Duration(f.AutoOff.Window), StateFile: f.AutoOff.StateFile,
			AutoOffSoft: f.AutoOff.Mode == "soft", BanKeep: time.Duration(f.Bans.Keep), IPv6Wide: f.Bans.IPv6Wide,
		},
	}
	var err error
	if cfg.Guard.Bans, err = ParsePrefixes(strings.Join(f.Bans.Always, ",")); err != nil {
		return cfg, fmt.Errorf("bans.always: %w", err)
	}
	if cfg.Guard.BanExempt, err = ParsePrefixes(strings.Join(f.Bans.Exempt, ",")); err != nil {
		return cfg, fmt.Errorf("bans.exempt: %w", err)
	}
	if cfg.LAN, err = ParseLAN(f.LAN); err != nil {
		return cfg, fmt.Errorf("lan: %w", err)
	}
	switch {
	case cfg.Addr == "":
		return cfg, fmt.Errorf("listen: an address like \":8090\" is needed")
	case len(cfg.Origins) == 0:
		return cfg, fmt.Errorf("origins: at least one entry (\"*\" for every page)")
	case cfg.MaxRooms < 1 || cfg.MaxMembers < 2 || cfg.RoomTTL <= 0:
		return cfg, fmt.Errorf("rooms: max >= 1, maxMembers >= 2 and a ttl are needed")
	case cfg.MaxMessage < 1024 || cfg.MsgPerSec <= 0 || cfg.BytePerSec <= 0:
		return cfg, fmt.Errorf("messages and traffic: maxSize >= 1KB, perSecond > 0")
	case (cfg.TLSCert == "") != (cfg.TLSKey == ""):
		return cfg, fmt.Errorf("tls: cert and key together, or neither")
	case f.AutoOff.Mode != "soft" && f.AutoOff.Mode != "hard":
		return cfg, fmt.Errorf("autoOff.mode: \"soft\" (running games go on) or \"hard\" (everything closed)")
	case cfg.PowBits < 0 || cfg.PowBits > 22:
		return cfg, fmt.Errorf("rooms.proofOfWork: 0 (off) to 22 bits; 18 takes a browser about a second, every bit doubles it")
	case cfg.PowBusy < 0:
		return cfg, fmt.Errorf("rooms.proofOfWorkBusy: new rooms per minute from which the proof of work gets harder, or 0 (never)")
	case cfg.RoomIdle != 0 && cfg.RoomIdle < time.Minute:
		return cfg, fmt.Errorf("rooms.idle: at least \"1m\" (rooms are checked once a minute), or 0 (never)")
	case cfg.QueueTotal != 0 && cfg.QueueTotal < cfg.QueueBytes:
		return cfg, fmt.Errorf("connections.queueTotal: at least connections.queue, or 0")
	case cfg.Guard.IPv6Wide < 0 || cfg.Guard.IPv6Wide == 1:
		return cfg, fmt.Errorf("bans.ipv6Wide: 2 or more banned /64 networks that ban their /48, or 0 (off)")
	case cfg.QueueBytes != 0 && cfg.QueueBytes < int64(cfg.MaxMessage):
		return cfg, fmt.Errorf("connections.queue: at least messages.maxSize, or 0")
	case cfg.JoinTimeout < 5*time.Second:
		return cfg, fmt.Errorf("connections.joinTimeout: at least \"5s\"")
	}
	return cfg, nil
}

// LoadConfig reads config.json over the defaults.
func LoadConfig(path string) (Config, error) {
	f := fileFromConfig(DefaultConfig())
	data, err := os.ReadFile(path)
	if err != nil {
		return Config{}, err
	}
	dec := json.NewDecoder(bytes.NewReader(data))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&f); err != nil {
		return Config{}, fmt.Errorf("%s: %w", path, err)
	}
	cfg, err := f.toConfig()
	if err != nil {
		return Config{}, fmt.Errorf("%s: %w", path, err)
	}
	return cfg, nil
}

func prefixStrings(list []netip.Prefix) []string {
	out := []string{}
	for _, p := range list {
		if p.Bits() == p.Addr().BitLen() {
			out = append(out, p.Addr().String())
		} else {
			out = append(out, p.String())
		}
	}
	return out
}

// parseSize reads "200MB", "512KB", "1.5GB" or plain bytes (KB, MB, GB are 1024-based).
func parseSize(s string) (int64, error) {
	t := strings.ToUpper(strings.TrimSpace(s))
	mult := 1.0
	for _, u := range []struct {
		suffix string
		mult   float64
	}{{"GB", 1 << 30}, {"MB", 1 << 20}, {"KB", 1 << 10}, {"B", 1}} {
		if strings.HasSuffix(t, u.suffix) {
			t, mult = strings.TrimSpace(strings.TrimSuffix(t, u.suffix)), u.mult
			break
		}
	}
	v, err := strconv.ParseFloat(t, 64)
	if err != nil || v < 0 {
		return 0, fmt.Errorf("not a size: %q (e.g. \"200MB\")", s)
	}
	return int64(v * mult), nil
}

func formatSize(n int64) string {
	switch {
	case n == 0:
		return "0"
	case n%(1<<30) == 0:
		return fmt.Sprintf("%dGB", n>>30)
	case n%(1<<20) == 0:
		return fmt.Sprintf("%dMB", n>>20)
	case n%(1<<10) == 0:
		return fmt.Sprintf("%dKB", n>>10)
	}
	return strconv.FormatInt(n, 10)
}

// formatDuration: "10m", "12h", "90s" instead of Go's "10m0s".
func formatDuration(d time.Duration) string {
	switch {
	case d == 0:
		return "0s"
	case d%time.Hour == 0:
		return fmt.Sprintf("%dh", d/time.Hour)
	case d%time.Minute == 0:
		return fmt.Sprintf("%dm", d/time.Minute)
	case d%time.Second == 0:
		return fmt.Sprintf("%ds", d/time.Second)
	}
	return d.String()
}

// splitList: the non-empty, trimmed parts of a comma separated list.
func splitList(s string) []string {
	var out []string
	for _, part := range strings.Split(s, ",") {
		if part = strings.TrimSpace(part); part != "" {
			out = append(out, part)
		}
	}
	return out
}
