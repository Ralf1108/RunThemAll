// BlindSwitch: rooms for browsers, packets, JSON messages and a virtual Ethernet switch (made for RunThemAll).
//
// Browsers cannot open raw TCP/UDP sockets, so every emulator sends its network packets
// to this relay over a WebSocket and the relay passes them on to the other members of the
// same room. It is a pure relay: no game logic and no gateway to the internet.
//
// All settings are in config.json (config.go); without it the defaults apply:
//
//	blindswitch                                # config.json in the working directory, if there is one
//	blindswitch -config /etc/blindswitch.json
//	blindswitch -print-config > config.json    # all settings with their defaults
package main

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"
)

// Version is set at build time (-ldflags "-X main.Version=...").
var Version = "dev"

func main() {
	configPath := flag.String("config", os.Getenv("BLINDSWITCH_CONFIG"), "settings file (default: config.json in the working directory, if there is one)")
	printConfig := flag.Bool("print-config", false, "print the settings in effect (or the defaults) as config.json and exit")
	unlock := flag.Bool("unlock", false, "switch the relay on again after an auto-off (deletes the state file)")
	showVersion := flag.Bool("version", false, "print the version and exit")
	flag.Parse()
	if *showVersion {
		fmt.Println(Version)
		return
	}

	cfg := DefaultConfig()
	path := *configPath
	if path == "" {
		if _, err := os.Stat("config.json"); err == nil {
			path = "config.json"
		}
	}
	if path != "" {
		var err error
		if cfg, err = LoadConfig(path); err != nil {
			log.Fatal(err)
		}
	}
	if *printConfig {
		data, _ := json.MarshalIndent(fileFromConfig(cfg), "", "  ")
		fmt.Println(string(data))
		return
	}
	if *unlock && cfg.Guard.StateFile != "" {
		if err := os.Remove(cfg.Guard.StateFile); err == nil {
			log.Printf("auto-off lifted: %s deleted", cfg.Guard.StateFile)
		}
	}

	hub := NewHub(cfg)
	if err := hub.guard.Open(); err != nil {
		log.Fatal(err)
	}
	srv := &http.Server{
		Addr:              cfg.Addr,
		Handler:           hub.Routes(),
		ReadHeaderTimeout: 10 * time.Second,
		IdleTimeout:       60 * time.Second, // connections that are no WebSocket and ask nothing more
		MaxHeaderBytes:    8 << 10,          // the default is 1 MB per connection
	}
	ln, err := net.Listen("tcp", cfg.Addr)
	if err != nil {
		log.Fatal(err)
	}
	if cfg.Guard.MaxConns > 0 {
		// The guard counts WebSockets only. This stops connections that never get that far (and
		// hold memory and a file descriptor each); the 256 on top are for those the guard still
		// has to answer (HTTP 503 when full, /healthz).
		ln = newLimitListener(ln, cfg.Guard.MaxConns+256)
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	go hub.Janitor(ctx)

	stopped := make(chan struct{})
	go func() {
		defer close(stopped)
		<-ctx.Done()
		hub.Shutdown(time.Second) // every client is told why its connection ends ("bye")
		shutdown, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = srv.Shutdown(shutdown)
	}()

	settings := "defaults"
	if path != "" {
		settings = path
	}
	log.Printf("blindswitch %s listening on %s (settings: %s, origins: %s)", Version, cfg.Addr, settings, strings.Join(cfg.Origins, ","))
	if cfg.TLSCert != "" {
		err = srv.ServeTLS(ln, cfg.TLSCert, cfg.TLSKey)
	} else {
		err = srv.Serve(ln)
	}
	if err != nil && !errors.Is(err, http.ErrServerClosed) {
		log.Fatal(err)
	}
	<-stopped // Serve returns as soon as the shutdown begins: let it finish
}
