# Cloud backup with optional Google sign-in

Date: 2026-12-21. Status: built and deployed to https://jumpband.craftit.here (release 1).

## Intent

Jump keeps every session on the phone today (IndexedDB for sessions, localStorage for profile and
badges). Two things are wanted:

1. **Backup.** Anyone who signs in with Google gets their data saved to a server, so it survives a lost
   or wiped phone and comes back when they sign in on another phone.
2. **Better detection.** The owner can download the full raw recordings of people who share
   them, and use them to improve the jump detector and the band.

Signing in stays optional. Someone who never signs in uses Jump exactly as today and nothing leaves
their phone.

## Goals

- "Sign in with Google" is the only sign-in method. It's optional.
- Signed-in people's finished sessions are saved in full: session info, summary, markers and every raw
  sample (accel + gyro, int16) with its status (sample / idle / missing). Profile and badges are saved too.
- Signing in on a new phone brings back the session list, profile and badges.
- A **"Share my recordings to improve jump detection"** switch in the Settings tab. **On by default.**
  People can turn it off any time. It only matters when signed in.
- The owner can download every shared session in the format `recordings/run_detector.mjs` already
  reads (`<name>.json` + `<name>.bin`).

## Non-goals

- No new training features: no "was the count right?" prompt, no web dashboard, no sharing between
  users, no leaderboards.
- No other sign-in providers.
- No change to how sessions are recorded, analysed or shown.
- No hand-over of sessions saved under the old GitHub Pages address (see Hosting).

## Anti-goals (failure even if it works)

- Anything gets worse for someone who doesn't sign in.
- A session is lost or corrupted on the phone because of sync. The phone's copy is the working copy:
  sync never blocks recording, never holds up finishing a session, and a failed upload is retried later.
- People don't know their recordings are being shared. Sharing starts on, so it must be said plainly
  (see Consent below).

## Constraints

- CraftIt runs one Go binary per app: `127.0.0.1:$PORT`, SQLite at `$DATABASE_PATH`, files in
  `$DATA_DIR`, `GET /healthz`, config in env vars, `modernc.org/sqlite`, `CGO_ENABLED=0`. Contract:
  CraftIt starter `AGENTS.md` (https://craftit.here/guides/migrate.md, "CraftIt files").
- Google sign-in comes from CraftIt (`startSignIn` / `finishSignIn` in the starter's `auth.go`). The
  callback must be `/auth/callback` on the app's own domain. Users are keyed by `(provider, provider_id)`,
  sessions are a random token in an `HttpOnly`, `Secure`, `SameSite=Lax` cookie. Already enabled on
  this CraftIt server; nothing to set up with Google.
- Web Bluetooth needs HTTPS; CraftIt gives the app an HTTPS subdomain.
- The app is plain JavaScript with no build step. It stays that way: the Go binary embeds `app/` as is
  (the starter's migrate guide allows a non-React frontend, "CraftIt only serves the built files").
- `deploy_files` only carries text files and the app has PNG/woff2 assets, so deploys are a local
  `go build` + CraftIt `deploy` (binary upload). The starter's `go.mod` says `go 1.26`; the machine has
  1.22, so the build relies on Go's automatic toolchain download (or installs a newer Go).
- Size: a session is about 2.4 KB per second of movement (12 bytes × 200 Hz) plus 200 B/s of status;
  still stretches are compressed by the band. Roughly 2–3 MB for a 20-minute session. The owner said
  not to worry about the plan's 5 GB.
- **CraftIt backups are off on this server** ("nothing is copied off the server"). For this to really be
  a backup, the CraftIt server admin needs to turn backups on (/admin → Backups). Owner to ask.

## Approaches considered

- **A. Move the whole app to CraftIt (chosen).** The Go server serves the existing app, Google sign-in
  and a small sync API from one address. Sign-in cookies work because page and API share the origin.
  Cost: the app's address changes, so data saved under the GitHub Pages address stays behind. The owner
  is fine moving off GitHub Pages.
- **B. App stays on GitHub Pages, CraftIt only for sign-in and storage.** Keeps the address, but the
  CraftIt sign-in cookie would be third-party from `github.io` and Chrome blocks it; needs a custom
  token hand-off on top of CraftIt's sign-in, CORS, and two deploy targets. Rejected: fragile, only
  saves an address change.
- **C. Firebase / Supabase.** Rejected: the owner wants the data on CraftIt.

## Design

### Hosting

- New CraftIt project **`jumpband`** at https://jumpband.craftit.here (the CraftIt subdomain is the
  address for now; a custom domain would mean another move, so add one before people rely on this one).
- Go files from the CraftIt starter at the repo root (`main.go`, `db.go`, `auth.go`, `craftit.go`,
  `frontend.go`, `jobs.go`, `email.go`, `go.mod`, `Makefile`, `scripts/deploy.sh`, `AGENTS.md`,
  `CLAUDE.md`), plus the app's own handlers. The starter's notes example and `web/` React setup are
  not used; `frontend.go` embeds `app/` instead of `web/dist`.
- `frontend.go`'s rule that caches `assets/` as immutable for a year doesn't fit this app (its asset
  names aren't hashed): serve everything with `no-cache` (the service worker already caches offline).
- GitHub Pages: the app, opened on `*.github.io`, forwards to the new address only when that browser
  has no sessions saved under GitHub Pages. A browser with sessions there keeps the old app working,
  with a "Jump has moved" card linking to the new address, so nobody loses their History. Sessions are
  not moved between the two addresses.
- `app/sw.js`: never intercept `/api/` or `/auth/` requests (it currently caches every same-origin GET,
  network-first, which would serve stale account data offline). Bump the cache version.
- Local development: `DEV_FAKE_USER=<email>` signs in a fake user without Google, as the
  starter's contract asks (ignored on CraftIt).
- Builds: `make build GOARCH=arm64` (the CraftIt server is ARM); the binary is `build/app` because
  `./app` is the frontend folder.

### Consent

- Sharing is on by default (the owner's decision). It is said before anyone signs in: the signed-out
  card reads "Signing in also shares your recordings, without your name or email, to improve jump
  detection. You can turn sharing off here any time." After sign-in a toast repeats it.
- The switch is account-wide and takes effect on the next export, including past sessions.
- Note: in the EU and UK a pre-ticked box isn't valid consent; this is a known trade-off.

### Account card in Settings

A new card in the Settings tab (the `band` tab, `bandView()` in `app/js/app.js`), above **Data**:

Signed out:
```
Account
Back up your sessions
Sign in to save your sessions, profile and badges, and get them back on any phone.
[ Sign in with Google ]
Signing in also shares your recordings, without your name or email, to improve jump detection.
You can turn sharing off here any time.
```

Signed in:
```
Account                                     you@gmail.com  (avatar)
✓ Backed up · 42 sessions                   (or "Uploading 3 sessions…" / "Waiting for internet")
[x] Share my recordings to improve jump detection
    Your raw sensor data, without your name or email, helps make the jump counts more accurate.
[ Sign out ]          Delete my cloud copy
```

- After sign-in the app returns to Settings and shows a toast: "Signed in. Sharing your recordings is
  on. Turn it off here any time."
- Uses the existing card, toggle, pill and toast components; no new look.

### What syncs, and when

- **Sessions:** only finished ones (`status: 'done'`), never `demo` ones. A recording in progress
  uploads once it's finished. Upload is per stored chunk (the existing 10 s / 2000-sample chunks:
  `{ raw: Int16Array, status: Uint8Array }`), so a broken upload resumes where it stopped. Session info
  (`meta`, including `summary` and `markers`) goes up with it.
- **When:** after `finishSession` saves locally; and on app start, when the browser comes back online,
  and when the app comes back to the foreground, anything not yet uploaded is retried. Uploads run in
  the background and never block the UI.
- **First sign-in on a phone that already has sessions:** they all upload.
- **New phone:** after sign-in, the session list, profile and badges download straight away. A
  session's raw data downloads when it's opened (History, Profile totals and badges work from the
  summaries). Downloaded sessions are saved locally like any other.
- **Edits after upload:** none today besides deletion. Deleting a session on the phone deletes it
  from the account and from the owner's download.
- **Profile and badges:** small JSON, uploaded on change. On sign-in they merge: profile fields keep
  the most recent edit; badges keep every unlocked badge with its earliest date; best numbers keep the max.
- **Sign out:** the phone keeps everything; new sessions stay on the phone only. Each local session
  remembers which account it was uploaded to, so signing in with a different Google account later
  never uploads another person's sessions into it (sessions never uploaded do upload).
- **Delete my cloud copy:** deletes the account's sessions, profile, badges and the account on the
  server; the phone keeps its copy and is signed out.

### Server

- SQLite tables (via the starter's `migrations`): `users` (provider, provider_id, email, name,
  avatar, share flag default 1, created/updated), `auth_sessions` (token, user, expiry),
  `jump_sessions` (user, client session id, meta JSON, n, started_at, updated_at; unique on
  user + client id), `chunks` (session, chunk index, raw BLOB, status BLOB), `profiles` (user,
  profile JSON, badges JSON, updated_at).
- Raw chunks are stored as SQLite BLOBs (about 26 KB each). Simple, transactional, one file.
- API (JSON, same origin, signed-in cookie required, every query scoped to the signed-in user):
  - `GET /auth/google`, `GET /auth/callback`, `POST /auth/signout`
  - `GET /api/me` → signed in or not, name, email, avatar, share flag, session count
  - `PUT /api/me` → share flag; `DELETE /api/me` → delete cloud copy
  - `GET /api/sessions` → list of session meta; `PUT /api/sessions/{id}` → meta;
    `DELETE /api/sessions/{id}`
  - `PUT /api/sessions/{id}/chunks/{c}` → binary body (raw then status, lengths in headers or a small
    fixed header); `GET /api/sessions/{id}/chunks/{c}`
  - `GET /api/profile`, `PUT /api/profile`
- Request size limits per route (a chunk is at most ~26 KB; meta and profile are small).

### The owner's download

- `GET /api/research/export` returns a zip. Only signed-in users whose Google email is in the
  `OWNER_EMAILS` env var (set in CraftIt's Variables tab) can call it; everyone else gets 404.
- Optional query `since=<date>` to fetch only new sessions.
- Contents: one folder per person, named by an anonymous id (not name or email). Per session:
  `<started>.json` (session meta + summary + the person's age, height and weight if set) and
  `<started>.bin` (raw int16 samples, 6 per sample, as `run_detector.mjs` reads) and
  `<started>.status.bin` (one byte per sample: 0 missing, 1 sample, 2 idle).
- Includes only people whose share switch is on at the time of export (turning it off removes their
  past sessions from future exports too).
- A link to it appears in the Account card only for owner emails.

## Left to the builder

- Exact wire format of a chunk upload, retry back-off, how local "uploaded" state is stored
  (a field on session meta in IndexedDB is fine), migration of the IndexedDB schema if a store is added.
- Session cookie lifetime (long, e.g. a year, so people stay signed in at the gym).
- Zip streaming in Go (`archive/zip` straight to the response, so memory stays small).
- Exact wording beyond the lines above, matching the app's existing voice.

## Owner to do

- Ask the CraftIt server admin to turn on backups.
- Set `OWNER_EMAILS` in the project's Variables tab.
- Approve the GitHub Pages forward going live once the CraftIt app is tested.
