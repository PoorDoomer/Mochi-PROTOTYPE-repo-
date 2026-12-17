# Deploy Mochi for a shared community

The current public Sites deployment already supplies HTTPS, a Cloudflare Worker API, its D1 database, and trusted ChatGPT sign-in. It is a running web app, not just a static preview. Preserve the existing project and database when publishing updates.

## Required services

- An HTTPS origin serving `dist/client` and the Worker/API. API routes and SPA deep links must resolve on refresh. A static-only host cannot provide the shared forum, encrypted account connections or cloud metadata sync.
- Persistent D1 (hosted Worker) or SQLite (the Node backend). Apply the versioned migrations in `drizzle/`, including the shared-comments unique index. Back up the database and test restoration; never substitute disposable preview storage for the live community.
- Trusted hosted sign-in, or the local Node session implementation for self-hosting. Browsing, local libraries and reading work as guests; commenting, posting, reporting and sync require sign-in. Keep `DEV_AUTH` disabled in production. Keep the configured owner's account and backend authorization; hiding an admin navigation button does not secure an API.
- A strong server-only `INTEGRATION_KEY` for encrypted OPDS/tracker credentials. Keep it stable and backed up securely; replacing it without migrating the vault makes existing credentials unreadable. Never place it in frontend environment variables or downloadable source.
- Outbound HTTPS access to selected provider/catalog/image hosts. Some sources change domains, add challenges, restrict chapters, or fail. HTTP protocol compatibility does not guarantee perpetual availability. Monitor acquisition and reader errors, source latency, D1 usage and rate limits.

## Storage and operations

Guest libraries, downloaded files, reading settings and offline pages live in each browser's IndexedDB/local storage. A server does not automatically back them up. Cloud sync stores metadata, not downloaded EPUBs, PDFs or manga pages. Users should export a backup before clearing browser data. Shared comments and forum replies are server records and need database backups.

HTTPS is required for service-worker offline caching and modern fullscreen behavior. Visitors must first open the app online; only downloaded/imported content can then be read offline. Shared discussions and external catalogs require a network connection. A custom domain is optional; configure TLS, SPA routing and same-origin API requests if using one.

Before a larger public launch, configure database backups, error reporting, uptime checks, moderator coverage and an abuse-response process; review applicable content/source permissions and provider terms. Load-test representative reading sessions and comment workloads on the intended hosting limits. Browsers differ in storage quotas and native fullscreen support. The reader has a chrome-free fallback when native fullscreen is unavailable.

## Desktop and mobile community access

**Yes: the same public forum works in desktop and mobile web browsers.** Responsive navigation, reading comments, posting, spoiler reveals and community links are covered by browser tests. Visiting the same live HTTPS Mochi origin means both devices use the same D1 forum. No app-store installation is needed.

Native Mochi 4 apps default to the shared forum. Accounts opens the hosted site in the system browser. A signed-in user can create a five-minute single-use code for a forum-only session in the app. This session ends on disconnect or session storage loss and expires in seven days at most. Admin and library access remain separate. Desktop can switch to its own local SQLite forum. Set hostedOrigin in src/core/platform.ts to the trusted community when building a fork. To centralize a self-hosted community, point clients at one supported HTTPS backend and test authentication/origin policies. Do not expose an Electron loopback API to the public Internet.

Android/iOS projects and Electron sources remain in the repository. Browser verification is not certification of newly signed mobile or desktop packages; platform builds, signing, physical-device tests and distribution are separate release gates.

## Monitoring and health endpoints

The servers ship a dependency-free monitoring module (`server/monitoring.mjs`). It is off by default: set `MOCHI_MONITORING=1` (or `true`/`on`) for the API/local runtime and for the media service (`server/media/index.mjs`). When disabled it allocates nothing per request and writes no logs.

| Endpoint | Auth | Purpose |
| --- | --- | --- |
| `GET /api/health` | public | Liveness: `status`, `service`, `version`, `uptimeSeconds`, `checks`. |
| `GET /api/health/ready` | public | Readiness: runs `SELECT 1` against D1/SQLite; `200` with `checks.database: "ok"`, otherwise `503` with `status: "degraded"` (`unavailable` / `not_configured`). |
| `GET /api/admin/metrics` | configured owner only (`403` otherwise) | Bounded monitoring snapshot (requests, latency, streams, jobs, log counter). |
| `GET /health` (media service) | public | Liveness with `status`, `sessions`, `capacity`, `checks.sessions`. |
| `GET /v1/status` (media service) | `Authorization: Bearer <MOCHI_MEDIA_SERVICE_KEY>` | Session counts plus `uptimeSeconds` and the monitoring snapshot. |

Snapshot fields (`/api/admin/metrics`, `/v1/status`): `requests.{total, errors (5xx), clientErrors (4xx), errorRate, byRoute, byStatus, byMethod, latency.{count, avgMs, maxMs, buckets}}`, `streams.{relay, media, outcomes}` (media relay = `/api/playback-service*` requests, media = `/v1/media/*` requests; explicit outcomes via `monitor.stream(kind, outcome)`), `jobs.<name>.{runs, failures, items, avgMs, maxMs, lastOk}` and `logs` (lines written).

Logs are one JSON object per line (`ts`, `level`, `service`, `event`, plus sanitized fields) written to stdout. Guarantees:

- Never logged: secrets, tokens, cookies, passwords, API keys, session ids, emails, query strings or user content. Sensitive key names become `[redacted]`; any other string value is redacted unless it is a short structured identifier (`method`, `route`, `outcome`, `kind`, `code`, `name`, `file`, `table`, `check`). Error messages are query-stripped, bearer-stripped and truncated to 200 characters.
- Bounded label cardinality: routes are normalized to fixed patterns (`/api/forum/:id`, `/api/health`, `static`, `page`…), methods/status classes/outcomes are fixed sets, and every map is capped (64 request routes, 32 stream outcomes, 16 job names) with new labels folded into `:overflow`.

## Backups and restore drill

Local data is the SQLite database under the local runtime data directory (`MOCHI_DATA_DIR`, default `.mochi/mochi.sqlite`: forum threads, replies, votes, reports, profiles, subscriptions, server-side workspace rows, settings, migrations) plus the portable user workspace contract (`shared/workspace.ts`, `schemaVersion: 2`, the `mochi-backup-v2.json` snapshot exported by Workspace tools). Browser IndexedDB downloads, offline pages and device-local settings are not on the server and must be exported from each device.

```bash
node scripts/backup-local.mjs export --data-dir .mochi --out backup.mochi-backup [--workspace mochi-backup-v2.json]
MOCHI_MONITORING=1 node scripts/backup-local.mjs verify backup.mochi-backup
node scripts/backup-local.mjs restore backup.mochi-backup --data-dir .mochi
```

Archive format (`server/local/backup.mjs`): magic `MOCHIBK1`, length-prefixed JSON manifest, then payload = `VACUUM INTO` snapshot of the database (+ optional workspace JSON). The manifest records section offsets, sizes, SHA-256 for the database, the workspace and the whole payload, `PRAGMA integrity_check` = `ok`, per-table row counts, and the exact excluded items. `verify` recomputes every checksum, reopens the database read-only, checks integrity and row counts, validates the workspace snapshot with `validateSnapshot`, and refuses archives that contain excluded credential rows, extra/unknown header keys, missing tables or extra bytes. `restore` verifies first, writes a temp file, moves the previous database to `mochi.sqlite.before-restore`, removes stale `-wal`/`-shm` files, renames the new file into place, re-checks integrity/row counts and writes `workspace.json` when the archive contains a workspace snapshot. Restoring the same archive twice yields the same state (idempotent); a refused archive leaves the live database untouched. Stop the server before restoring.

Privacy and exclusions — state these to operators:

- Exports are **not encrypted and not signed**: keep them private (mode 0600, private storage). The checksum detects corruption, not an attacker who rewrites the manifest.
- Exports **never include credentials or vault secrets**. Before hashing, the snapshot deletes rows from `local_accounts` (password hashes/salts/emails), `local_sessions` (session token hashes), `connections` (AES-GCM provider credential ciphertext), `rate_limits`, and `settings.ownerUserId`; the vault key file `integration-key` and the owner setup code file `owner-setup.txt` are never read. The workspace snapshot is passed through `portableSnapshot`, so configured/private addon endpoints stay on the device.
- Consequence: after a restore the local server has no accounts, so it prints a new owner setup code (`owner-setup.txt`); existing community accounts and per-user subscriptions/workspaces must be re-created, and restored rows keyed by old user ids are orphaned. Provider connections must be reconnected.

Restore drill (run before relying on backups; the automated case is `tests/backup-local.test.mjs`):

1. Export: `node scripts/backup-local.mjs export --data-dir .mochi --out backup.mochi-backup`. Record the printed table counts and excluded row counts.
2. Verify: `node scripts/backup-local.mjs verify backup.mochi-backup` — expect `"status":"verified"`, matching counts, and no credential markers in the archive (`strings`/grep for known tokens returns nothing).
3. Negative check: truncate or flip a byte of a copy; `verify` must fail with a checksum/truncation error.
4. Restore into a fresh directory: `node scripts/backup-local.mjs restore backup.mochi-backup --data-dir drill-data`. Expect `"status":"restored"`, the manifest row counts and `previousDatabase: null`.
5. Start the runtime on `drill-data` (`MOCHI_DATA_DIR=drill-data npm start`), confirm a new owner setup code, sign in, and confirm the forum list shows the restored threads/replies. Restore the same archive again to confirm idempotency.
6. Record date, archive size, row counts and who ran the drill. Keep at least one verified archive off the machine that serves the database.

Hosted D1 communities are backed up with the platform's D1 tooling (export/Time Travel) plus the same rules: exclude credential tables, verify an integrity check and row counts, and restore into a staging database before replacing production.
