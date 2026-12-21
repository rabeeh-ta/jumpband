# Agent guide

This app deploys to **CraftIt**, a self-hosted PaaS that runs many small apps on one VPS, each as a single Go binary. The rules below are the contract with CraftIt. Deploys are `make deploy` from a laptop (see Jump below).

## Stack

Go backend, plain JavaScript frontend in `app/` (no build step, not React), SQLite for data. The files `app/` serves are embedded into the binary with `go:embed` (list in `main.go`), so production is one file. Build every feature inside this stack: SQLite tables for data, goroutines for background work, the Go server for APIs and WebSockets. Postgres, Redis, a Node server or Docker can't run on CraftIt.

## Runtime contract

- Listen on `127.0.0.1:$PORT`. CraftIt's proxy owns the public domain and HTTPS.
- Persistent files go in `$DATA_DIR`. The SQLite database is `$DATABASE_PATH`. Everything outside `$DATA_DIR` is replaced on each deploy, and on the server it's read-only apart from a private `/tmp`. Memory is capped too: 512 MB unless raised in the project's Settings.
- `GET /healthz` answers 200 once the app can serve. A release goes live only after it passes, so check real dependencies there (the starter pings the database).
- On SIGTERM, finish in-flight requests and exit within 10 seconds. `main.go` already does this.
- Config and secrets arrive as environment variables set in the CraftIt dashboard. Read them with `os.Getenv` and keep them out of the repo.
- Use `modernc.org/sqlite`, the pure-Go driver. Production builds use `CGO_ENABLED=0 GOOS=linux`, so any package that needs cgo breaks the deploy.

## Migrations

Migrations are the `migrations` slice in `db.go` and run at startup. Append new ones; existing entries are history and stay exactly as they are. During a deploy the previous release keeps serving for a few seconds against the new schema, and a rollback doesn't undo a migration. So every migration must work with the previous release's code: add tables and columns now, and drop or rename in a later deploy once no code reads the old shape.

## Background jobs

Scheduled work runs through CraftIt, not goroutine timers: CraftIt calls `POST /_jobs/<name>` on the app on the schedule set in the dashboard's Jobs tab, with `Authorization: Bearer $CRAFTIT_TOKEN`. Add a job as a function in the `jobs` map in `jobs.go`; `jobHandler` checks the token. A returned error fails the run and the returned text is its output, both shown in the dashboard. Keep a job idempotent: a run can be retried, and one catch-up run happens after downtime.

## Email

Send with `sendEmail` in `email.go`. It posts to CraftIt's API with the app's token (`craftitAPI` in `craftit.go`); CraftIt holds the provider's credentials and the sender address, and logs every email in the project's Email tab.

## Sign-in

People sign in with Google or GitHub through CraftIt, which holds the OAuth clients (set up once on the dashboard's OAuth page, shared by every app on the server). `auth.go` has the two halves: route `GET /auth/{provider}` to `startSignIn` and link "Sign in with Google" to `/auth/google` (or `/auth/github`); in `GET /auth/callback`, `finishSignIn` returns who signed in (`Provider`, `ID`, `Email`, `EmailVerified`, `Name`, `AvatarURL`) or an error to show with a link to try again. The app owns users and sessions: a `users` table keyed by `(provider, provider_id)`, never by email alone (it can change, and GitHub's can be empty), and a `sessions` table holding a random token behind an `HttpOnly`, `Secure`, `SameSite=Lax` cookie. Link a second provider to an existing user only when both emails are verified and equal. The callback must stay at `/auth/callback` on the app's own domain: CraftIt refuses to send the browser anywhere else. Sign-in works only on CraftIt, since it needs `CRAFTIT_API_URL`; in local development, fake the signed-in user behind a flag rather than calling Google. Passwords, magic links and other providers are still the app's own code, with keys in Variables.

## Files and uploads

Keep user uploads and other files under `$DATA_DIR` (for example `$DATA_DIR/uploads`), with their metadata in SQLite: it survives deploys and counts toward the plan's space. CraftIt will provide file storage of its own soon; people can't connect a bucket of their own. Stream uploads to disk rather than reading them into memory, and serve them through the app.

## Checks before finishing a change

- `go vet ./...`
- `make build` produces `build/app` (the binary can't be `./app`: that's the frontend folder)

Local development: `make api`, then open http://localhost:3000. `make api` sets `DEV_FAKE_USER`, so Sign in with Google signs in a made-up person without Google.

# Jump

An ankle-worn jump rope tracker: firmware in `src/`, the phone web app in `app/` (see `README.md`).

## Cloud backup

- Signing in is optional (Google only, through CraftIt). Signed out, nothing leaves the phone.
- Signed in, finished sessions upload in full (meta + every 10 s chunk of raw samples and status),
  with profile and badges. `app/js/cloud.js` is the client; `api.go` the server; `export.go` the
  owner's download of shared recordings (`/api/research/export`, only for `OWNER_EMAILS`).
- The phone's copy is the working copy: sync never blocks recording or finishing a session.
- Sharing recordings is on by default and switched off in Settings; the signed-out card says so
  before the sign-in tap. The export includes only people sharing at the time of export.
- Design: `docs/superpowers/specs/2026-12-21-cloud-backup-design.md`.

## Release notes

Every deploy that changes something people can see adds a release at the top of `RELEASES` in
`app/js/whatsnew.js` (unique id, date, title, 2-3 short items, newest art first). People who already use
Jump see it once as a "What's new" sheet; new installs skip it.

## Pages beside the app

Two plain pages, black and white, that the service worker never answers with the app:
- `app/docs/` at `/docs/`: the technical notes (the band, filming, how each skill is measured; real
  photos and charts). `app/docs/tracker/` at `/docs/tracker/` is the skill tracker: the owner's own
  progress on teaching the counter each skill (what it tracks correctly, what data each one still
  needs). It is not a workout plan, so app users aren't sent there.
- `app/whw/` at `/whw/`: the owner's personal What / How / Why page, the one they keep for every
  project. First person and short, three questions (what is jump? how is it built? why did i build
  it?), linking to everything: the app, the technical notes, the skill tracker, the source and their
  site. Keep its copy plain text in the HTML.

## Deploy

Put `CRAFTIT_URL`, `CRAFTIT_PROJECT` and `CRAFTIT_TOKEN` in `.env.deploy` (never committed), then
`make deploy GOARCH=arm64` (the CraftIt server is ARM). GitHub Pages is turned off: CraftIt is the
only address.
