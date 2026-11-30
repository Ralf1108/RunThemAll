package main

import (
	"context"
	"net/http"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/coder/websocket"
)

// Ethernet ports for PC emulators with a network card (v86). v86 connects to a relay URL by
// itself and sends every Ethernet frame as one binary WebSocket message, so the port is its
// own WebSocket: /v1/eth. The token from the "joined" message of the control socket says whose
// port it is; it travels as WebSocket subprotocol "blindswitch.<token>" (ethToken). The room works
// as a switch: it learns which MAC address is behind which port.

// EthPort is one network card in the room.
type EthPort struct {
	hub    *Hub
	out    chan []byte
	done   chan struct{}
	once   sync.Once
	queued atomic.Int64 // bytes waiting in out, see Config.QueueBytes
}

func (p *EthPort) close() { p.once.Do(func() { close(p.done) }) }

func (p *EthPort) push(frame []byte) {
	n := int64(len(frame))
	if limit := p.hub.cfg.QueueBytes; limit > 0 && p.queued.Load()+n > limit {
		return // a slow port loses frames, like a real network under load
	}
	if !p.hub.reserve(n) {
		return // too much waits on the whole relay (Config.QueueTotal)
	}
	p.queued.Add(n)
	select {
	case p.out <- frame:
	default:
		p.unqueue(n)
	}
}

// unqueue: n bytes no longer wait in out.
func (p *EthPort) unqueue(n int64) {
	p.queued.Add(-n)
	p.hub.queued.Add(-n)
}

// drain empties the queue of a port that is gone (see Client.drain).
func (p *EthPort) drain() {
	for {
		select {
		case frame := <-p.out:
			p.unqueue(int64(len(frame)))
		default:
			return
		}
	}
}

// Switch forwards frames between the ports of a room.
type Switch struct {
	mu    sync.Mutex
	ports map[*EthPort]struct{}
	macs  map[[6]byte]*EthPort
	lan   *LAN // DHCP server of the room, nil when switched off
}

const maxMacs = 256

func NewSwitch(lan *LAN) *Switch {
	return &Switch{ports: map[*EthPort]struct{}{}, macs: map[[6]byte]*EthPort{}, lan: lan}
}

func (s *Switch) add(p *EthPort) {
	s.mu.Lock()
	s.ports[p] = struct{}{}
	s.mu.Unlock()
}

func (s *Switch) remove(p *EthPort) {
	s.mu.Lock()
	delete(s.ports, p)
	for mac, q := range s.macs {
		if q == p {
			delete(s.macs, mac)
		}
	}
	s.mu.Unlock()
}

// Recipients: how many ports a frame from `from` goes to (for the traffic limits).
func (s *Switch) Recipients(from *EthPort, frame []byte) int {
	if len(frame) < 14 {
		return 0
	}
	var dst [6]byte
	copy(dst[:], frame[0:6])
	if s.lan != nil && dst == serverMAC {
		return 1 // the virtual DHCP server answers
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if dst[0]&1 == 0 {
		if to, ok := s.macs[dst]; ok {
			if to == from {
				return 0
			}
			return 1
		}
	}
	return len(s.ports) - 1
}

// Forward sends a frame to the port of its destination MAC address, or to all other ports
// for broadcast, multicast and not yet known addresses.
func (s *Switch) Forward(from *EthPort, frame []byte) {
	if len(frame) < 14 {
		return
	}
	var dst, src [6]byte
	copy(dst[:], frame[0:6])
	copy(src[:], frame[6:12])
	if s.lan != nil && (dst[0]&1 == 1 || dst == serverMAC) {
		reply, consumed := s.lan.Handle(frame)
		if reply != nil {
			from.push(reply)
		}
		if consumed || dst == serverMAC {
			return
		}
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if src[0]&1 == 0 { // unicast source: learn it
		if _, known := s.macs[src]; known || len(s.macs) < maxMacs {
			s.macs[src] = from
		}
	}
	if dst[0]&1 == 0 {
		if to, ok := s.macs[dst]; ok {
			if to != from {
				to.push(frame)
			}
			return
		}
	}
	for p := range s.ports {
		if p != from {
			p.push(frame)
		}
	}
}

// ethToken reads the member's token from the subprotocols the client offers
// (Sec-WebSocket-Protocol: blindswitch.<token>). Not from the URL: URLs end up in the logs of
// proxies and in browser histories, and the token is a secret. proto is the offered
// subprotocol as it is: the relay has to select exactly that one, or the browser gives up.
func ethToken(r *http.Request) (token, proto string) {
	for _, line := range r.Header.Values("Sec-WebSocket-Protocol") {
		for _, p := range strings.Split(line, ",") {
			p = strings.TrimSpace(p)
			if t, ok := strings.CutPrefix(p, ethProtocol); ok {
				return t, p
			}
		}
	}
	return "", ""
}

const ethProtocol = "blindswitch."

func (h *Hub) serveEthernet(w http.ResponseWriter, r *http.Request) {
	ip := h.clientIP(r)
	ctx, cancel := context.WithCancel(r.Context())
	defer cancel()
	token, proto := ethToken(r)
	h.mu.Lock()
	owner := h.tokens[token]
	h.mu.Unlock()
	// A member's own port is let in after a soft auto-off too, and when the traffic of the day
	// is used up: its game goes on.
	release, err := h.guard.Admit(ip, cancel, owner != nil)
	if err != nil {
		h.refuse(w, r, ip, err, false)
		return
	}
	defer release()
	if owner == nil {
		h.guard.Strike(ip, "unknown Ethernet token")
		http.Error(w, "unknown token: enter a room first", http.StatusForbidden)
		return
	}
	conn, err := h.accept(w, r, proto)
	if err != nil {
		return
	}
	defer conn.CloseNow() // also when the guard ended the connection from inside the read loop
	room := owner.room
	port := &EthPort{hub: h, out: make(chan []byte, 256), done: make(chan struct{})}

	room.mu.Lock()
	if room.members[owner.peer] != owner {
		room.mu.Unlock()
		conn.Close(websocket.StatusPolicyViolation, "left the room")
		return
	}
	owner.ports = append(owner.ports, port)
	room.mu.Unlock()
	room.sw.add(port)
	defer func() {
		room.sw.remove(port)
		port.drain() // removed from the switch: nothing is pushed any more
		owner.hub.account(owner.ip, owner.traffic.take())
	}()
	h.logRoom("room %s: peer %d opened an Ethernet port", room.code, owner.peer)

	go func() {
		for {
			select {
			case <-ctx.Done():
				return
			case <-port.done:
				conn.Close(websocket.StatusGoingAway, "left the room")
				return
			case frame := <-port.out:
				port.unqueue(int64(len(frame)))
				wctx, wcancel := context.WithTimeout(ctx, 10*time.Second)
				err := conn.Write(wctx, websocket.MessageBinary, frame)
				wcancel()
				if err != nil {
					return
				}
			}
		}
	}()
	go keepAlive(ctx, conn)

	for {
		typ, data, err := conn.Read(ctx)
		if err != nil {
			return
		}
		if typ != websocket.MessageBinary {
			continue
		}
		if owner.admit(len(data), room.sw.Recipients(port, data)) {
			room.sw.Forward(port, data)
		}
	}
}
