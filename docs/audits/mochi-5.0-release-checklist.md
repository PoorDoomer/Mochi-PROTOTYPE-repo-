# Mochi 5.0 Release & Deployment Checklist

Date created: 2026-12-22  
Source baseline: `main` at `a1b6c1b` / version `4.0.4`  
Companion audit: [`mochi-5.0-readiness-audit.md`](./mochi-5.0-readiness-audit.md)

> **Execution status (2026-12-23): RELEASED & DEPLOYED.** Mochi 5.0.0 shipped from commit `9c1e192`: Verify run #70 passed, release run #7 published `android-v5.0.0` (signed APK/AAB) and `desktop-v5.0.0` (unsigned Windows/Linux), and production deploy run #14 succeeded with live `/api/health` at `5.0.0`. See [`mochi-5.0-verification.md`](./mochi-5.0-verification.md) for evidence and documented deferred items (Windows/macOS signing, iOS device validation, hosted SMTP/2FA flows, manual screen-reader audit, advanced 5.5 reader work). The checklist below remains the reusable release template/record.

How to use this list:
- Every **P0 / Release Gate** item must be checked before publishing 5.0.
- P1 items are required 5.0 scope unless explicitly moved to `5.0.x` with a written decision and user-facing note.
- Check off only when the evidence/command output exists; do not check items based on assumptions.
- Preserve concurrent local work; never commit `.mochi/`, `.env`, credentials, keys, signing material, or private runbooks.
- Keep private deployment/runbook files outside git history.

---

## 0. Kickoff and scope control

- [ ] Freeze new feature work except the already-started player/reader overhaul.
- [ ] Record the 5.0 scope: P0 must-ship items + accepted P1 items + explicitly deferred items.
- [ ] Create a release branch/worktree (`release/5.0`) or agreed PR sequence without discarding uncommitted WIP.
- [ ] Snapshot current production state: production DB backup, current deployed commit, current release tags/assets, current DNS/TLS/backup state.
- [ ] Confirm production rollback target is the deployed `4.0.4` release and its backup/restore procedure.
- [ ] Confirm release owners for: web/API, Android, desktop, iOS, security/ops, content/sources, docs/legal.
- [ ] Confirm the 5.0 version plan up front:
  - [ ] root `package.json` + `package-lock.json` → `5.0.0`
  - [ ] `desktop/package.json` + `desktop/package-lock.json` → `5.0.0`
  - [ ] Android `versionName "5.0.0"` + `versionCode` > 10 (expected `11`)
  - [ ] iOS `MARKETING_VERSION 5.0.0` + incremented `CURRENT_PROJECT_VERSION` (currently `4.0.2` / `8`)
  - [ ] runtime health/version, OpenAPI info version, shell/footer version all read or match `5.0.0`
- [ ] Document the Android signing plan: production-signed APK/AAB must replace debug APK as the 5.0 release artifact (currently `android-v4.0.4-test` is debug-signed).

---

## 1. P0 — Green baseline and security gates

### 1.1 Dependency + supply-chain security

- [ ] Fix `GHSA-rwwr-mcmf-whxp` (`plist < 5.0.1`) across `electron-builder` and `@capacitor/cli` chains using a patched/overridden `plist >= 5.0.1` or compatible pinned toolchain.
- [ ] Re-run Android sync/build (`npx cap sync android`) after the fix; verify no native config regression.
- [ ] Re-run Electron Linux/Windows packaging after the fix; verify no installer/asar regression.
- [ ] `npm audit --audit-level=moderate` exits 0 with no high/critical findings.
- [ ] Add a dependency-review/Dependabot policy: grouped updates, lockfile review, and time-boxed exception process.
- [ ] Confirm tracked secret scan still has no common secret patterns; verify `git status` has no `.mochi`, `.env`, database, keystore, or private runbook staged.

### 1.2 Restore green CI on `main`

- [ ] Fix the failing Verify workflow from run #63 / `a1b6c1b`:
  - [ ] `web-and-server`: dependency audit passes
  - [ ] `journeys (desktop)`: all tests pass (was 7 failed / 113 passed / 3 skipped)
  - [ ] `journeys (mobile)`: all tests pass (was 7 failed / 111 passed / 5 skipped)
  - [ ] `journeys (experience)` across narrow-mobile/tablet/large-desktop/Firefox/WebKit: all pass (was 11 failed / 124 passed)
  - [ ] `journeys (player)`: remains green
- [ ] Triage each failure as product regression vs stale test; specifically fix:
  - [ ] `product.spec.ts` exact manga-result count expectation after new manga sources
  - [ ] `i18n.spec.ts` RTL assertions that assume a 1440 px viewport on mobile projects
  - [ ] offline/reload/workspace/PDF/addon/comment test failures
  - [ ] WebKit navigation/scroll race failures
- [ ] Do not mask failures with retries or weakened assertions.
- [ ] Update playwright configs/projects if needed so viewport-dependent assertions run only where valid, with equivalent mobile RTL coverage.
- [ ] Make GitHub Verify workflow mandatory on PRs and `main`.

### 1.3 Release gating

- [ ] Update `.github/workflows/release.yml` so publishing requires verification success (reusable workflow or explicit needs on typecheck/tests/build/audit/browser suites).
- [ ] Include `npm audit --audit-level=moderate` in the release gate.
- [ ] Ensure release notes/artifacts include the source commit SHA and checksums.
- [ ] Decide whether the release workflow publishes signed Android artifacts or only stages them for the signed workflow; production 5.0 assets must be signed and verified.
- [ ] Test the release workflow end-to-end with `dry_run: true` before publishing.
- [ ] Verify macOS job remains opt-in until signing/notarization/device validation is complete.

### 1.4 Merge and verify the uncommitted player/reader overhaul

- [ ] Inventory all 56 working-tree entries (26 modified, 30 untracked) and map each to a logical commit:
  - [ ] `packages/player-core` + `src/player-core`
  - [ ] subtitle/shader/audio modules and tests
  - [ ] `VideoPlayer.tsx`, `PlayerOptions.tsx`, `Reader.tsx`, styles
  - [ ] `server/native/media.mjs`, `torrent.mjs`, native subtitle routes
  - [ ] `desktop/mpv.mjs`, `desktop/main.mjs`, `desktop/preload.cjs`
  - [ ] `native/stream` engine changes + Go tests
  - [ ] Android manifest/player/plugin/PiP/gesture changes
  - [ ] audit docs, benchmarks, gate scripts
- [ ] Resolve any package.json/lockfile/script drift from WIP (`gate:player`, `benchmark:player:sota`, `ip` ordering, etc.).
- [ ] Run and pass on the integrated branch:
  - [ ] `npm run typecheck`
  - [ ] `npm test` (target: all unit suites green; currently WIP local 302/305 with 3 skips)
  - [ ] `npm run gate:player`
  - [ ] `npm run gate:reader`
  - [ ] `npm run test:player` (Chromium/Firefox/WebKit as configured)
  - [ ] targeted reader parity/GPU E2E
  - [ ] Go stream engine tests/vet (`npm run test:stream` / `go test ./...` as environment allows)
  - [ ] Android compile/instrumented tests
  - [ ] desktop packaged/media tests
- [ ] Review the WIP player security surfaces: mpv IPC, external subtitle URL validation, shader canvas/origin rules, torrent stats endpoint capabilities, Android intent/URI handling.
- [ ] Keep WIP audit/gate files out of release claims until their gates are run on committed code.

---

## 2. P0 — Accounts, privacy, backups, and operations

### 2.1 Account lifecycle

- [ ] Password reset / forgot-password flow with expiring single-use tokens.
- [ ] Change-password flow (invalidate other sessions).
- [ ] Email verification with resend/rate limits.
- [ ] Transactional email/SMTP configured and tested (deliverability, bounce handling, secret storage outside git).
- [ ] MFA/2FA or passkeys/WebAuthn, with recovery codes and operator docs.
- [ ] Active-session list and remote revoke.
- [ ] Account deletion flow with clear content attribution/anonymization policy and confirmation.
- [ ] Full data export (workspace, library, annotations, history, account data).
- [ ] Durable/distributed rate limiting for login, registration, reset, pairing, comments, reports; in-memory local limits must not be the only protection.
- [ ] Admin/moderation audit log (who/when/what/reason).
- [ ] Hosted identity-service parity verified (private service, not committed here).

### 2.2 Privacy and legal pages

- [ ] Configure production `MOCHI_SITE_NAME`, operator, contact email, abuse email, privacy URL, terms URL.
- [ ] Publish real privacy policy and terms for the hosted instance.
- [ ] Document retention/deletion for accounts, sessions, reports, deleted posts, rate-limit rows, and backups.
- [ ] Confirm data-export/deletion promises match actual implementation.

### 2.3 Backups and restore

- [ ] Add authenticated encryption option for local/server backup exports (passphrase or key-wrapped).
- [ ] Automate encrypted offsite backups on a schedule.
- [ ] Add backup failure alerting and retention policy (multiple generations).
- [ ] Run a full restore drill into a clean environment: SQLite integrity, workspace restore, vault-key handling, app/forum smoke.
- [ ] Document who can restore and the RTO/RPO expectations.
- [ ] Test backup/restore across the 5.0 upgrade (4.0.x backup → 5.0 restore and 5.0 backup → 5.0 restore).

### 2.4 Monitoring and incident readiness

- [ ] Ship structured logs to a retained sink; verify redaction in production.
- [ ] Add error tracking (PII-scrubbed) and uptime/readiness alerting.
- [ ] Alert on backup failures, disk/database quota, elevated 5xx, auth abuse, and source-health regressions.
- [ ] Add staging environment + canary/rollback path; test deployment failure rollback.
- [ ] Verify `/api/health` and `/api/health/ready` report consistent `5.0.0` version and DB readiness.
- [ ] Document incident contacts, severity levels, rollback trigger thresholds, and post-incident review process.

---

## 3. P1 — Product and engineering work for 5.0

### 3.1 Localization and RTL

- [ ] Extract remaining hardcoded UI strings into the translation dictionaries:
  - [ ] `src/main.tsx` reader/app notices
  - [ ] `Admin.tsx`, `Community.tsx`, `Accounts.tsx`, `MediaComments.tsx`
  - [ ] `MangaReader.tsx`, `Reader.tsx`, `PlayerOptions.tsx`/`VideoPlayer.tsx`
  - [ ] placeholders, aria-labels, validation/error/toast messages, empty states
- [ ] Add a localization CI check for missing keys and raw visible strings in JSX.
- [ ] Native-speaker review of French, Spanish, Arabic, Russian translations.
- [ ] Use `Intl` formatting for dates, numbers, relative time, and plurals.
- [ ] Full Arabic RTL audit across shell, drawer, dialogs, reader, player, forms, tables, tooltips, mixed-direction titles.
- [ ] Confirm font coverage for Arabic/Cyrillic; define CJK plan if adding languages.
- [ ] Fix i18n/RTL browser tests to use viewport-appropriate bounds and test keyboard/focus behavior.

### 3.2 Accessibility

- [ ] Manual WCAG 2.2 AA audit:
  - [ ] keyboard-only journeys (shell, search, reader, player, dialogs, auth, admin)
  - [ ] screen-reader testing (NVDA, VoiceOver, TalkBack) on key journeys
  - [ ] focus trap/restore and visible focus in all overlays
  - [ ] 200% and 400% zoom / reflow
  - [ ] contrast across all four themes
  - [ ] reduced-motion for intro, reader, player, shaders, transitions
  - [ ] touch target sizes and mobile safe areas
  - [ ] captions/transcripts and live-region announcements
- [ ] Add axe/accessibility coverage for new 5.0 surfaces (player controls/subtitles/shader settings, account forms, admin, community pagination).

### 3.3 Performance and payload budgets

- [ ] Set bundle/performance budgets in CI:
  - baseline reference: main JS ~544 KB raw / 163 KB gzip; CSS ~245 KB raw; PDF worker 1.26 MB; HLS/Shaka lazy chunks
  - Worker bundle ~23.2 MB uncompressed (embedded assets)
- [ ] Trim first-run SW precache: currently 129 entries including PDF worker, demo covers, and book texts; lazy-cache non-critical assets.
- [ ] Reduce embedded Worker payload: exclude source ZIP (7.7 MB), Swagger UI bundle, and non-critical assets from runtime embedding where possible.
- [ ] Split CSS by route/surface and lazy-load heavy styles/features.
- [ ] Add Lighthouse/Core Web Vitals or equivalent smoke checks on key routes at mobile and desktop profiles.
- [ ] Measure real mid-range Android/iOS/desktop cold start, scroll/reader/player memory, and offline-ready load time.
- [ ] Verify quota/persistence UX and warnings on low-storage devices.

### 3.4 Sync, privacy, and data ownership

- [ ] Document cloud sync trust model clearly (server-readable metadata, no media upload).
- [ ] Add optional client-side encryption for workspace sync and/or portable backups.
- [ ] Decide and implement sync behavior for device-local history visits and personal ratings.
- [ ] Handle 900 KB snapshot ceiling with clear UX or compression/chunking; test large-library conflicts.
- [ ] Test snapshot schema migration from 4.0.x to 5.0 and conflict/409 review flows.
- [ ] Verify cross-store localStorage/IndexedDB failure recovery messaging and diagnostics.

### 3.5 Community and moderation scale

- [ ] Add cursor/offset pagination for thread replies and long comment rooms (current full-thread query returns all replies).
- [ ] Paginate/search thread listings and admin lists with bounded pages.
- [ ] Add moderator edit/soft-delete/audit trail, report queue workflow, and moderator role/permission checks.
- [ ] Add spam/flood controls, rate-limit tiers, and notification/subscription digest or clear delivery expectations.
- [ ] Load-test concurrent posts/replies/votes/reports and verify SQLite/D1 behavior.
- [ ] Update privacy/community guidelines and moderation escalation docs.

### 3.6 Sources, health, and legal compliance

- [ ] Schedule live source-health probes and store trend history; surface status/alerts and feature flags/kill switches.
- [ ] Add backoff/circuit-breaker/caching per source; ensure one broken source cannot break unrelated search/edition flows.
- [ ] Document ToS/robots/rate-limit/reference notes per adapter; add takedown/abuse process.
- [ ] Audit bundled artwork rights: covers are third-party catalog art (not MIT-licensed); decide keep/replace/attribution for distribution.
- [ ] Audit generated art, fonts, FFmpeg LGPL source/notice packaging, Go modules, and dependency notices.
- [ ] Confirm `mochi-source.zip` excludes runtime data/credentials/binaries and includes required licenses/notices.

### 3.7 Reader and Book polish

- [ ] Complete the pending deep Book-section audit (Kafka on the Shore/source selection/reading UX) and fix findings.
- [ ] PDF annotation editing/highlight export parity (current reader has text/search/links/portals; confirm scope).
- [ ] OCR integration (currently Mokuro-compatible protocol/parser only; decide whether 5.0 ships a model).
- [ ] TTS voice/offline quality and read-aloud accessibility review.
- [ ] Cross-library full-text search and annotation/bookmark sync decision.
- [ ] Real-device/format validation: large EPUB/PDF/CBZ, vertical CJK/ruby, corrupted/encrypted files, low memory, quota exhaustion.
- [ ] Verify unsupported-boundary messaging: ZIP64/multi-volume streaming, Asura tiled pages, Kindle DRM, external Anna’s Archive/Z-Library.

### 3.8 Player 5.0 completion

- [ ] Complete or explicitly defer the gaps documented in `player-sota-implementation.md`:
  - [ ] multi-swarm racing / dead-torrent failover and warm engine across different infoHashes
  - [ ] persistent split video/audio MSE buffers + keyframe cache
  - [ ] direct-play bypass for browser-native MP4/WebM
  - [ ] single-pass probe and keyframe thumbnail previews
  - [ ] background next-episode pre-warm / in-player episode drawer
  - [ ] full ASS/SSA typesetting (JASSUB/libass), embedded font attachments
  - [ ] Bluetooth A/V offset, mono/stereo clarity, Android Media3 AudioProcessor parity
  - [ ] Android Media3 FFmpeg extension/libass, MediaSession/TV D-pad, orientation/screen lock, in-player Up Next/Skip Intro
  - [ ] iOS capable player integration or explicit unsupported/experimental labeling
- [ ] Add regression tests and security review for every new player path.
- [ ] Validate packaged Electron playback (Linux/Windows) and Android native playback with real fixtures.

### 3.9 Documentation, API, and version truth

- [ ] Update README: current release/version, production web URL, current download links, test counts, bundled source list.
- [ ] Update `docs/android.md`, `docs/desktop.md`, `docs/releases.md`, `docs/testing.md`, `docs/deployment.md`.
- [ ] Update `FEATURES.md` (still “Mochi 3”) and `VERIFICATION.md` (old baseline/counts).
- [ ] Reconcile `docs/roadmap.md` statuses with actual implementations/evidence.
- [ ] Bring OpenAPI current: 40 documented paths vs ~53 route literals; document connections/sync/trackers, source-health, public books, papers DOI/OPDS, native media/torrent, identity auth, health/readiness.
- [ ] Make `index.html` canonical/OG/Twitter URLs configurable from `MOCHI_PUBLIC_ORIGIN` instead of hardcoding `mochi.bnadm.com`.
- [ ] Unify version strings everywhere: package/desktop/Android/iOS/runtime health/OpenAPI/shell.
- [ ] Document required reverse-proxy headers (HSTS, Permissions-Policy, CSP, etc.) for self-hosters.

### 3.10 Code quality and maintainability

- [ ] Split monoliths before/with 5.0 where practical:
  - [ ] `MangaReader.tsx` (~3.3k lines)
  - [ ] `Reader.tsx` (~2.4k lines)
  - [ ] `VideoPlayer.tsx` (~2k lines with WIP)
  - [ ] `EpubBook.tsx` / `PdfBook.tsx` (~1.4k each)
  - [ ] CSS files (~15k lines total across `styles.css`, `reader.css`, `studio.css`)
  - [ ] `server/manga-world.mjs` (~2.7k), `server/manga.mjs` (~1.8k), `server/native/subtitles.mjs` (~1.1k)
- [ ] Add `npm run lint` (ESLint or equivalent) + Prettier check to Verify; add static typing/JSDoc checking for server `.mjs` contracts where feasible.
- [ ] Add dependency modernization plan (React 19.3, Electron 45, Capacitor 9, Vite 8, TypeScript 7, Playwright 1.66, PDF.js 6.5, etc.) in isolated PRs after security hotfixes.
- [ ] Remove dead assets/code and ensure generated artifacts stay out of source control.

---

## 4. Native builds, signing, and platform QA

### 4.1 Android

- [ ] Configure signing secrets outside git: `MOCHI_KEYSTORE_B64`, `MOCHI_KEY_ALIAS`, `MOCHI_STORE_PASSWORD`, `MOCHI_KEY_PASSWORD`.
- [ ] Run `.github/workflows/sign-android.yml` on `main`; verify signed APK + AAB with `apksigner` and `jarsigner`.
- [ ] Update release workflow/assets so 5.0 production download is signed (not debug).
- [ ] Verify backup of keystore/passwords with authorized owners.
- [ ] Test installing/upgrading from 4.0.4 test/signed continuity on physical devices.
- [ ] Physical-device checks: launch animation/icons/splash, offline downloads, login/pairing, reader, native torrent playback, external/embedded subtitles, PiP, gestures, resume/background, RTL.
- [ ] Run Android instrumented tests/emulator where available and record device matrix.

### 4.2 Desktop (Windows/Linux/macOS)

- [ ] Build Linux AppImage and smoke test on clean Linux environment (FUSE/AppImage extract path).
- [ ] Build Windows installer and smoke test on clean Windows 10/11 VM.
- [ ] Configure/verify Windows Authenticode signing and timestamping.
- [ ] Configure/verify macOS Developer ID signing + notarization if macOS ships (otherwise keep macOS explicitly optional/preview).
- [ ] Test packaged desktop: install/update, local SQLite, shared forum pairing/login, mpv/VLC external launch, native torrent/media playback, subtitles, offline, auto-update metadata.
- [ ] Verify `scripts/prepare-native.mjs` packaging includes all shared `.mjs` and `mpv.mjs`; no missing-module startup failure.

### 4.3 iOS

- [ ] Decide 5.0 iOS status: supported release or explicitly experimental/unsupported.
- [ ] If supported: replace/augment AVPlayer with capable player for MKV/AC-3/DTS/ASS; update marketing/build version; build/sign in Xcode; TestFlight/device test.
- [ ] If not supported: remove stale store claims, update README/docs/About, and keep iOS build check as non-release artifact.

---

## 5. Full QA verification matrix (run on release commit)

### 5.1 Automated gates

- [ ] `npm ci` from clean checkout.
- [ ] `npm run typecheck`
- [ ] `npm test` (0 fail; all skips documented)
- [ ] `npm run test:coverage`
- [ ] `npm run build`
- [ ] `node scripts/verify-studio.mjs`
- [ ] `npm audit --audit-level=moderate`
- [ ] `npm run gate:reader`
- [ ] `npm run gate:player` (after WIP merge; if script is part of 5.0)
- [ ] `npm run benchmark:compare` (record numbers; no unexplained regression)
- [ ] `npm run addon:probe`
- [ ] `npm run source:health` (offline fixture; run live probe separately and record)
- [ ] `npm run soak:sessions` / `npm run soak:reading`
- [ ] `npm run test:e2e:deterministic -- --project=desktop`
- [ ] `npm run test:e2e:deterministic -- --project=mobile`
- [ ] `npm run test:e2e:experience -- --project=narrow-mobile --project=tablet --project=large-desktop --project=firefox --project=webkit`
- [ ] `npm run test:player`
- [ ] `npm run test:stream` and Go tests/vet in CI
- [ ] `npm run db:generate` produces no unintended migration
- [ ] Desktop packaged tests (`npm run test:desktop` + media tests with display/Xvfb)
- [ ] Android build + instrumented tests + signed artifact verification
- [ ] iOS build if in scope

### 5.2 Manual/browser matrix

- [ ] Browsers: Chromium desktop+mobile, Firefox desktop, WebKit mobile.
- [ ] Viewports: 320, 390, 768, 1440, 1920 px.
- [ ] Themes: all four themes, light/dark, contrast.
- [ ] Languages: English, French, Spanish, Arabic (RTL), Russian; long translations and mixed direction.
- [ ] Journeys: guest browse/search → details → manga reader → chapter end → comments; book import/EPUB/PDF/CBZ; library/history/ratings/delete; sync conflict/merge/restore; addons/OPDS/trackers; player audio/subtitles/quality/next episode; offline reload/quota; auth login/register/reset/2FA/logout; admin moderation/reports; settings/appearance/backup/export.
- [ ] Upgrade tests from 4.0.4: local workspace/OPFS/IndexedDB, Service Worker cache update, desktop userData, Android install update.
- [ ] Failure-path tests: offline, provider 5xx/timeout, expired URLs, missing files, corrupted EPUB/PDF/ZIP, quota full, aborted search/download/sync.

### 5.3 Security verification

- [ ] Re-run security regression tests (SSRF/redirects/private addresses, body limits, archive limits, EPUB sandbox, credential encryption, CAS sync, auth/admin authorization, pairing).
- [ ] Verify production headers: CSP, XFO/frame-ancestors, nosniff, Referrer-Policy, HSTS, Permissions-Policy.
- [ ] Verify CORS/origin checks, cookies (`HttpOnly`/`SameSite`/Secure), session expiry/revocation.
- [ ] Verify rate-limit behavior across restart/multiple workers where applicable.
- [ ] Dependency and container/toolchain audit; secret scan; source archive scrub check.

---

## 6. Release preparation

- [ ] Bump versions in one release-prep PR:
  - [ ] root + desktop + lockfiles `5.0.0`
  - [ ] Android `versionName 5.0.0`, `versionCode 11`
  - [ ] iOS version/build if in scope
  - [ ] runtime health/OpenAPI/shell version alignment
- [ ] Update `CHANGELOG.md` or release notes with highlights, breaking changes, migration notes, signing/install instructions, known limitations.
- [ ] Update README/download links/docs/screenshots/roadmap/verification report; remove stale 4.0.2/old-host links.
- [ ] Confirm license/third-party notices/source ZIP include everything required and exclude private data.
- [ ] Confirm working tree has no unintended changes; stage/commit only release files; preserve unrelated WIP separately.
- [ ] Run `git status` and verify `.mochi`, `.env`, credentials, keys, private runbook, build outputs are untracked/ignored.
- [ ] Push release commit to `main`; wait for full Verify workflow to pass.
- [ ] Run README/docs link check; verify no localhost/private IP/dead links in public docs.
- [ ] Prepare production DB backup + config snapshot before deployment.
- [ ] Prepare rollback bundle: previous deploy commit, previous release assets, DB backup, restore steps.
- [ ] Confirm GitHub environments/secrets (`production`, signing secrets) and protection rules.

---

## 7. Publish 5.0 artifacts

- [ ] Dry-run release workflow on the release commit (`dry_run: true`, appropriate suffix) and inspect all artifacts.
- [ ] Run release workflow for `5.0.0`:
  - [ ] tag names expected: `android-v5.0.0`, `desktop-v5.0.0` (or agreed suffix)
  - [ ] `prerelease: false` only after signing/verification; otherwise keep test prerelease clearly labeled
  - [ ] `include_macos` only if macOS signed/notarized/tested
- [ ] Verify published assets:
  - [ ] signed Android APK + AAB + checksum
  - [ ] Windows installer + checksum (signed if shipping production)
  - [ ] Linux AppImage + checksum
  - [ ] macOS dmg only if signed/verified
- [ ] Download each asset from the public release URL and verify SHA-256 matches published checksum.
- [ ] Verify Android `versionCode`/`versionName`, application label/icon/splash/intro, embedded public origin.
- [ ] Verify desktop installer version and packaged resources include shared modules/mpv/native stream.
- [ ] Verify release notes list commit SHA and known limitations.

---

## 8. Deploy web / API / identity

- [ ] Merge/confirm release commit is on `main` and Verify is green.
- [ ] Deploy production via manual confirmation workflow (`workflow_dispatch`, `ref` = release commit, `confirm=deploy`).
- [ ] If external identity service changed, deploy/verify it first or in compatible order; keep its config/keys out of git.
- [ ] Run production health checks:
  - [ ] `https://mochi.bnadm.com/api/health` returns version `5.0.0`
  - [ ] `https://mochi.bnadm.com/api/health/ready` returns DB ok
  - [ ] identity `/health` ok
  - [ ] TLS/HSTS/CSP/Permissions-Policy headers present
- [ ] Run production smoke tests as guest and signed-in owner/test account:
  - [ ] home/discover/search/manga source
  - [ ] manga reader page load/next chapter/resume
  - [ ] import/read EPUB/PDF/CBZ
  - [ ] download/offline reload
  - [ ] community post/reply/report/moderation (test account)
  - [ ] login/logout/pairing/reset/2FA if shipped
  - [ ] sync push/pull/conflict UI
  - [ ] backup export + restore check
  - [ ] API docs/OpenAPI version/status
  - [ ] Service Worker update/cache invalidation and hard reload
- [ ] Check server logs/error rate after deploy; watch for at least 24–72 hours.
- [ ] Verify production backup ran successfully after deploy and test restore path remains valid.

---

## 9. Post-release verification and rollback

- [ ] Announce release with assets, checksums, signing status, upgrade notes, and known limitations.
- [ ] Monitor crash/error reports, uptime alerts, source health, auth failures, and forum abuse reports.
- [ ] Verify at least one fresh install and one upgrade install on each supported platform.
- [ ] Verify old 4.0.x clients remain compatible with server/API or record forced-upgrade notice.
- [ ] Rollback triggers documented (e.g., health failures, auth outage, data loss risk, security issue, crash spike).
- [ ] Rollback procedure tested:
  - [ ] deploy previous known-good VPS ref via deploy workflow
  - [ ] restore DB backup if migration/data issue
  - [ ] revert/unpublish GitHub release or mark prerelease/withdrawn
  - [ ] notify users and preserve incident notes
- [ ] After 5.0.x stabilization, close remaining P2/roadmap items in 5.1 milestone.

---

## 10. Final go/no-go sign-off

- [ ] Engineering: all P0 + committed P1 scope checked, CI green on release commit.
- [ ] Security: audit green, security review + headers + auth/rate-limit checks passed.
- [ ] QA: browser matrix, native devices, upgrade tests, offline/restore tests passed.
- [ ] Release: signed artifacts, checksums, version strings, release notes verified.
- [ ] Operations: backups, monitoring, rollback plan, and incident contacts ready.
- [ ] Product: accepted deferred list and user-facing known limitations documented.
- [ ] Go decision recorded with date, commit SHA, version, and responsible owners.
