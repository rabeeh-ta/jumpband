package main

import (
	"database/sql"
	"fmt"

	_ "modernc.org/sqlite" // pure Go, so CGO_ENABLED=0 cross-compiles
)

func openDB(path string) (*sql.DB, error) {
	dsn := "file:" + path + "?_pragma=busy_timeout(5000)&_pragma=journal_mode(WAL)&_pragma=foreign_keys(1)&_pragma=synchronous(NORMAL)&_txlock=immediate"
	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, err
	}
	if err := migrate(db); err != nil {
		db.Close()
		return nil, fmt.Errorf("migrate: %w", err)
	}
	return db, nil
}

// migrations run in order, once each. Only ever append to this list: the
// previous release may still be running against the new schema for a few
// seconds during a deploy, and rolling back doesn't undo a migration.
var migrations = []string{
	// People who signed in. share: their recordings may go into the owner's download (on by default,
	// they can turn it off in Settings). anon_id names them in that download instead of name or email.
	`CREATE TABLE users (
		id INTEGER PRIMARY KEY,
		provider TEXT NOT NULL,
		provider_id TEXT NOT NULL,
		email TEXT NOT NULL DEFAULT '',
		email_verified INTEGER NOT NULL DEFAULT 0,
		name TEXT NOT NULL DEFAULT '',
		avatar_url TEXT NOT NULL DEFAULT '',
		share INTEGER NOT NULL DEFAULT 1 CHECK (share IN (0, 1)),
		anon_id TEXT NOT NULL UNIQUE,
		created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
		updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
		UNIQUE (provider, provider_id)
	)`,
	// Signed-in browsers: the cookie holds a random token, the table only its SHA-256.
	`CREATE TABLE auth_sessions (
		token_hash TEXT PRIMARY KEY,
		user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
		expires_at TEXT NOT NULL
	)`,
	`CREATE INDEX auth_sessions_user ON auth_sessions(user_id)`,
	// A recorded session, as the phone keeps it: client_id is the app's own id (s_<ms>), meta its JSON.
	`CREATE TABLE jump_sessions (
		id INTEGER PRIMARY KEY,
		user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		client_id TEXT NOT NULL,
		meta TEXT NOT NULL,
		n INTEGER NOT NULL,
		started_at INTEGER NOT NULL,
		created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
		updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
		UNIQUE (user_id, client_id)
	)`,
	`CREATE INDEX jump_sessions_started ON jump_sessions(started_at)`,
	// Raw data in the app's 10 s chunks (2000 samples): raw = 6 int16 LE per sample, status = 1 byte
	// per sample (0 missing, 1 sample, 2 idle).
	`CREATE TABLE chunks (
		session_id INTEGER NOT NULL REFERENCES jump_sessions(id) ON DELETE CASCADE,
		idx INTEGER NOT NULL,
		raw BLOB NOT NULL,
		status BLOB NOT NULL,
		PRIMARY KEY (session_id, idx)
	) WITHOUT ROWID`,
	// Profile (name, age, height, weight) and unlocked badges, as JSON from the app.
	`CREATE TABLE profiles (
		user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
		profile TEXT NOT NULL DEFAULT '{}',
		badges TEXT NOT NULL DEFAULT '{}',
		updated_at INTEGER NOT NULL DEFAULT 0
	)`,
}

func migrate(db *sql.DB) error {
	var version int
	if err := db.QueryRow(`PRAGMA user_version`).Scan(&version); err != nil {
		return err
	}
	for i := version; i < len(migrations); i++ {
		tx, err := db.Begin()
		if err != nil {
			return err
		}
		if _, err := tx.Exec(migrations[i]); err != nil {
			tx.Rollback()
			return fmt.Errorf("migration %d: %w", i+1, err)
		}
		if _, err := tx.Exec(fmt.Sprintf(`PRAGMA user_version = %d`, i+1)); err != nil {
			tx.Rollback()
			return err
		}
		if err := tx.Commit(); err != nil {
			return err
		}
	}
	return nil
}
