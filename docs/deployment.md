# Deploy Mochi for a shared community

A shared Mochi deployment supplies HTTPS, an API runtime (a Cloudflare Worker with D1 or the local Node server with SQLite), and trusted sign-in (an external OIDC identity service in production, or local accounts for self-hosting). Preserve the existing project and database when publishing updates.

## Required services

- An HTTPS origin serving `dist/client` and the Worker/API. API routes and SPA deep links must resolve on refresh. A static-only host cannot provide the shared forum, encrypted account connections or cloud metadata sync.
- Persistent D1 (hosted Worker) or SQLite (the Node backend). Apply the versioned migrations in `drizzle/`, including the shared-comments unique index. Back up the database and test restoration; never substitute disposable preview storage for the live community.
- Trusted sign-in: an external OIDC identity service (`MOCHI_IDENTITY_*`) in production, or the local Node session implementation for self-hosting. Browsing, local libraries and reading work as guests; commenting, posting, reporting and sync require sign-in. Keep `DEV_AUTH` disabled in production. Keep the configured owner's account and backend authorization; hiding an admin navigation button does not secure an API.
- A strong server-only `INTEGRATION_KEY` for encrypted OPDS/tracker credentials. Keep it stable and backed up securely; replacing it without migrating the vault makes existing credentials unreadable. Never place it in frontend environment variables or downloadable source.
- Outbound HTTPS access to selected provider/catalog/image hosts. Some sources change domains, add challenges, restrict chapters, or fail. HTTP protocol compatibility does not guarantee perpetual availability. Monitor acquisition and reader errors, source latency, D1 usage and rate limits.

## Storage and operations

Guest libraries, downloaded files, reading settings and offline pages live in each browser's IndexedDB/local storage. A server does not automatically back them up. Cloud sync stores metadata, not downloaded EPUBs, PDFs or manga pages. Users should export a backup before clearing browser data. Shared comments and forum replies are server records and need database backups.

HTTPS is required for service-worker offline caching and modern fullscreen behavior. Visitors must first open the app online; only downloaded/imported content can then be read offline. Shared discussions and external catalogs require a network connection. A custom domain is optional; configure TLS, SPA routing and same-origin API requests if using one.

## Reverse proxy and security headers

Terminate TLS at a reverse proxy and forward requests only to the loopback runtime (`127.0.0.1:8788` by default). Set `MOCHI_PUBLIC_ORIGIN` to the exact public HTTPS origin and `VITE_MOCHI_PUBLIC_ORIGIN` at build time for native/community clients; the build also rewrites `index.html` canonical/Open Graph/Twitter URLs from either `VITE_MOCHI_PUBLIC_ORIGIN` or `MOCHI_PUBLIC_ORIGIN` (defaulting to `https://mochi.bnadm.com` when unset). The local runtime accepts only the configured `Host` (or exact loopback host in local mode), so the proxy must preserve the public `Host` header instead of forwarding `127.0.0.1`. When `MOCHI_PUBLIC_ORIGIN` is set, per-IP throttling uses `X-Real-IP` / `X-Forwarded-For`; configure those headers from your trusted proxy and do not accept client-supplied values. The runtime strips incoming `oai-*` and `x-mochi-*` identity headers; never expose the loopback port directly to the Internet and keep `/api/auth/identity/callback` reachable on the public origin.

The app sends these headers on static responses (`server/static.mjs`): `Content-Security-Policy` (including `frame-ancestors 'self'`), `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN` and `Referrer-Policy: strict-origin-when-cross-origin`. Configure the reverse proxy to apply the full set below consistently to HTML, assets and API responses, including error/redirect responses:

| Header | Recommended value | Notes |
| --- | --- | --- |
| `Strict-Transport-Security` | `max-age=31536000; includeSubDomains` (add `preload` only after verifying every subdomain) | HTTPS only; not set by the app itself. |
| `Permissions-Policy` | `camera=(), microphone=(), geolocation=(), payment=(), usb=()` | Keep fullscreen/clipboard and other features the reader/player use; do not blanket-disable them. |
| `Content-Security-Policy` | Match `STATIC_CSP` in `server/static.mjs`: `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; connect-src 'self' blob: https:; media-src 'self' blob: https:; frame-src 'self' blob: https:; worker-src 'self' blob:; font-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'` | If the proxy sets or overrides CSP, do not weaken it or remove `frame-ancestors 'self'`. The build also injects the equivalent meta CSP in `index.html` (meta tags cannot express `frame-ancestors`). |
| `X-Content-Type-Options` | `nosniff` | Also sent by the app for static files. |
| `Referrer-Policy` | `strict-origin-when-cross-origin` | Also sent by the app for static files. |
| `X-Frame-Options` | `SAMEORIGIN` | Also sent by the app for static files; pair with CSP `frame-ancestors 'self'`. |

Before a larger public launch, configure database backups, error reporting, uptime checks, moderator coverage and an abuse-response process; review applicable content/source permissions and provider terms. Load-test representative reading sessions and comment workloads on the intended hosting limits. Browsers differ in storage quotas and native fullscreen support. The reader has a chrome-free fallback when native fullscreen is unavailable.

## Desktop and mobile community access

**Yes: the same public forum works in desktop and mobile web browsers.** Responsive navigation, reading comments, posting, spoiler reveals and community links are covered by browser tests. Visiting the same live HTTPS Mochi origin means both devices use the same D1 forum. No app-store installation is needed.

Native Mochi apps default to the shared forum. Accounts opens the hosted site in the system browser. A signed-in user can create a five-minute single-use code for a forum-only session in the app. This session ends on disconnect or session storage loss and expires in seven days at most. Admin and library access remain separate. Desktop can switch to its own local SQLite forum. Build a fork with `VITE_MOCHI_PUBLIC_ORIGIN` set to the trusted community origin (and `MOCHI_PUBLIC_ORIGIN` for the runtime/OIDC); this also controls built canonical/social URLs. To centralize a self-hosted community, point clients at one supported HTTPS backend and test authentication/origin policies. Do not expose an Electron loopback API to the public Internet.

Android/iOS projects and Electron sources remain in the repository. Browser verification is not certification of newly signed mobile or desktop packages; platform builds, signing, physical-device tests and distribution are separate release gates.

## Version and health checks

After deploying (and after any origin/proxy change), verify:

- `GET https://<origin>/api/health` returns `200` JSON with `status`, `service`, `version`, `uptimeSeconds` and `checks`. Compare `version` with the intended release. Release-prep must unify the runtime health constant with the package/OpenAPI version; on this branch the app's health metadata still reports `4.1` while OpenAPI reports `5.0.0`, so treat a mismatch as a release blocker until the version-unification change lands.
- `GET https://<origin>/api/health/ready` returns `200` with `checks.database: "ok"` when SQLite/D1 is reachable; it returns `503` with `status: "degraded"` otherwise.
- `GET https://<origin>/api/openapi.json` returns OpenAPI `3.1.0` with `info.version` `5.0.0` and the documented `/api/*` paths (60 paths on this branch); `/api-docs` renders Swagger UI.
- `GET https://<origin>/` and static assets include the reverse-proxy headers above and the built `index.html` canonical/`og:url`/`og:image`/`twitter:image` URLs match the configured public origin. Check with `curl -sS -D - -o /dev/null https://<origin>/`.
- `GET https://<origin>/api/site-info` returns the configured public site name/operator/contact fields; empty optional contact fields mean no policy/contact is advertised.
- With `MOCHI_MONITORING=1`, `GET /api/admin/metrics` is available only to the configured owner (`403` otherwise) and `/api/health` includes monitoring state.
- For a local release candidate, run `npm run typecheck`, `npm test`, `npm run build` and `node scripts/verify-studio.mjs`; the last verifies the packaged Worker routes, 60 API paths, precached offline graph and source ZIP.

## Monitoring and health endpoints

The servers ship a dependency-free monitoring module (`server/monitoring.mjs`). It is off by default: set `MOCHI_MONITORING=1` (or `true`/`on`) for the API and local runtime. When disabled it allocates nothing per request and writes no logs.

| Endpoint | Auth | Purpose |
| --- | --- | --- |
| `GET /api/health` | public | Liveness: `status`, `service`, `version`, `uptimeSeconds`, `checks`. |
| `GET /api/health/ready` | public | Readiness: runs `SELECT 1` against D1/SQLite; `200` with `checks.database: "ok"`, otherwise `503` with `status: "degraded"` (`unavailable` / `not_configured`). |
| `GET /api/admin/metrics` | configured owner only (`403` otherwise) | Bounded monitoring snapshot (requests, latency, streams, jobs, log counter). |

Snapshot fields (`/api/admin/metrics`): `requests.{total, errors (5xx), clientErrors (4xx), errorRate, byRoute, byStatus, byMethod, latency.{count, avgMs, maxMs, buckets}}`, `streams.outcomes` (relay/media request counters retired with the removed playback-service relay; explicit outcomes via `monitor.stream(kind, outcome)`), `jobs.<name>.{runs, failures, items, avgMs, maxMs, lastOk}` and `logs` (lines written).

Logs are one JSON object per line (`ts`, `level`, `service`, `event`, plus sanitized fields) written to stdout. Guarantees:

- Never logged: secrets, tokens, cookies, passwords, API keys, session ids, emails, query strings or user content. Sensitive key names become `[redacted]`; any other string value is redacted unless it is a short structured identifier (`method`, `route`, `outcome`, `kind`, `code`, `name`, `file`, `table`, `check`). Error messages are query-stripped, bearer-stripped and truncated to 200 characters.
- Bounded label cardinality: routes are normalized to fixed patterns (`/api/forum/:id`, `/api/health`, `static`, `page`…), methods/status classes/outcomes are fixed sets, and every map is capped (64 request routes, 32 stream outcomes, 16 job names) with new labels folded into `:overflow`.

## Local account lifecycle

When Mochi runs with local accounts (not external OIDC), signed-in members can manage their own account from Accounts (`/accounts`) and the `/api/local-auth/*` endpoints:

- `POST /api/local-auth/password` verifies the current password, enforces the 12-256 character policy, updates the scrypt verifier and revokes every other session while keeping the current one.
- `GET /api/local-auth/sessions` lists the caller's active sessions with an opaque id, creation time, expiry and current-device flag (never raw tokens or token hashes). `POST /api/local-auth/sessions/revoke` revokes one owned session; `POST /api/local-auth/sessions/revoke-others` revokes all except the caller's current session. Existing `local_sessions` rows are upgraded in place with generated ids/creation times.
- `GET /api/local-auth/account/export` returns the caller's profile, server workspace metadata, connection provider names, followed threads and activity counts. Password hashes/salts and session tokens are never included.
- `POST /api/local-auth/account/delete` requires the account password. The configured local owner/admin account is refused (`409`) because deleting the only owner would leave the instance unconfigured. Non-owner deletion removes the account's sessions, paired forum device sessions (`pair:*`, `forum-session:*`), identity links, encrypted provider connections, workspace, subscriptions, votes, reports, profile and ban records, and anonymizes authored forum threads/replies to `Deleted member` so shared discussions remain readable. Password change also signs out other local and paired forum sessions.

All mutating routes enforce same-origin CSRF checks and per-IP/per-account throttling. These lifecycle routes are unavailable in `MOCHI_IDENTITY_*` mode; hosted identity account management belongs to the identity service.

## Payload and precache footprint

`npm run build` logs the current client/embedded payload and service-worker precache totals. Measured on this branch (2026-12-22):

| Artifact | Current size |
| --- | ---: |
| `dist/client` total (139 files) | ~17.21 MB / 16.41 MiB raw |
| Worker bundle `dist/server/index.js` | ~22.31 MiB (base64-embedded client assets; ~23.39 MB decimal; varies slightly with source ZIP contents) |
| Service-worker `PRECACHE` | 76 entries / 2,909,357 bytes (2.77 MiB), down from 129 entries / 6.21 MiB |
| Largest embedded artifacts | `/mochi-source.zip` 7.36 MiB, `/api-docs/swagger-ui-bundle.js` 1.51 MiB, `/assets/pdf.worker.min-*.mjs` 1.21 MiB |

The first-run precache keeps the app shell, icons/manifest, fonts, shell artwork and built route JS/CSS chunks (including the PDF route chunk) so offline reading works. It excludes the PDF worker, optional HLS/Shaka chunks, public-domain book texts, catalog/demo covers and build/download artifacts; `public/sw.js` runtime-caches omitted assets on first use. The source ZIP, Swagger UI, PDF worker and addon/SDK ZIPs remain embedded in the single-file Worker because the local/QA Worker serves `/mochi-source.zip`, `/api-docs`, `/addon-starter.zip` and `/manga-addon-sdk.zip` directly (and `scripts/verify-studio.mjs` checks them). Moving those build-only artifacts to external/static hosting is a follow-up optimization to shrink the Worker bundle; document the hosting change and update the routes before removing them from `__ASSETS__`.

## Backups and restore drill

Local data is the SQLite database under the local runtime data directory (`MOCHI_DATA_DIR`, default `.mochi/mochi.sqlite`: forum threads, replies, votes, reports, profiles, subscriptions, server-side workspace rows, settings, migrations) plus the portable user workspace contract (`shared/workspace.ts`, `schemaVersion: 2`, the `mochi-backup-v2.json` snapshot exported by Workspace tools). Browser IndexedDB downloads, offline pages and device-local settings are not on the server and must be exported from each device.

```bash
node scripts/backup-local.mjs export --data-dir .mochi --out backup.mochi-backup [--workspace mochi-backup-v2.json] [--passphrase-file passphrase.txt]
MOCHI_MONITORING=1 node scripts/backup-local.mjs verify backup.mochi-backup [--passphrase-file passphrase.txt]
node scripts/backup-local.mjs restore backup.mochi-backup --data-dir .mochi [--passphrase-file passphrase.txt]
```

For passphrase encryption, pass `--passphrase-file <file>`, `--passphrase <text>` or set `MOCHI_BACKUP_PASSPHRASE` for `export`, `verify` and `restore`. Prefer the file or environment variable so the passphrase does not appear in shell history or process listings. The passphrase is never logged or stored in the archive; keep it separate from the backup files.

Archive format (`server/local/backup.mjs`): legacy unencrypted archives use magic `MOCHIBK1`, length-prefixed JSON manifest, then payload = `VACUUM INTO` snapshot of the database (+ optional workspace JSON). The manifest records section offsets, sizes, SHA-256 for the database, the workspace and the whole payload, `PRAGMA integrity_check` = `ok`, per-table row counts, and the exact excluded items. `verify` recomputes every checksum, reopens the database read-only, checks integrity and row counts, validates the workspace snapshot with `validateSnapshot`, and refuses archives that contain excluded credential rows, extra/unknown header keys, missing tables or extra bytes. `restore` verifies first, writes a temp file, moves the previous database to `mochi.sqlite.before-restore`, removes stale `-wal`/`-shm` files, renames the new file into place, re-checks integrity/row counts and writes `workspace.json` when the archive contains a workspace snapshot. Restoring the same archive twice yields the same state (idempotent); a refused archive leaves the live database untouched. Stop the server before restoring.

Optional encrypted archives (`--passphrase*` / `MOCHI_BACKUP_PASSPHRASE`) wrap the complete `MOCHIBK1` archive in a versioned `MOCHIBKE1` envelope: scrypt (N=32768, r=8, p=1) with a random 16-byte salt, AES-256-GCM with a random 12-byte nonce, and the envelope header authenticated as AAD. `verify`/`restore` require the passphrase, fail closed on a wrong passphrase or any header/ciphertext/tag tampering, and decrypt to the identical inner snapshot. Legacy unencrypted archives remain readable without a passphrase.

Privacy and exclusions — state these to operators:

- Unencrypted exports are **not encrypted and not signed**: keep them private (mode 0600, private storage). The SHA-256 checksums detect corruption, not an attacker who rewrites the manifest; use passphrase encryption and keep the passphrase separate when archives leave trusted storage.
- Exports **never include credentials or vault secrets**. Before hashing, the snapshot deletes rows from `local_accounts` (password hashes/salts/emails), `local_sessions` (session token hashes), `local_identities` (external account links), `connections` (AES-GCM provider credential ciphertext), `rate_limits`, `settings.ownerUserId`, and pairing/forum device sessions (`pair:*`, `forum-session:*`); the vault key file `integration-key` and the owner setup code file `owner-setup.txt` are never read. The workspace snapshot is passed through `portableSnapshot`, so configured/private addon endpoints stay on the device.
- Consequence: after a restore the local server has no accounts, so it prints a new owner setup code (`owner-setup.txt`); existing community accounts and per-user subscriptions/workspaces must be re-created, and restored rows keyed by old user ids are orphaned. Provider connections must be reconnected.

Restore drill (run before relying on backups; the automated case is `tests/backup-local.test.mjs`):

1. Export: `node scripts/backup-local.mjs export --data-dir .mochi --out backup.mochi-backup`. Record the printed table counts and excluded row counts.
2. Verify: `node scripts/backup-local.mjs verify backup.mochi-backup` (add `--passphrase-file`/env for encrypted archives) — expect `"status":"verified"`, matching counts, and no credential markers in the archive (`strings`/grep for known tokens returns nothing).
3. Negative check: truncate or flip a byte of a copy; `verify` must fail with a checksum/truncation error (or auth-tag failure for encrypted archives).
4. Restore into a fresh directory: `node scripts/backup-local.mjs restore backup.mochi-backup --data-dir drill-data`. Expect `"status":"restored"`, the manifest row counts and `previousDatabase: null`.
5. Start the runtime on `drill-data` (`MOCHI_DATA_DIR=drill-data npm start`), confirm a new owner setup code, sign in, and confirm the forum list shows the restored threads/replies. Restore the same archive again to confirm idempotency.
6. Record date, archive size, row counts and who ran the drill. Keep at least one verified archive off the machine that serves the database.

Hosted D1 communities are backed up with the platform's D1 tooling (export/Time Travel) plus the same rules: exclude credential tables, verify an integrity check and row counts, and restore into a staging database before replacing production.
