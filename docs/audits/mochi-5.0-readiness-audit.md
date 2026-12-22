# Mochi 5.0 Readiness Audit & Implementation Checklist

Date: 2026-12-22  
Audited baseline: `main` at `a1b6c1b` (version `4.0.4`)  
Audit type: Internal engineering review, clean-checkout verification, CI evidence, live smoke check, and working-tree WIP inventory. This is not an independent security certification.

## 1. Executive summary

Mochi has a strong 4.x foundation: a unified reader engine, offline OPFS storage, a substantial security model, a broad source/addon architecture, release automation, and a deep test suite. It is **not yet 5.0-ready** because the shipped baseline has known release-gate failures and unfinished work:

1. `main` verification is red: `npm audit` reports 11 high-severity advisories, and 25 deterministic browser tests fail across desktop, mobile, and the experience matrix.
2. The release workflow can publish while verification is red; it does not gate on tests or `npm audit`.
3. The player/reader overhaul in the local working tree is large and mostly uncommitted (56 working-tree entries), so it is not in the 4.0.4 APK or desktop build.
4. Android is still debug-signed, desktop packages are unsigned, and iOS playback has major codec/container limitations.
5. Account lifecycle, encrypted backups, observability, localization completeness, and documentation accuracy need work before a 5.0 launch.

### Verification snapshot

| Check | Result | Evidence / boundary |
| --- | --- | --- |
| Clean `main` unit/integration tests | **272 tests — 265 pass, 7 skipped, 0 fail** | Clean checkout of `a1b6c1b`, Node 26 local; skipped tests are environment/native-binary/live opt-ins |
| Clean `main` typecheck | **Pass** | `npm run typecheck` |
| Clean `main` production build | **Pass** | 139 embedded assets; client `dist` 17.0 MB; Worker `dist/server/index.js` 23.2 MB |
| Instrumented Node coverage | **81.08% lines / 72.07% branches / 81.43% functions** | Node instrumented modules only; does not include React UI or native code |
| `npm audit --audit-level=moderate` | **FAIL — 11 high, 0 critical** | `plist < 5.0.1` advisory (`GHSA-rwwr-mcmf-whxp`) through `electron-builder` and `@capacitor/cli` dependency chains |
| GitHub Verify run #63 (`a1b6c1b`) | **FAIL** | `web-and-server` fails audit; `desktop` 7 failed / 113 passed / 3 skipped; `mobile` 7 failed / 111 passed / 5 skipped; `experience` 11 failed / 124 passed; `player` passed |
| GitHub Release run #3 | **Success** | Published `android-v4.0.4-test` APK and `desktop-v4.0.4-test` Windows/Linux assets; Android is debug-signed, desktop unsigned |
| Live smoke check | **Healthy** | `/api/health`, `/api/health/ready`, and identity `/health` return 200; HSTS, CSP, Permissions-Policy, X-Frame-Options present at the edge |
| Secret scan of tracked text | **No common secret patterns found** | Only `.env.example` is a tracked environment file; runtime directories remain ignored |
| Working tree WIP | **56 entries (26 modified, 30 untracked)** | Player/reader/Android/desktop/Go/native tests and audit docs; local `npm test` 305 tests / 302 pass / 3 skipped, typecheck pass; not committed or released |
| Cleanup note | Temporary audit checkout | `C:\Users\hamzaELFAKIR\AppData\Local\Temp\opencode\mochi-audit-head` is scratch only |

### Readiness scorecard

| Area | Score /10 | Assessment |
| --- | ---: | --- |
| Product & UX breadth | 7.5 | Very broad feature set; polish and unfinished book/player paths remain |
| Architecture | 7.5 | Strong module boundaries; several very large UI/server files and server-side `.mjs` lacks static typing |
| Security controls | 7.5 | Solid origin/SSRF/archive/credential controls; dependency audit is red and account lifecycle is incomplete |
| Privacy & data ownership | 7 | Local-first design is good; cloud metadata is server-readable, backups are unencrypted, visits are device-local |
| Performance | 7.5 | Strong reader benchmarks; initial bundle, precache, and 23 MB Worker/embedded-asset payload need budgets |
| Accessibility | 7 | Automated axe checks exist; manual screen-reader/real-device WCAG 2.2 AA verification is still needed |
| Localization & RTL | 6 | Five languages and RTL shell exist; hundreds of UI strings remain hardcoded and tests are viewport-fragile |
| Native apps | 5.5 | Android branding and core player exist; signing, iOS codecs, physical-device coverage, and player parity remain |
| Testing & CI | 6 | Deep suite, but `main` is currently red and release is not gated on verification |
| Documentation, release & ops | 6 | Helpful docs exist but are stale; version identifiers disagree; backups/alerting are mostly manual or in-memory |

## 2. What is already strong

- Reader architecture and measurements: virtualized manga timeline, streaming CBZ, OPFS content-addressed storage, PDF text/search/links, EPUB CFI/TTS/vertical support, and committed benchmark/soak gates.
- Security engineering: strict URL/private-address policy, redirect rejection, bounded bodies, archive limits, sanitized EPUB sandbox, encrypted credential vault, compare-and-swap sync, backend authorization, and local auth rate limiting.
- Release automation: one-click Android/desktop workflow, version validation, checksums, and a manual production deploy workflow with health verification.
- Extensibility: HTTP-only manga addon SDK, Stremio addon support, OPDS, and no third-party executable code.
- Test foundation: 272 committed Node tests, deterministic Playwright suites, real Worker/SQLite paths, native engine tests, and documented benchmark boundaries.
- Public hygiene: MIT license, third-party notices, secret exclusions, and a clean secret-pattern scan of tracked text.

## 3. P0 — Blockers before a 5.0 release candidate

### 3.1 Dependency security and CI integrity

- [ ] **Fix the `plist` advisory chain.** `npm audit --audit-level=moderate` fails with 11 high findings. All trace to `plist < 5.0.1` (`GHSA-rwwr-mcmf-whxp`):
  - `@capacitor/cli` → `native-run` / `xcode` / `simple-plist` / `plist`
  - `electron-builder` → `app-builder-lib` / `@electron/osx-sign` / `@electron/universal` / `dmg-builder` → `plist`
  - Resolution path: use a patched/overridden `plist >= 5.0.1` or a compatible toolchain pin, then re-run Android sync and Electron Linux/Windows packaging to prove nothing broke. Do not accept an untested `npm audit fix --force` downgrade.
- [ ] **Restore a green Verify workflow on `main`.** At `a1b6c1b`, Verify run #63 failed:
  - `web-and-server`: `npm audit --audit-level=moderate` failed.
  - `journeys (desktop)`: 7 failed, 113 passed, 3 skipped.
  - `journeys (mobile)`: 7 failed, 111 passed, 5 skipped.
  - `journeys (experience)`: 11 failed, 124 passed across narrow-mobile/tablet/large-desktop/Firefox/WebKit.
  - Known failing areas include exact-result count after adding new manga sources (`product.spec.ts`), mobile i18n/RTL assertions hardcoded to a 1440 px desktop viewport, localStorage/offline reload cases, workspace addon/PDF/comment flows, and WebKit navigation race cases. Triage each as product bug vs stale test; do not mask with retries.
- [ ] **Gate release publication on verification.** `release.yml` currently validates manifests and builds artifacts, but does not run the Verify suites or dependency audit. Make the release jobs depend on a reusable verify/security job (typecheck, tests, build, audit, deterministic browser suites) before `publish-android`/`publish-desktop`.
- [ ] **Add a dependency review policy.** Require `npm audit --audit-level=high` (or `moderate`) plus Dependabot/Renovate grouping, lockfile review, and a documented exception process with expiry.

### 3.2 Uncommitted player/reader overhaul

- [ ] **Finish and merge the WIP in reviewable commits.** The working tree has 56 entries (26 modified tracked files, 30 untracked files/directories), including:
  - `packages/player-core/`, `src/player-core/`, `src/core/player/`, subtitle/shader overlays
  - `src/features/VideoPlayer.tsx` (+869 lines), `PlayerOptions.tsx`, `Reader.tsx`, `useDesktopMedia.ts`, styles
  - `server/native/media.mjs`, `server/native/torrent.mjs`, `desktop/mpv.mjs`, `desktop/main.mjs`, `desktop/preload.cjs`
  - `native/stream/engine/session.go` and stats tests
  - Android manifest/player/plugin changes (PiP, gestures, external subtitles, checkpoints)
  - New unit tests, E2E updates, `gate:player`, benchmark scripts, and player audit docs
- [ ] **Run every relevant gate on the integrated branch:** `npm test`, `npm run typecheck`, `npm run build`, `npm run gate:player`, `npm run gate:reader`, deterministic `test:player`, reader parity/GPU E2E, Go tests/vet for the stream engine, Android compile/instrumented tests, and desktop media tests. The local WIP unit suite passes (305 tests, 302 pass, 3 skipped), but browser/native device evidence is still incomplete.
- [ ] **Update desktop preparation/smoke checks** for the new `mpv.mjs` and shared modules (the 4.0.4 fix in `scripts/prepare-native.mjs` packaged all shared TS as `.mjs`; keep that coverage).
- [ ] **Do not ship WIP docs as proof.** `docs/audits/player-sota-implementation.md` explicitly lists unimplemented gaps; either implement them or keep them out of 5.0 claims.

### 3.3 Native signing and platform verification

- [ ] **Sign Android releases.** Configure repository/environment secrets `MOCHI_KEYSTORE_B64`, `MOCHI_KEY_ALIAS`, `MOCHI_STORE_PASSWORD`, `MOCHI_KEY_PASSWORD`; run `sign-android.yml` to produce `app-release.apk` and `app-release.aab`; verify with `apksigner`/`jarsigner`; preserve update-signing continuity for existing testers.
- [ ] **Verify physical Android devices** across Android 7/10/14+/16 (ARM64), including install/upgrade, offline reading, downloads, login/pairing, native torrent playback, PiP, subtitles, background/resume, and RTL.
- [ ] **Add Windows and macOS signing/notarization.** Windows installer is unsigned (SmartScreen warning); macOS dmg is optional/unverified and unsigned. Configure Authenticode + Apple Developer ID/notarization outside git, verify packaged installers on clean VMs.
- [ ] **Treat iOS as a release gate, not a build artifact.** `ios/` has no verified binary, iOS marketing version is stale (`4.0.2` vs `4.0.4`), and the AVPlayer-based plugin cannot play common MKV/AC-3/DTS/ASS releases. Either replace/integrate a capable player on macOS/Xcode or clearly mark iOS unsupported/experimental for 5.0.

### 3.4 Account lifecycle and trust

- [ ] **Add/verify complete account flows** in the local/hosted auth boundary:
  - password reset/forgot-password and change-password flows
  - email verification and transactional email delivery (SMTP/provider)
  - MFA/2FA or passkeys/WebAuthn; recovery codes
  - active-session list and remote revoke
  - account deletion and full data export (including posts/attribution policy)
- [ ] **Harden local auth operations.** `server/local/auth.mjs` has setup/register/login/logout only; rate limiting is in-process `Map` state and resets on restart. Add durable/distributed limits for hosted surfaces and an operator audit trail for admin/moderation actions.
- [ ] **Verify hosted identity-service parity** (registration, reset, deletion, 2FA, abuse controls) before advertising those features; keep private service configuration out of the public repo.
- [ ] **Document self-host reverse-proxy headers.** App `staticHeaders` includes CSP/XFO/Referrer-Policy/nosniff, but HSTS and Permissions-Policy currently rely on the live reverse proxy; put the required headers in public deployment docs and add a smoke script.

### 3.5 Backup, restore, and operations

- [ ] **Encrypt backups by default for off-device storage.** Local/server backup export is deliberately unencrypted and table/row-scrubbed; add passphrase or key-wrapped encryption with authenticated headers and key rotation notes.
- [ ] **Automate offsite backups + restore drills.** Schedule encrypted backups, verify checksums/integrity automatically, retain generations, alert on failure, and record periodic restore drills (including SQLite, workspace, and vault-key handling).
- [ ] **Move monitoring beyond in-memory counters.** Production monitoring is opt-in and per-process; add structured log shipping/retention, error tracking with PII scrubbing, uptime/readiness checks, alerting, and disk/DB/quota checks.
- [ ] **Add staging/canary/rollback procedure** with deployment smoke tests; keep the private VPS runbook excluded from git history.
- [ ] **Health/version truthfulness.** Live `/api/health` returns hardcoded service version `4.1` while package/Android version is `4.0.4`, OpenAPI is `4.0.0`, shell footer is `v4.0`, and iOS is `4.0.2`. Derive all runtime/API/iOS version strings from build metadata or one manifest.

## 4. P1 — Required 5.0 product and engineering work

### 4.1 Localization, RTL, and accessibility

- [ ] **Complete string extraction.** The four translation dictionaries contain roughly 626 entries each, but a scan found ~500 candidate raw UI strings. High-impact untranslated areas include `src/main.tsx` reader notices, `Admin.tsx`, `Community.tsx`, `MangaReader.tsx` options, `Reader.tsx`, `PlayerOptions.tsx`/`VideoPlayer.tsx`, `MediaComments.tsx`, `Accounts.tsx`, placeholders, aria-labels, and error text.
- [ ] **Add a localization CI check**: missing-key check across all languages, raw-string lint for JSX `placeholder`/`aria-label`/visible text, and a review checklist for interpolation/plurals. Use `Intl` for dates/numbers/relative time.
- [ ] **Independent language review** for French, Spanish, Arabic, and Russian; validate Arabic RTL in shell, drawers, dialogs, reader controls, player controls, forms, tables, tooltips, and mixed-direction titles. Verify fonts cover Arabic/Cyrillic and plan CJK support if added.
- [ ] **Fix brittle RTL/i18n tests** so they test the actual project viewport (the current test asserts desktop x=1130/1440 bounds even in the mobile project) and cover keyboard/escape/focus behavior.
- [ ] **Manual WCAG 2.2 AA audit**: screen reader (NVDA/VoiceOver/TalkBack), full keyboard journeys, focus trap/restore, 200%/400% zoom, reduced-motion for intro/reader/player/shaders, target sizes, contrast across all four themes, captions/transcripts, and error announcements. Automated axe scans are useful but not sufficient.
- [ ] **Accessibility CI coverage for new 5.0 surfaces** (player controls/subtitle overlay/shader settings, account lifecycle forms, admin tables, community pagination).

### 4.2 Performance, bundle size, and offline cache strategy

- [ ] **Set and enforce performance budgets.** Current clean build: main client JS 544 KB raw / 163 KB gzip, CSS 245 KB raw, PDF chunk 484 KB, HLS 595 KB, Shaka 583 KB, PDF worker 1.26 MB; client dist 17.0 MB, Worker `dist/server/index.js` 23.2 MB (base64-embedded assets).
- [ ] **Trim the first-run Service Worker precache.** The generated SW precaches 129 entries, including the 1.26 MB PDF worker, demo covers, and public-domain book texts. Precache only the app shell + critical icons/fonts; lazy-cache PDF worker, demo content, and covers on demand; measure first-load bytes/time on mid-range mobile and slow 4G.
- [ ] **Reduce Worker/deploy payload**: source ZIP (7.7 MB), Swagger UI bundle (1.6 MB), PDF worker, and all assets are embedded into the Worker bundle. Exclude source ZIP/Swagger from embedded runtime assets, serve them lazily or from artifacts, and verify hosting size/cold-start limits.
- [ ] **Split monolithic CSS** by route/surface (current source CSS is ~15k lines across `styles.css`, `reader.css`, `studio.css`, etc.) and add a CSS/JS size gate plus Lighthouse/Core Web Vitals measurements.
- [ ] **Keep benchmark claims scoped**: add real-device cold start, memory, long-session soak, and low-end Android/iOS measurements; distinguish synthetic benchmarks from user-perceived latency.
- [ ] **Offline quota UX**: keep `navigator.storage.persist()`/estimate visible, add clear quota warnings, cleanup/eviction guidance, and export-before-uninstall reminders.

### 4.3 Sync, privacy, and data ownership

- [ ] **Document the cloud sync trust model clearly**: server stores metadata snapshots (no media bytes) and can read library/annotations/preferences; add optional client-side end-to-end encryption for workspaces/annotations or explicit per-field privacy choices.
- [ ] **Close sync feature gaps**: device-local history visits (`mochi.history`) are not in the synced snapshot; decide whether visits/ratings should sync, keep tombstones consistent, and add migration/versioning for snapshot schema v2 → future.
- [ ] **Address limits and atomicity**: 900 KB workspace ceiling, whole-snapshot timestamp arbitration, and non-atomic localStorage/IndexedDB writes remain documented limitations. Add compression/chunking or clear UI limits, sync diagnostics, and conflict resolution tests for large libraries.
- [ ] **Encrypted portable backup/export**: optional passphrase-encrypted user backup for library/annotations/history/settings, with restore verification and clear warning that configured addon URLs may contain private keys.
- [ ] **Privacy/terms/contact defaults**: `About` supports operator/contact/privacy/terms env values, but defaults are blank; ship a private-config checklist for hosted deployments and never pretend an unconfigured instance has a policy.

### 4.4 Community, moderation, and scale

- [ ] **Paginate thread replies and comment rooms.** `GET /api/forum/:id` currently selects all replies for a thread (`ORDER BY created_at`) and returns them in one response. Add cursor/offset pagination, bounded pages, and UI loading for long threads.
- [ ] **Scale and abuse controls**: cursor pagination for thread lists, search/moderation queue for reports, edit/delete history or audit log, rate-limit tiers, spam/flood controls, moderator roles/permissions, notification/subscription digests, and load tests for concurrent writes.
- [ ] **Community UX**: clarify guest/read-only states, locked threads, report outcomes, and moderator identity/privacy; verify email/account requirements and moderation escalation paths.
- [ ] **Data retention/deletion**: define retention for reports, deleted posts, sessions, and rate-limit rows; document backup retention and GDPR/CCPA-style export/delete workflows.

### 4.5 Sources, reliability, and legal hygiene

- [ ] **Source health automation**: run live `source:health` probes on a schedule, store trend history, expose status in UI/operator alerts, and gate per-source enablement. The committed health fixture is a snapshot, not live monitoring.
- [ ] **Per-source isolation**: circuit breakers/timeouts/backoff/caching, feature flags/kill switches for broken hosts, bounded concurrency, and consistent error copy; avoid one source breaking exact-edition searches or unrelated UI tests.
- [ ] **Legal/ToS review for every adapter**: document source references/terms/robots/rate limits, keep request contracts independent, and add a process for takedown/abuse reports. Do not bundle copyrighted provider media.
- [ ] **Asset provenance**: bundled catalog cover images are third-party artwork (acknowledged in `THIRD_PARTY_NOTICES.md`, not licensed by MIT); decide whether 5.0 keeps, replaces, or clearly excludes them for redistributions. Audit generated illustration provenance, fonts, FFmpeg LGPL source/notice packaging, Go modules, and all runtime dependencies.
- [ ] **Open-source packaging**: verify `mochi-source.zip` excludes `.mochi`, `.env`, keys, databases and binaries; include complete license/notice files and a reproducible source-archive check.

### 4.6 Reader and Book polish

- [ ] **Complete the pending deep Book-section audit** (Kafka on the Shore/source selection/reading UX) with real fixtures and actionable fixes before 5.0.
- [ ] **Close documented reader gaps**: PDF annotation editing/highlight export parity (current PDF supports text layer/search/links/portals, not a full annotation editor), OCR integration (currently Mokuro-compatible protocol/parser, no bundled ML model), TTS voice/offline quality, cross-library full-text search, and sync of bookmarks/annotations across devices.
- [ ] **Real-device reader validation**: iOS Safari, Android Chrome, desktop browsers, large EPUB/PDF/CBZ files, vertical CJK/ruby, low-memory devices, corrupted/encrypted files, and quota exhaustion.
- [ ] **Document explicit boundaries** (ZIP64/multi-volume streaming unsupported, Asura tiled pages unsupported, DRM Kindle unsupported, Anna's Archive/Z-Library external-only) in UI/help and release notes so they are not mistaken for regressions.

### 4.7 Player 5.0 completion

- [ ] **Merge the WIP player stack** (see P0) and validate it in packaged Electron and Android.
- [ ] **Remaining engineering items explicitly listed in `player-sota-implementation.md`:**
  - multi-swarm racing / fast dead-torrent failover and persistent warm engine across different infoHashes
  - persistent split video/audio MSE SourceBuffers, keyframe cache, and direct-play bypass for browser-native MP4/WebM
  - single-pass extradata/keyframe probe and keyframe thumbnail previews
  - background next-episode pre-warm and in-player episode drawer
  - full ASS/SSA typesetting via JASSUB/libass, embedded font attachments, and subtitle style parity
  - Bluetooth A/V delay offset, mono/stereo clarity, and Android Media3 audio-processor parity
  - Android Media3 FFmpeg extension/libass, MediaSession/TV D-pad, orientation/screen lock, and in-player Up Next/Skip Intro
  - iOS player replacement (e.g. MPVKit/VLCKit class of integration) with real Xcode/device validation
- [ ] **Security review of new native surfaces**: mpv IPC validation, custom scheme/IPC capabilities, subtitle file parsing, external subtitle URLs, shader canvas cross-origin rules, and torrent stats endpoints.

### 4.8 Documentation, versioning, and API contract

- [ ] **Update README and docs**:
  - README still advertises Android `4.0.2`, old `chatgpt.site` URLs, old Windows download page, "200 passing unit tests", and seven bundled manga sources; current release is `4.0.4` with far more sources and 272 committed tests.
  - `docs/android.md`, `docs/desktop.md`, `docs/releases.md` reference stale 4.0.1/4.0.2 builds and old download hosts.
  - `FEATURES.md` is still titled "Mochi 3 expansion acceptance checklist"; `VERIFICATION.md` records an older baseline (30 tests, 63% coverage).
  - `docs/roadmap.md` marks many items "Proposed" that now have implementations/tests; reconcile status and evidence.
- [ ] **Fix version drift** with one source of truth: package/desktop `4.0.4`, Android versionName `4.0.4`/versionCode 10, iOS marketing `4.0.2`/build 8, health `4.1`, OpenAPI `4.0.0`, shell `v4.0` — all should agree or have an explicit compatibility scheme.
- [ ] **Bring OpenAPI current.** `server/openapi.mjs` lists 40 documented paths while source route literals include ~53 (missing/under-documented newer surfaces such as connections/sync/trackers, source-health, public books, papers DOI/OPDS, native media/torrent, identity auth). Generate or test the spec against route inventory.
- [ ] **Make canonical/social URLs self-host safe.** `index.html` hardcodes `https://mochi.bnadm.com/` and `social-card.png`; derive canonical/OG/twitter URLs from `MOCHI_PUBLIC_ORIGIN` at build time or clearly document rebranding for forks.
- [ ] **Update contributor/testing docs** with the new player gate, Android media tests, browser matrix, release gating and known warnings.

### 4.9 Code quality and maintainability

- [ ] **Break up monoliths**: `src/features/MangaReader.tsx` (~3.3k lines), `Reader.tsx` (~2.4k), `VideoPlayer.tsx` (~1.2k committed, ~2k with WIP), `EpubBook.tsx`/`PdfBook.tsx` (~1.4k each), `styles.css` (~6.4k), `reader.css` (~3k), `studio.css` (~2.3k), `server/manga-world.mjs` (~2.7k), `server/manga.mjs` (~1.8k), `server/native/subtitles.mjs` (~1.1k). Extract cohesive submodules/hooks/styles and document ownership.
- [ ] **Add static analysis**: ESLint (or equivalent) + Prettier check for TS/TSX/MJS; type-check shared/server contracts (JSDoc `checkJs` or gradual TypeScript); enforce no-unused/dependency boundaries; add `npm run lint` to Verify.
- [ ] **Dependency modernization plan**: upgrades available across react/react-dom 19.3, Electron 45, Capacitor 9, Vite 8, TypeScript 7, Playwright 1.66, pdfjs 6.5, hls 1.7.5, Drizzle patch, etc. Do them in isolated PRs with packaging/browser gates; avoid combining with 5.0 feature work.
- [ ] **Remove dead assets/code** after confirming references; keep bundle/precache lean and audit generated folders (`public/api-docs`, `public/mochi-source.zip`, `public/addon-starter.zip`, SDK zip) as build artifacts rather than source noise.

## 5. P2 — 5.x differentiators and follow-ups

- [ ] **Roadmap features still needing product polish**: trip packs with readiness proof, addon contract laboratory UI, paper citation trail UX, source continuity maps, durable anchors on revised editions, capability-scoped private connectors. Update `docs/roadmap.md` statuses only when UI + persisted behavior + E2E + evidence exist.
- [ ] **Additional interface languages** based on audience demand (e.g. Portuguese, German, Japanese, Korean, Chinese) with font/RTL/CJK layout validation and community translation workflow.
- [ ] **Smarter discovery and recommendations**: taste engine validation, explainable recommendations, cross-media shelves, and opt-in privacy-preserving personalization; keep local-first defaults.
- [ ] **Addon developer experience**: richer CLI probe stories, manifest schema validation in CI, signed/checksummed addon catalogs, and deprecation policy.
- [ ] **Accessibility and internationalization automation** at scale (visual regression of RTL/long strings, screen-reader smoke tests, contrast tokens).
- [ ] **Platform expansion** only after signing/device gates: Play Store/TestFlight readiness, desktop auto-update signing/pinning, package-manager distribution, Linux sandbox/permission docs.

## 6. 5.0 definition of done

- [ ] `main` Verify workflow 100% green on Node 24, including `npm audit --audit-level=moderate`, typecheck, unit/coverage, production build, deterministic desktop/mobile/experience/player suites in Chromium/Firefox/WebKit, and native tests.
- [ ] Release workflow requires Verify success and publishes only signed/verified artifacts with commit SHA, checksums, and upgrade notes.
- [ ] Android signed APK/AAB tested on physical devices; Windows/macOS signed/notarized and tested on clean machines; iOS either tested on device with a capable player or explicitly marked out of scope for 5.0.
- [ ] Upgrade path from 4.0.4 verified: browser/OPFS/IndexedDB data, workspace v2 backups, SQLite migrations, Android signing continuity, desktop userData, Service Worker cache rollover.
- [ ] Privacy/security review complete: threat model updated, no high/critical audit findings, account lifecycle + moderation audit trail + encrypted backups + restore drill + dependency review policy.
- [ ] Localization/RTL and WCAG 2.2 AA manual audits complete; all new 5.0 surfaces covered by automated browser/axe tests.
- [ ] Performance budgets met on real mid-range mobile/desktop, including cold start, first offline-ready load, reader/player soak, memory, and network throttling.
- [ ] Docs/release notes/README/OpenAPI/roadmap/verification are current, canonical URLs configurable, licenses/notices complete, and source archive clean.
- [ ] Public `/api/health` and build artifacts expose consistent version/provenance; rollback/restore procedure tested.

## 7. Suggested working order

1. **Week 1:** fix dependency advisory + restore Verify green + gate releases; triage 25 browser failures; unify versions.
2. **Week 2:** commit WIP player in logical changes and run all local/native gates; fix remaining P0 auth/backup/ops gaps; configure signing secrets and run signed Android build.
3. **Week 3:** localization extraction + RTL/accessibility pass; trim SW precache/Worker payload; docs/OpenAPI/roadmap truth pass.
4. **Week 4:** player/iOS/platform validation, community pagination/scale, privacy/E2EE backup design, real-device matrix.
5. **RC week:** full Verify + release workflow on clean `main`, physical-device testing, restore/rollback drill, final changelog and signed artifacts.
