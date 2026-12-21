// Command jumpband serves the Jump app (app/, plain JavaScript, embedded as is), optional Google
// sign-in through CraftIt, and the cloud backup API for signed-in people's sessions.
package main

import (
	"context"
	"embed"
	"errors"
	"log"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"strings"
	"syscall"
	"time"
)

// Only the files the app serves: not app/assets/raw (local-only) or anything else in app/.
//
//go:embed app/index.html app/manifest.webmanifest app/sw.js app/css app/js
//go:embed app/assets/badges app/assets/coach app/assets/fonts app/assets/icons app/assets/moves app/assets/site app/assets/skills
//go:embed app/docs app/whw
var appFiles embed.FS

func main() {
	// CraftIt sets these. The fallbacks are for running locally.
	port := env("PORT", "3000")
	dataDir := env("DATA_DIR", "data")
	dbPath := env("DATABASE_PATH", filepath.Join(dataDir, "app.db"))

	if err := os.MkdirAll(filepath.Dir(dbPath), 0o755); err != nil {
		log.Fatal(err)
	}
	db, err := openDB(dbPath)
	if err != nil {
		log.Fatal(err)
	}
	defer db.Close()

	a := &api{db: db, owners: map[string]bool{}}
	for _, e := range strings.Split(os.Getenv("OWNER_EMAILS"), ",") {
		if e = strings.ToLower(strings.TrimSpace(e)); e != "" {
			a.owners[e] = true
		}
	}
	// Local development only: sign in as a made-up person without Google (CraftIt's sign-in needs
	// CRAFTIT_API_URL, which only exists on CraftIt).
	if v := os.Getenv("DEV_FAKE_USER"); v != "" && os.Getenv("CRAFTIT_API_URL") == "" {
		a.devEmail = v
		log.Printf("DEV_FAKE_USER: /auth/google signs in %s without Google", v)
	}

	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) {
		if err := db.PingContext(r.Context()); err != nil {
			http.Error(w, "database unavailable", http.StatusServiceUnavailable)
			return
		}
		w.Write([]byte("ok"))
	})
	a.routes(mux)
	mux.HandleFunc("POST /_jobs/{name}", jobHandler(db))
	mux.Handle("/", frontend(appFiles))

	// 127.0.0.1 only: CraftIt's proxy is the public entry point.
	srv := &http.Server{Addr: "127.0.0.1:" + port, Handler: mux, ReadHeaderTimeout: 10 * time.Second}
	go func() {
		log.Printf("listening on http://%s", srv.Addr)
		if err := srv.ListenAndServe(); !errors.Is(err, http.ErrServerClosed) {
			log.Fatal(err)
		}
	}()

	// CraftIt sends SIGTERM when a new release takes over. Finish in-flight
	// requests, then exit.
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	<-ctx.Done()
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	defer cancel()
	srv.Shutdown(shutdownCtx)
}

func env(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}
