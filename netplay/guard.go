package main

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"net/netip"
	"os"
	"strings"
	"sync"
	"time"
)

// Guard protects the relay from addresses that overdo it. Per IP address (IPv6: per /64, one
// connection of a home or phone) it limits the open connections and new connections per minute,
// and it counts strikes: rate limits hit, broken handshakes, missing proofs of work, traffic
// far over the limit. Too many strikes in a short time ban the address: all its
// connections are closed and new ones refused, for BanTime, BanFactor times as long for every
// further ban within a day, up to BanMax. An address that causes more traffic than VolumeBytes
// within VolumeWindow (bytes delivered, so a broadcast to 7 members counts 7 times) is banned at
// once. Addresses in Bans are always refused, addresses in BanExempt never limited or banned.
// IPv6: somebody with a whole /48 has 65536 networks to misbehave from, so when IPv6Wide /64
// networks of one /48 are banned at the same time, the /48 is banned (banWideLocked).
//
// Every ban is written as a JSON line to BanLog (the list of addresses that misbehaved); at the
// start the log is read again, so bans and repeat offences survive a restart. More than
// AutoOffBans bans within AutoOffWindow switch the relay off (auto-off): new connections are
// refused (HTTP 503), and without AutoOffSoft all open ones are closed too; StateFile records
// it, so it stays off after a restart until the operator deletes that file (or starts with
// -unlock). Entries older than BanKeep are removed from the log.
type Guard struct {
	cfg GuardConfig

	mu       sync.Mutex
	conns    map[string]map[*guardConn]struct{}
	total    int // open connections, see MaxConns
	strikes  map[string]*Bucket
	bans     map[string]banEntry
	offences map[string]offence // past bans, for longer bans of repeat offenders
	rate     *IPLimiter
	volume   map[string]*Bucket // traffic per address, see VolumeBytes
	banTimes []banTime          // recent bans, for auto-off
	off      *offState          // non-nil: switched off
	logFile  *os.File
	pruned   time.Time // last clean-up of the ban log
}

// offState: why and since when the relay is switched off (also the content of StateFile).
type offState struct {
	Since  time.Time `json:"since"`
	Reason string    `json:"reason"`
}

// logEntry is one line of BanLog.
type logEntry struct {
	Time    time.Time `json:"time"`
	Event   string    `json:"event"` // "ban" or "auto-off"
	Address string    `json:"address,omitempty"`
	Until   time.Time `json:"until,omitzero"`
	Ban     int       `json:"ban,omitempty"` // number of the ban of this address within a day
	Reason  string    `json:"reason"`
}

// GuardConfig: the limits, part of Config (flags in main.go).
type GuardConfig struct {
	MaxConns      int           // open WebSockets of the whole relay; 0: no limit
	MaxConnsPerIP int           // open WebSockets per address (control and Ethernet ports together)
	ConnPerMin    float64       // new WebSockets per minute per address
	BanStrikes    int           // strikes within BanWindow that lead to a ban
	BanWindow     time.Duration // strikes are forgotten at BanStrikes per BanWindow
	BanTime       time.Duration // first ban
	BanFactor     float64       // every further ban within a day this many times as long
	BanMax        time.Duration
	VolumeBytes   int64 // traffic per address within VolumeWindow before a ban, 0: no limit
	VolumeWindow  time.Duration
	Bans          []netip.Prefix // always refused
	BanExempt     []netip.Prefix // never limited or banned (e.g. a LAN party's own network)
	BanLog        string         // file: every ban as a JSON line; "": no log
	AutoOffBans   int            // more bans than this within AutoOffWindow switch the relay off; 0: never
	AutoOffWindow time.Duration
	AutoOffSoft   bool          // auto-off keeps the open connections: running games go on
	StateFile     string        // file that records auto-off; "": not kept over a restart
	BanKeep       time.Duration // ban log entries are removed after this time (running bans stay); 0: kept
	IPv6Wide      int           // this many /64 networks of one /48 banned at the same time ban the /48; 0: never
}

type guardConn struct{ cancel context.CancelFunc }

type banEntry struct {
	until  time.Time
	reason string
}

// banTime: a recent ban and the address (key) it was for.
type banTime struct {
	at  time.Time
	key string
}

type offence struct {
	count int
	last  time.Time
}

// Errors of Admit; the relay answers them with an HTTP status (or, for the control socket of
// a banned address, with an error message the page can show).
var (
	errBanned       = fmt.Errorf("banned")
	errTooManyConns = fmt.Errorf("too many connections from this address")
	errConnRate     = fmt.Errorf("too many new connections from this address")
	errOff          = fmt.Errorf("the relay has switched itself off")
	errBusy         = fmt.Errorf("the relay is full")
)

func NewGuard(cfg GuardConfig) *Guard {
	perMin := cfg.ConnPerMin
	if perMin <= 0 {
		perMin = 1e9
	}
	return &Guard{
		cfg:      cfg,
		conns:    map[string]map[*guardConn]struct{}{},
		strikes:  map[string]*Bucket{},
		bans:     map[string]banEntry{},
		offences: map[string]offence{},
		rate:     NewIPLimiter(perMin/60, perMin),
		volume:   map[string]*Bucket{},
	}
}

// ipKey: the address as the guard counts it: IPv4 as it is, IPv6 as its /64 network.
func ipKey(ip string) string {
	a, err := netip.ParseAddr(ip)
	if err != nil {
		return ip
	}
	a = a.Unmap()
	if a.Is4() {
		return a.String()
	}
	p, _ := a.Prefix(64)
	return p.String()
}

// wideKey: the /48 network a key of ipKey lies in ("2001:db8:1::/48"); "" for IPv4.
func wideKey(key string) string {
	p, err := netip.ParsePrefix(key)
	if err != nil || p.Bits() != 64 {
		return ""
	}
	w, _ := p.Addr().Prefix(48)
	return w.String()
}

// bannedLocked: the ban in force for an address (key of ipKey), its own or the one of its /48
// (g.mu held).
func (g *Guard) bannedLocked(key string, now time.Time) (banEntry, bool) {
	if b, ok := g.bans[key]; ok && now.Before(b.until) {
		return b, true
	}
	if wide := wideKey(key); wide != "" {
		if b, ok := g.bans[wide]; ok && now.Before(b.until) {
			return b, true
		}
	}
	return banEntry{}, false
}

func inAny(ip string, list []netip.Prefix) bool {
	a, err := netip.ParseAddr(ip)
	if err != nil {
		return false
	}
	a = a.Unmap()
	for _, p := range list {
		if p.Contains(a) {
			return true
		}
	}
	return false
}

func (g *Guard) exempt(ip string) bool { return inAny(ip, g.cfg.BanExempt) }

// Banned tells whether the address is refused now, and until when.
func (g *Guard) Banned(ip string) (bool, banEntry) {
	if g.exempt(ip) {
		return false, banEntry{}
	}
	if inAny(ip, g.cfg.Bans) {
		return true, banEntry{reason: "blocked by the operator"}
	}
	g.mu.Lock()
	defer g.mu.Unlock()
	b, ok := g.bannedLocked(ipKey(ip), time.Now())
	return ok, b
}

// Admit checks a new connection. On success it returns a release function for its end; cancel
// is called when the address gets banned while the connection is open. member: the connection
// belongs to somebody already in a room (an Ethernet port), let in after a soft auto-off.
func (g *Guard) Admit(ip string, cancel context.CancelFunc, member bool) (release func(), err error) {
	if g.Off() != nil && !(member && g.cfg.AutoOffSoft) {
		return nil, errOff
	}
	if banned, _ := g.Banned(ip); banned {
		return nil, errBanned
	}
	key := ipKey(ip)
	if g.exempt(ip) {
		return g.track(key, cancel), nil // never limited, but closed by a hard auto-off
	}
	g.mu.Lock()
	full := g.cfg.MaxConns > 0 && g.total >= g.cfg.MaxConns && !member
	g.mu.Unlock()
	if full {
		return nil, errBusy // nobody's fault: no strike
	}
	if !g.rate.Allow(key) {
		g.Strike(ip, "too many new connections")
		return nil, errConnRate
	}
	g.mu.Lock()
	set := g.conns[key]
	if g.cfg.MaxConnsPerIP > 0 && len(set) >= g.cfg.MaxConnsPerIP {
		g.mu.Unlock()
		g.Strike(ip, "too many connections")
		return nil, errTooManyConns
	}
	g.mu.Unlock()
	return g.track(key, cancel), nil
}

// track remembers an open connection (to close it on a ban or auto-off).
func (g *Guard) track(key string, cancel context.CancelFunc) func() {
	g.mu.Lock()
	set := g.conns[key]
	if set == nil {
		set = map[*guardConn]struct{}{}
		g.conns[key] = set
	}
	gc := &guardConn{cancel: cancel}
	set[gc] = struct{}{}
	g.total++
	g.mu.Unlock()
	return func() {
		g.mu.Lock()
		g.total--
		delete(g.conns[key], gc)
		if len(g.conns[key]) == 0 {
			delete(g.conns, key)
		}
		g.mu.Unlock()
	}
}

// Strike counts one misbehaviour of the address; too many in a short time ban it.
func (g *Guard) Strike(ip, reason string) {
	if g.cfg.BanStrikes <= 0 || g.exempt(ip) {
		return
	}
	key := ipKey(ip)
	g.mu.Lock()
	if _, banned := g.bannedLocked(key, time.Now()); banned {
		g.mu.Unlock()
		return // already banned
	}
	bucket := g.strikes[key]
	if bucket == nil {
		window := g.cfg.BanWindow
		if window <= 0 {
			window = 10 * time.Minute
		}
		bucket = NewBucket(float64(g.cfg.BanStrikes)/window.Seconds(), float64(g.cfg.BanStrikes))
		g.strikes[key] = bucket
	}
	if bucket.Take(1) {
		g.mu.Unlock()
		return
	}
	delete(g.strikes, key) // banned: the bucket is empty
	g.banLocked(key, reason)
}

// Volume counts traffic an address caused (bytes delivered); over VolumeBytes within
// VolumeWindow the address is banned at once. Called with the traffic of about a second at a
// time (Hub.account), not for every packet: it takes the lock of the whole guard.
func (g *Guard) Volume(ip string, bytes int64) {
	if g.cfg.VolumeBytes <= 0 || g.exempt(ip) {
		return
	}
	key := ipKey(ip)
	g.mu.Lock()
	b := g.volume[key]
	if b == nil {
		window := g.cfg.VolumeWindow
		if window <= 0 {
			window = time.Hour
		}
		b = NewBucket(float64(g.cfg.VolumeBytes)/window.Seconds(), float64(g.cfg.VolumeBytes))
		g.volume[key] = b
	}
	if b.Take(float64(bytes)) {
		g.mu.Unlock()
		return
	}
	if _, banned := g.bannedLocked(key, time.Now()); banned {
		g.mu.Unlock()
		return
	}
	delete(g.volume, key) // full again after the ban
	g.banLocked(key, fmt.Sprintf("more than %s of traffic in %s", formatBytes(g.cfg.VolumeBytes), formatWindow(g.cfg.VolumeWindow)))
}

// banLocked bans an address (g.mu held; released here) and closes its connections. Repeat
// offenders within a day get BanFactor times longer bans, up to BanMax.
func (g *Guard) banLocked(key, reason string) {
	off := g.offences[key]
	if time.Since(off.last) > 24*time.Hour {
		off.count = 0
	}
	off.count++
	off.last = time.Now()
	g.offences[key] = off
	d := g.cfg.BanTime
	factor := g.cfg.BanFactor
	if factor < 1 {
		factor = 2
	}
	for i := 1; i < off.count && d < g.cfg.BanMax; i++ {
		d = time.Duration(float64(d) * factor)
	}
	if g.cfg.BanMax > 0 && d > g.cfg.BanMax {
		d = g.cfg.BanMax
	}
	now := time.Now()
	g.bans[key] = banEntry{until: now.Add(d), reason: reason}
	g.writeLog(logEntry{Time: now, Event: "ban", Address: key, Until: now.Add(d), Ban: off.count, Reason: reason})
	var open []*guardConn
	for c := range g.conns[key] {
		open = append(open, c)
	}
	// Auto-off: far more bans than normal use ever causes.
	g.banTimes = append(g.banTimes, banTime{now, key})
	wide, wideOpen := g.banWideLocked(key, now)
	recent := g.banTimes[:0]
	for _, t := range g.banTimes {
		if now.Sub(t.at) <= g.autoOffWindow() {
			recent = append(recent, t)
		}
	}
	g.banTimes = recent
	switchOff := g.cfg.AutoOffBans > 0 && len(recent) > g.cfg.AutoOffBans && g.off == nil
	g.mu.Unlock()
	log.Printf("guard: %s banned for %v (%s, ban %d today), %d connection(s) closed", key, d, reason, off.count, len(open))
	for _, c := range open {
		c.cancel()
	}
	if wide != nil {
		log.Printf("guard: %s banned until %s (%s), %d more connection(s) closed", wide.Address,
			wide.Until.UTC().Format(time.RFC3339), wide.Reason, len(wideOpen))
		for _, c := range wideOpen {
			c.cancel()
		}
	}
	if switchOff {
		g.SwitchOff(fmt.Sprintf("%d bans within %s", len(recent), formatWindow(g.autoOffWindow())))
	}
}

// banWideLocked: key (a /64 network) was just banned. When IPv6Wide networks of its /48 are
// banned now, the whole /48 is banned until the last of these bans ends: whoever has a /48 could
// go on from 65536 networks otherwise, a new one after every ban. For auto-off the bans of
// the networks and the one of the /48 then count as a single ban: it is one offender, and one
// offender must not be able to switch the relay off. Returns the log entry of the new ban and
// the connections to close, or nil (g.mu held).
func (g *Guard) banWideLocked(key string, now time.Time) (*logEntry, []*guardConn) {
	wide := wideKey(key)
	if g.cfg.IPv6Wide <= 0 || wide == "" {
		return nil, nil
	}
	if b, ok := g.bans[wide]; ok && now.Before(b.until) {
		return nil, nil
	}
	n := 0
	var until time.Time
	for k, b := range g.bans {
		if now.Before(b.until) && wideKey(k) == wide {
			n++
			if b.until.After(until) {
				until = b.until
			}
		}
	}
	if n < g.cfg.IPv6Wide {
		return nil, nil
	}
	e := logEntry{Time: now, Event: "ban", Address: wide, Until: until, Reason: fmt.Sprintf("%d networks of this /48 banned", n)}
	g.bans[wide] = banEntry{until: until, reason: e.Reason}
	g.writeLog(e)
	var open []*guardConn
	for k, set := range g.conns {
		if k != key && wideKey(k) == wide { // those of key are closed by the caller
			for c := range set {
				open = append(open, c)
			}
		}
	}
	one := g.banTimes[:0]
	for _, t := range g.banTimes {
		if wideKey(t.key) != wide {
			one = append(one, t)
		}
	}
	g.banTimes = append(one, banTime{now, wide})
	return &e, open
}

func (g *Guard) autoOffWindow() time.Duration {
	if g.cfg.AutoOffWindow > 0 {
		return g.cfg.AutoOffWindow
	}
	return time.Hour
}

// Off returns why the relay is switched off, or nil.
func (g *Guard) Off() *offState {
	g.mu.Lock()
	defer g.mu.Unlock()
	return g.off
}

// SwitchOff refuses all new connections until the operator switches the relay on again, and
// closes the open ones unless AutoOffSoft; it is logged and written to StateFile.
func (g *Guard) SwitchOff(reason string) {
	g.mu.Lock()
	if g.off != nil {
		g.mu.Unlock()
		return
	}
	g.off = &offState{Since: time.Now(), Reason: reason}
	var open []*guardConn
	if !g.cfg.AutoOffSoft {
		for _, set := range g.conns {
			for c := range set {
				open = append(open, c)
			}
		}
	}
	g.writeLog(logEntry{Time: g.off.Since, Event: "auto-off", Reason: reason})
	state := *g.off
	running := g.total
	g.mu.Unlock()
	if g.cfg.StateFile != "" {
		data, _ := json.MarshalIndent(state, "", "  ")
		if err := os.WriteFile(g.cfg.StateFile, append(data, '\n'), 0o644); err != nil {
			log.Printf("guard: cannot write %s: %v", g.cfg.StateFile, err)
		}
	}
	what := fmt.Sprintf("All %d connection(s) closed, new ones refused", len(open))
	if g.cfg.AutoOffSoft {
		what = fmt.Sprintf("New connections refused, the %d open one(s) go on", running)
	}
	log.Printf("guard: AUTO-OFF: %s. %s. Switch on again: delete %q and restart (or start with -unlock).",
		reason, what, g.cfg.StateFile)
	for _, c := range open {
		c.cancel()
	}
}

// writeLog appends one line to BanLog (g.mu held).
func (g *Guard) writeLog(e logEntry) {
	if g.logFile == nil {
		return
	}
	line, _ := json.Marshal(e)
	if _, err := g.logFile.Write(append(line, '\n')); err != nil {
		log.Printf("guard: cannot write the ban log: %v", err)
	}
}

// Open reads StateFile (switched off?) and BanLog (bans still running, repeat offences of the
// last day), then opens BanLog for new entries.
func (g *Guard) Open() error {
	if g.cfg.StateFile != "" {
		if data, err := os.ReadFile(g.cfg.StateFile); err == nil {
			var st offState
			if json.Unmarshal(data, &st) == nil {
				g.off = &st
				log.Printf("guard: the relay is switched off since %s (%s): delete %q and restart, or start with -unlock",
					st.Since.Format(time.RFC3339), st.Reason, g.cfg.StateFile)
			}
		}
	}
	if g.cfg.BanLog == "" {
		return nil
	}
	if data, err := os.ReadFile(g.cfg.BanLog); err == nil {
		now := time.Now()
		restored := 0
		for _, line := range strings.Split(string(data), "\n") {
			var e logEntry
			if json.Unmarshal([]byte(line), &e) != nil || e.Event != "ban" || e.Address == "" {
				continue
			}
			if now.Sub(e.Time) <= 24*time.Hour {
				if o := g.offences[e.Address]; e.Ban >= o.count {
					g.offences[e.Address] = offence{count: e.Ban, last: e.Time}
				}
			}
			if e.Until.After(now) {
				g.bans[e.Address] = banEntry{until: e.Until, reason: e.Reason}
				restored++
			}
		}
		if restored > 0 {
			log.Printf("guard: %d ban(s) from %s still running", restored, g.cfg.BanLog)
		}
	}
	g.pruneLog(time.Now()) // after reading: repeat offences of the last day count in any case
	return g.openLog()
}

func (g *Guard) openLog() error {
	f, err := os.OpenFile(g.cfg.BanLog, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o644)
	if err != nil {
		return fmt.Errorf("ban log: %w", err)
	}
	g.logFile = f
	return nil
}

// pruneLog removes entries older than BanKeep from the ban log, except bans that still run
// (g.mu held, or before the relay starts). Addresses are personal data: they are kept no longer
// than needed.
func (g *Guard) pruneLog(now time.Time) {
	g.pruned = now
	if g.cfg.BanLog == "" || g.cfg.BanKeep <= 0 {
		return
	}
	data, err := os.ReadFile(g.cfg.BanLog)
	if err != nil || len(strings.TrimSpace(string(data))) == 0 {
		return
	}
	var kept []string
	lines := strings.Split(strings.TrimRight(string(data), "\n"), "\n")
	for _, line := range lines {
		var e logEntry
		if json.Unmarshal([]byte(line), &e) != nil {
			continue
		}
		if now.Sub(e.Time) <= g.cfg.BanKeep || e.Until.After(now) {
			kept = append(kept, line)
		}
	}
	if len(kept) == len(lines) {
		return
	}
	out := strings.Join(kept, "\n")
	if out != "" {
		out += "\n"
	}
	reopen := g.logFile != nil
	if reopen {
		g.logFile.Close()
		g.logFile = nil
	}
	tmp := g.cfg.BanLog + ".tmp"
	if err := os.WriteFile(tmp, []byte(out), 0o644); err == nil {
		err = os.Rename(tmp, g.cfg.BanLog)
		if err != nil {
			log.Printf("guard: cannot clean up the ban log: %v", err)
		} else {
			log.Printf("guard: ban log: %d entr(ies) older than %s removed", len(lines)-len(kept), formatWindow(g.cfg.BanKeep))
		}
	}
	if reopen {
		if err := g.openLog(); err != nil {
			log.Print("guard: ", err)
		}
	}
}

// Forget drops strikes that have run out, ended bans and offences older than a day.
func (g *Guard) Forget() {
	g.rate.Forget(10 * time.Minute)
	g.mu.Lock()
	defer g.mu.Unlock()
	now := time.Now()
	for key, b := range g.bans {
		if now.After(b.until) {
			delete(g.bans, key)
		}
	}
	for key, b := range g.strikes {
		b.mu.Lock()
		idle := now.Sub(b.last) > g.cfg.BanWindow
		b.mu.Unlock()
		if idle {
			delete(g.strikes, key)
		}
	}
	for key, b := range g.volume {
		b.mu.Lock()
		full := now.Sub(b.last) > g.cfg.VolumeWindow
		b.mu.Unlock()
		if full {
			delete(g.volume, key)
		}
	}
	for key, o := range g.offences {
		if now.Sub(o.last) > 24*time.Hour {
			delete(g.offences, key)
		}
	}
	if now.Sub(g.pruned) >= time.Hour {
		g.pruneLog(now)
	}
}

// Stats for /healthz: addresses banned now, open connections.
func (g *Guard) Stats() (banned, conns int) {
	g.mu.Lock()
	defer g.mu.Unlock()
	conns = g.total
	now := time.Now()
	for _, b := range g.bans {
		if now.Before(b.until) {
			banned++
		}
	}
	return banned, conns
}

// ParsePrefixes reads "1.2.3.4, 10.0.0.0/8, 2001:db8::/32" (single addresses become /32 or /128).
func ParsePrefixes(s string) ([]netip.Prefix, error) {
	var out []netip.Prefix
	for _, part := range splitList(s) {
		if !strings.Contains(part, "/") {
			a, err := netip.ParseAddr(part)
			if err != nil {
				return nil, fmt.Errorf("not an IP address or network: %q", part)
			}
			a = a.Unmap()
			out = append(out, netip.PrefixFrom(a, a.BitLen()))
			continue
		}
		p, err := netip.ParsePrefix(part)
		if err != nil {
			return nil, fmt.Errorf("not an IP address or network: %q", part)
		}
		out = append(out, p.Masked())
	}
	return out, nil
}

// formatWindow: "1 hour", "30 minutes", "2 hours".
func formatWindow(d time.Duration) string {
	switch {
	case d == time.Hour:
		return "1 hour"
	case d%time.Hour == 0:
		return fmt.Sprintf("%d hours", d/time.Hour)
	case d%time.Minute == 0:
		return fmt.Sprintf("%d minutes", d/time.Minute)
	}
	return d.String()
}
