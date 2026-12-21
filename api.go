package main

import (
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"
)

// The backup API. Everything under /api needs a signed-in cookie except GET /api/me, and every
// query is scoped to the signed-in person. State-changing requests must carry "X-Jump: 1": a page
// on another site can't add that header without a CORS preflight this server never approves.

const (
	cookieName   = "jb_session"
	sessionLife  = 365 * 24 * time.Hour // stay signed in at the gym
	chunkSamples = 2000                 // the app's chunk: 10 s at 200 Hz
	sampleBytes  = 13                   // 6 × int16 raw + 1 status byte
	maxSamples   = 200 * 60 * 60 * 6    // 6 hours: far longer than the band's ~55 min memory
	maxMetaBytes = 1 << 20
)

var clientIDRe = regexp.MustCompile(`^[A-Za-z0-9_-]{1,64}$`)

type api struct {
	db       *sql.DB
	owners   map[string]bool // OWNER_EMAILS, lower case: may download shared recordings
	devEmail string          // DEV_FAKE_USER, local development only
}

type user struct {
	ID            int64
	Email         string
	EmailVerified bool
	Name          string
	Avatar        string
	Share         bool
	AnonID        string
}

func (a *api) routes(mux *http.ServeMux) {
	mux.HandleFunc("GET /auth/{provider}", a.signIn)
	mux.HandleFunc("GET /auth/callback", a.callback)
	mux.HandleFunc("POST /auth/signout", a.signOut)

	mux.HandleFunc("GET /api/me", a.getMe)
	mux.HandleFunc("PUT /api/me", a.auth(a.putMe))
	mux.HandleFunc("DELETE /api/me", a.auth(a.deleteMe))
	mux.HandleFunc("GET /api/sessions", a.auth(a.listSessions))
	mux.HandleFunc("PUT /api/sessions/{id}", a.auth(a.putSession))
	mux.HandleFunc("DELETE /api/sessions/{id}", a.auth(a.deleteSession))
	mux.HandleFunc("PUT /api/sessions/{id}/chunks/{c}", a.auth(a.putChunk))
	mux.HandleFunc("GET /api/sessions/{id}/chunks/{c}", a.auth(a.getChunk))
	mux.HandleFunc("GET /api/profile", a.auth(a.getProfile))
	mux.HandleFunc("PUT /api/profile", a.auth(a.putProfile))
	mux.HandleFunc("GET /api/research/export", a.auth(a.export))
	mux.HandleFunc("/api/", func(w http.ResponseWriter, r *http.Request) { jsonError(w, http.StatusNotFound, "not found") })
}

// ---------- sign-in ----------

func (a *api) signIn(w http.ResponseWriter, r *http.Request) {
	if r.PathValue("provider") != "google" {
		http.NotFound(w, r)
		return
	}
	if a.devEmail != "" {
		uid, err := a.upsertUser(r, signedInUser{Provider: "dev", ID: a.devEmail, Email: a.devEmail, EmailVerified: true, Name: "Dev Jumper"})
		if err == nil {
			err = a.startSession(w, r, uid)
		}
		if err != nil {
			log.Printf("dev sign-in: %v", err)
			http.Redirect(w, r, "/?signin=failed", http.StatusFound)
			return
		}
		http.Redirect(w, r, "/?signin=ok", http.StatusFound)
		return
	}
	startSignIn(w, r)
}

func (a *api) callback(w http.ResponseWriter, r *http.Request) {
	su, err := finishSignIn(w, r)
	if err != nil {
		log.Printf("sign-in: %v", err)
		http.Redirect(w, r, "/?signin=failed", http.StatusFound)
		return
	}
	uid, err := a.upsertUser(r, su)
	if err == nil {
		err = a.startSession(w, r, uid)
	}
	if err != nil {
		log.Printf("sign-in: %v", err)
		http.Redirect(w, r, "/?signin=failed", http.StatusFound)
		return
	}
	http.Redirect(w, r, "/?signin=ok", http.StatusFound)
}

func (a *api) upsertUser(r *http.Request, su signedInUser) (int64, error) {
	if su.Provider == "" || su.ID == "" {
		return 0, errors.New("sign-in returned no user id")
	}
	var id int64
	err := a.db.QueryRowContext(r.Context(), `
		INSERT INTO users (provider, provider_id, email, email_verified, name, avatar_url, anon_id)
		VALUES (?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT (provider, provider_id) DO UPDATE SET
			email = excluded.email, email_verified = excluded.email_verified, name = excluded.name,
			avatar_url = excluded.avatar_url, updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
		RETURNING id`,
		su.Provider, su.ID, su.Email, boolInt(su.EmailVerified), su.Name, su.AvatarURL, "u"+randomHex(6),
	).Scan(&id)
	return id, err
}

func (a *api) startSession(w http.ResponseWriter, r *http.Request, uid int64) error {
	token := randomHex(32)
	exp := time.Now().Add(sessionLife)
	if _, err := a.db.ExecContext(r.Context(), `INSERT INTO auth_sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)`,
		hashToken(token), uid, exp.UTC().Format(time.RFC3339)); err != nil {
		return err
	}
	http.SetCookie(w, &http.Cookie{Name: cookieName, Value: token, Path: "/", Expires: exp,
		HttpOnly: true, Secure: secureRequest(r), SameSite: http.SameSiteLaxMode})
	return nil
}

func (a *api) signOut(w http.ResponseWriter, r *http.Request) {
	if !fromApp(r) {
		jsonError(w, http.StatusForbidden, "missing X-Jump header")
		return
	}
	if c, err := r.Cookie(cookieName); err == nil {
		a.db.ExecContext(r.Context(), `DELETE FROM auth_sessions WHERE token_hash = ?`, hashToken(c.Value))
	}
	clearCookie(w, r)
	w.WriteHeader(http.StatusNoContent)
}

// currentUser is the signed-in person, or nil.
func (a *api) currentUser(r *http.Request) (*user, error) {
	c, err := r.Cookie(cookieName)
	if err != nil || c.Value == "" {
		return nil, nil
	}
	u := &user{}
	var verified, share int
	err = a.db.QueryRowContext(r.Context(), `
		SELECT u.id, u.email, u.email_verified, u.name, u.avatar_url, u.share, u.anon_id
		FROM auth_sessions s JOIN users u ON u.id = s.user_id
		WHERE s.token_hash = ? AND s.expires_at > ?`,
		hashToken(c.Value), time.Now().UTC().Format(time.RFC3339),
	).Scan(&u.ID, &u.Email, &verified, &u.Name, &u.Avatar, &share, &u.AnonID)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	u.EmailVerified, u.Share = verified == 1, share == 1
	return u, nil
}

// auth wraps a handler that needs a signed-in person (and, for changes, the X-Jump header).
func (a *api) auth(h func(http.ResponseWriter, *http.Request, *user)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet && r.Method != http.MethodHead && !fromApp(r) {
			jsonError(w, http.StatusForbidden, "missing X-Jump header")
			return
		}
		u, err := a.currentUser(r)
		if err != nil {
			serverError(w, err)
			return
		}
		if u == nil {
			jsonError(w, http.StatusUnauthorized, "not signed in")
			return
		}
		h(w, r, u)
	}
}

func (a *api) isOwner(u *user) bool {
	return u.EmailVerified && a.owners[strings.ToLower(u.Email)]
}

// ---------- account ----------

func (a *api) getMe(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	u, err := a.currentUser(r)
	if err != nil {
		serverError(w, err)
		return
	}
	if u == nil {
		writeJSON(w, map[string]any{"signedIn": false})
		return
	}
	var n int
	a.db.QueryRowContext(r.Context(), `SELECT count(*) FROM jump_sessions WHERE user_id = ?`, u.ID).Scan(&n)
	writeJSON(w, map[string]any{
		"signedIn": true, "key": u.AnonID, "email": u.Email, "name": u.Name, "avatar": u.Avatar,
		"share": u.Share, "owner": a.isOwner(u), "sessions": n,
	})
}

func (a *api) putMe(w http.ResponseWriter, r *http.Request, u *user) {
	var in struct {
		Share *bool `json:"share"`
	}
	if !readJSON(w, r, &in, 4096) {
		return
	}
	if in.Share != nil {
		if _, err := a.db.ExecContext(r.Context(), `UPDATE users SET share = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = ?`, boolInt(*in.Share), u.ID); err != nil {
			serverError(w, err)
			return
		}
		u.Share = *in.Share
	}
	writeJSON(w, map[string]any{"share": u.Share})
}

// deleteMe removes the person and everything saved for them (sessions, chunks, profile, sign-ins).
func (a *api) deleteMe(w http.ResponseWriter, r *http.Request, u *user) {
	if _, err := a.db.ExecContext(r.Context(), `DELETE FROM users WHERE id = ?`, u.ID); err != nil {
		serverError(w, err)
		return
	}
	clearCookie(w, r)
	w.WriteHeader(http.StatusNoContent)
}

// ---------- sessions ----------

func (a *api) listSessions(w http.ResponseWriter, r *http.Request, u *user) {
	rows, err := a.db.QueryContext(r.Context(), `
		SELECT s.client_id, s.meta, (SELECT count(*) FROM chunks c WHERE c.session_id = s.id)
		FROM jump_sessions s WHERE s.user_id = ? ORDER BY s.started_at DESC`, u.ID)
	if err != nil {
		serverError(w, err)
		return
	}
	defer rows.Close()
	type item struct {
		ID     string          `json:"id"`
		Meta   json.RawMessage `json:"meta"`
		Chunks int             `json:"chunks"`
	}
	out := []item{}
	for rows.Next() {
		var it item
		var meta string
		if err := rows.Scan(&it.ID, &meta, &it.Chunks); err != nil {
			serverError(w, err)
			return
		}
		it.Meta = json.RawMessage(meta)
		out = append(out, it)
	}
	if err := rows.Err(); err != nil {
		serverError(w, err)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, map[string]any{"sessions": out})
}

// putSession saves a finished session's meta and answers which chunks the server already has, so
// an interrupted upload carries on where it stopped.
func (a *api) putSession(w http.ResponseWriter, r *http.Request, u *user) {
	id := r.PathValue("id")
	if !clientIDRe.MatchString(id) {
		jsonError(w, http.StatusBadRequest, "bad session id")
		return
	}
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxMetaBytes))
	if err != nil {
		jsonError(w, http.StatusRequestEntityTooLarge, "session info too large")
		return
	}
	var m struct {
		ID        string `json:"id"`
		N         int64  `json:"n"`
		StartedAt int64  `json:"startedAt"`
		Status    string `json:"status"`
	}
	if err := json.Unmarshal(body, &m); err != nil {
		jsonError(w, http.StatusBadRequest, "session info is not JSON")
		return
	}
	switch {
	case m.ID != id:
		jsonError(w, http.StatusBadRequest, "session id doesn't match")
		return
	case m.Status != "done":
		jsonError(w, http.StatusBadRequest, "only finished sessions are saved")
		return
	case m.N < 0 || m.N > maxSamples:
		jsonError(w, http.StatusBadRequest, "bad sample count")
		return
	}
	tx, err := a.db.BeginTx(r.Context(), nil)
	if err != nil {
		serverError(w, err)
		return
	}
	defer tx.Rollback()
	var sid int64
	err = tx.QueryRowContext(r.Context(), `
		INSERT INTO jump_sessions (user_id, client_id, meta, n, started_at) VALUES (?, ?, ?, ?, ?)
		ON CONFLICT (user_id, client_id) DO UPDATE SET meta = excluded.meta, n = excluded.n,
			started_at = excluded.started_at, updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
		RETURNING id`, u.ID, id, string(body), m.N, m.StartedAt).Scan(&sid)
	if err != nil {
		serverError(w, err)
		return
	}
	// Chunks past the end (the session got shorter) or of the wrong length go: the phone resends them.
	nChunks := (m.N + chunkSamples - 1) / chunkSamples
	if _, err := tx.ExecContext(r.Context(), `DELETE FROM chunks WHERE session_id = ? AND idx >= ?`, sid, nChunks); err != nil {
		serverError(w, err)
		return
	}
	if nChunks > 0 {
		last := m.N - (nChunks-1)*chunkSamples
		if _, err := tx.ExecContext(r.Context(), `DELETE FROM chunks WHERE session_id = ? AND idx = ? AND length(status) != ?`, sid, nChunks-1, last); err != nil {
			serverError(w, err)
			return
		}
	}
	rows, err := tx.QueryContext(r.Context(), `SELECT idx FROM chunks WHERE session_id = ? ORDER BY idx`, sid)
	if err != nil {
		serverError(w, err)
		return
	}
	have := []int64{}
	for rows.Next() {
		var c int64
		rows.Scan(&c)
		have = append(have, c)
	}
	rows.Close()
	if err := tx.Commit(); err != nil {
		serverError(w, err)
		return
	}
	writeJSON(w, map[string]any{"have": have})
}

func (a *api) deleteSession(w http.ResponseWriter, r *http.Request, u *user) {
	if _, err := a.db.ExecContext(r.Context(), `DELETE FROM jump_sessions WHERE user_id = ? AND client_id = ?`, u.ID, r.PathValue("id")); err != nil {
		serverError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// sessionChunk finds the person's session and checks the chunk index against its length.
// It answers the server's row id and how many samples that chunk holds.
func (a *api) sessionChunk(w http.ResponseWriter, r *http.Request, u *user) (sid, c, samples int64, ok bool) {
	c, err := strconv.ParseInt(r.PathValue("c"), 10, 64)
	if err != nil || c < 0 {
		jsonError(w, http.StatusBadRequest, "bad chunk index")
		return
	}
	var n int64
	err = a.db.QueryRowContext(r.Context(), `SELECT id, n FROM jump_sessions WHERE user_id = ? AND client_id = ?`, u.ID, r.PathValue("id")).Scan(&sid, &n)
	if errors.Is(err, sql.ErrNoRows) {
		jsonError(w, http.StatusNotFound, "no such session")
		return
	}
	if err != nil {
		serverError(w, err)
		return
	}
	samples = min(chunkSamples, n-c*chunkSamples)
	if samples <= 0 {
		jsonError(w, http.StatusBadRequest, "chunk past the end of the session")
		return
	}
	return sid, c, samples, true
}

// putChunk stores one chunk: the body is raw (samples × 12 bytes) followed by status (samples bytes).
func (a *api) putChunk(w http.ResponseWriter, r *http.Request, u *user) {
	sid, c, samples, ok := a.sessionChunk(w, r, u)
	if !ok {
		return
	}
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, chunkSamples*sampleBytes))
	if err != nil {
		jsonError(w, http.StatusRequestEntityTooLarge, "chunk too large")
		return
	}
	if int64(len(body)) != samples*sampleBytes {
		jsonError(w, http.StatusBadRequest, "chunk has the wrong length for this session")
		return
	}
	raw, status := body[:samples*12], body[samples*12:]
	if _, err := a.db.ExecContext(r.Context(), `INSERT OR REPLACE INTO chunks (session_id, idx, raw, status) VALUES (?, ?, ?, ?)`, sid, c, raw, status); err != nil {
		serverError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (a *api) getChunk(w http.ResponseWriter, r *http.Request, u *user) {
	sid, c, _, ok := a.sessionChunk(w, r, u)
	if !ok {
		return
	}
	var raw, status []byte
	err := a.db.QueryRowContext(r.Context(), `SELECT raw, status FROM chunks WHERE session_id = ? AND idx = ?`, sid, c).Scan(&raw, &status)
	if errors.Is(err, sql.ErrNoRows) {
		jsonError(w, http.StatusNotFound, "chunk not uploaded")
		return
	}
	if err != nil {
		serverError(w, err)
		return
	}
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("Cache-Control", "no-store")
	w.Write(raw)
	w.Write(status)
}

// ---------- profile and badges ----------

func (a *api) getProfile(w http.ResponseWriter, r *http.Request, u *user) {
	var profile, badges string
	var at int64
	err := a.db.QueryRowContext(r.Context(), `SELECT profile, badges, updated_at FROM profiles WHERE user_id = ?`, u.ID).Scan(&profile, &badges, &at)
	if errors.Is(err, sql.ErrNoRows) {
		profile, badges, err = "{}", "{}", nil
	}
	if err != nil {
		serverError(w, err)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, map[string]any{"profile": json.RawMessage(profile), "badges": json.RawMessage(badges), "updatedAt": at})
}

func (a *api) putProfile(w http.ResponseWriter, r *http.Request, u *user) {
	var in struct {
		Profile   map[string]any   `json:"profile"`
		Badges    map[string]int64 `json:"badges"`
		UpdatedAt int64            `json:"updatedAt"`
	}
	if !readJSON(w, r, &in, 16<<10) {
		return
	}
	if in.Profile == nil {
		in.Profile = map[string]any{}
	}
	if in.Badges == nil {
		in.Badges = map[string]int64{}
	}
	p, _ := json.Marshal(in.Profile)
	b, _ := json.Marshal(in.Badges)
	_, err := a.db.ExecContext(r.Context(), `
		INSERT INTO profiles (user_id, profile, badges, updated_at) VALUES (?, ?, ?, ?)
		ON CONFLICT (user_id) DO UPDATE SET profile = excluded.profile, badges = excluded.badges, updated_at = excluded.updated_at`,
		u.ID, string(p), string(b), in.UpdatedAt)
	if err != nil {
		serverError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// ---------- helpers ----------

func fromApp(r *http.Request) bool { return r.Header.Get("X-Jump") == "1" }

func secureRequest(r *http.Request) bool { return r.Header.Get("X-Forwarded-Proto") != "http" }

func clearCookie(w http.ResponseWriter, r *http.Request) {
	http.SetCookie(w, &http.Cookie{Name: cookieName, Value: "", Path: "/", MaxAge: -1,
		HttpOnly: true, Secure: secureRequest(r), SameSite: http.SameSiteLaxMode})
}

func hashToken(t string) string {
	h := sha256.Sum256([]byte(t))
	return hex.EncodeToString(h[:])
}

func randomHex(n int) string {
	b := make([]byte, n)
	rand.Read(b)
	return hex.EncodeToString(b)
}

func boolInt(b bool) int {
	if b {
		return 1
	}
	return 0
}

func readJSON(w http.ResponseWriter, r *http.Request, v any, limit int64) bool {
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, limit)).Decode(v); err != nil {
		jsonError(w, http.StatusBadRequest, "bad JSON: "+err.Error())
		return false
	}
	return true
}

func writeJSON(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(v)
}

func jsonError(w http.ResponseWriter, code int, msg string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	json.NewEncoder(w).Encode(map[string]string{"error": msg})
}

func serverError(w http.ResponseWriter, err error) {
	log.Printf("error: %v", err)
	jsonError(w, http.StatusInternalServerError, "server error")
}
