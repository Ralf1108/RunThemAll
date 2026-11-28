// Netplay relay: rooms for browsers, packets, JSON messages and a virtual Ethernet switch (made for RunThemAll).
//
// Browsers cannot open raw TCP/UDP sockets, so every emulator sends its network packets
// to this relay over a WebSocket and the relay passes them on to the other members of the
// same room. It is a pure relay: no game logic and no gateway to the internet.
//
// All settings are in config.json (config.go); without it the defaults apply:
//
//	netplay                          # config.json in the working directory, if there is one
//	netplay -config /etc/netplay.json
//	netplay -print-config > config.json   # all settings with their defaults
package main

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"log"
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
	configPath := flag.String("config", os.Getenv("NETPLAY_CONFIG"), "settings file (default: config.json in the working directory, if there is one)")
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
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	go hub.Janitor(ctx)

	go func() {
		<-ctx.Done()
		shutdown, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = srv.Shutdown(shutdown)
	}()

	settings := "defaults"
	if path != "" {
		settings = path
	}
	log.Printf("netplay %s listening on %s (settings: %s, origins: %s)", Version, cfg.Addr, settings, strings.Join(cfg.Origins, ","))
	var err error
	if cfg.TLSCert != "" {
		err = srv.ListenAndServeTLS(cfg.TLSCert, cfg.TLSKey)
	} else {
		err = srv.ListenAndServe()
	}
	if err != nil && !errors.Is(err, http.ErrServerClosed) {
		log.Fatal(err)
	}
}
