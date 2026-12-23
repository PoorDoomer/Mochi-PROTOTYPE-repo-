# Mochi 5.0 Verification Report

Date: 2026-12-22  
Target version: `5.0.0` (Android `versionCode 11`, iOS marketing `5.0.0` / build `9`)  
Baseline: `main` `a1b6c1b` (4.0.4)  
Release branch: `release/5.0` (integrated all 5.0 workstreams)  
Status: **RELEASED & DEPLOYED — Mochi 5.0.0 shipped from `9c1e192`; GitHub Verify #70, Release #7 and Deploy #14 all passed; live production health reports version `5.0.0`.**

## 1. Verification summary

| Gate | Result | Evidence / notes |
| --- | --- | --- |
| `npm run typecheck` | **PASS** | No diagnostics after all merges. |
| `npm test` | **PASS — 333 tests: 330 passed, 3 skipped, 0 failed** | Includes player-core, auth lifecycle, encrypted backup, forum pagination, book sources, OPDS redirects, EPUB highlight, OpenAPI, build-config and i18n catalog tests. |
| `npm run test:coverage` | **PASS — 84.34% lines / 72.15% branches / 83.12% functions** | Node-instrumented modules only; React UI/native not included in denominator. |
| `npm audit --audit-level=moderate` | **PASS — 0 vulnerabilities** | `plist` 6.0.1 and `domutils` 4.1.2 overrides; verified Electron/Capacitor tooling imports. |
| `npm run build` | **PASS** | 139 embedded assets, 16.55 MB raw; Worker 22.50 MB; SW precache 76 entries / 2.85 MB (down from 129 / 6.51 MB). |
| `npm run verify:release` | **PASS** | Package/desktop/Android/iOS/runtime health/OpenAPI/shell versions aligned to 5.0.0; Android versionCode 11. |
| `node scripts/verify-studio.mjs` | **PASS** | 12 routes, 76 offline assets, 16 illustrations, 3 film stream listings, 66 API paths, matching source ZIP; no private files in archive. |
| `tests/openapi.test.mjs` | **PASS** | 60 required + 6 new local-auth/pagination paths = **66 documented paths**; OpenAPI 3.1.0, `info.version` 5.0.0. |
| Playwright deterministic desktop | **PASS — 126 passed, 3 skipped, 0 failed** | Chromium 1440×1000; includes new book-reader, community-pagination and existing journeys. |
| Playwright deterministic mobile | **PASS — 124 passed, 5 skipped, 0 failed** | Chromium 390×844 touch/mobile. |
| Playwright experience matrix | **PASS — 135 passed locally; 133 passed + 1 skip on Linux CI WebKit** | 27 tests × narrow-mobile/tablet/large-desktop/Firefox/WebKit. One long library scroll-restoration journey is skipped on Linux WebKit due to a runner hang; it runs in Chromium, Firefox and Windows WebKit. |
| Playwright player matrix | **PASS — 96 passed on Linux CI across desktop/mobile/Firefox/WebKit** | Local Windows WebKit lacks media codec support; GitHub Actions Linux WebKit passed after deterministic en/fr WebVTT fixtures were generated. |
| `npm run gate:player` | **PASS** | 8 player-core suites, SOTA benchmark thresholds, soak; 0 violations. Refreshed `docs/audits/player-*` evidence. |
| `npm run gate:reader` | **PASS** | Virtual/reading/playback soaks, SOTA and realistic browser benchmark gates; 0 violations. Refreshed reader evidence. |
| Go stream engine | **PASS** | `go test ./...` (engine ok) and `go vet ./...`; `cmd/shared` test is cgo-gated and compiled on Linux CI. |
| Android Java compile | **PASS** | `:app:compileDebugJavaWithJavac --offline` in player worktree after `cap sync android`; signed release build runs in GitHub Actions. |
| Player unit/media suites | **PASS** | 29/29 player-core/subtitle/desktop-media/torrent-reuse tests. |
| Addon probe / source health / DB generation | **PASS** | 15 offline addon fixtures; recorded source health fixture; `db:generate` reports no schema changes. |
| Secret pattern scan | **PASS** | No common secret patterns in tracked/untracked text before commit; `.env`, `.mochi`, keystores, credentials and private runbook excluded. |

## 2. What changed in 5.0

### Security and release engineering
- Resolved `GHSA-rwwr-mcmf-whxp` (`plist < 5.0.1`) with `plist` 6.0.1 override across Electron Builder and Capacitor CLI chains; resolved `domutils` advisory chain with `domutils` 4.1.2 override.
- Release workflow now:
  - requires a successful GitHub Actions **Verify** run for the exact release commit before building;
  - validates root/desktop/Android/iOS versions together;
  - builds and verifies **production-signed Android APK + AAB** using repository signing secrets (`MOCHI_KEYSTORE_B64`, `MOCHI_KEY_ALIAS`, `MOCHI_STORE_PASSWORD`, `MOCHI_KEY_PASSWORD`), never placing keys in the checkout;
  - verifies signatures with `apksigner` and `jarsigner` and checks versionCode/versionName with `aapt`.
- Production deploy workflow now verifies `/api/health`, `/api/health/ready`, live version `5.0.0` and security headers (CSP, HSTS, Permissions-Policy, X-Content-Type-Options, Referrer-Policy, X-Frame-Options) via `scripts/verify-release.mjs --live`.
- Added `Permissions-Policy` to app static headers; reverse-proxy header requirements documented in `docs/deployment.md`.
- `index.html` canonical/OG/Twitter URLs are now generated from `MOCHI_PUBLIC_ORIGIN` / `VITE_MOCHI_PUBLIC_ORIGIN` with safe default for self-hosted forks.

### Player and native stack
- Merged the full player/reader overhaul: `@mochi/player-core`, subtitle parsers/styles/dual subtitles/local drop, embedded MKV subtitle extraction, WebGL2 shader pipeline, Web Audio mastering, cinema HUD/gestures/shortcuts, AniSkip segments, release fingerprint memory, Stream Picker v2, Up Next, Android PiP/gestures/external subtitles/checkpoint persistence, desktop mpv JSON IPC, Go torrent engine head+tail priority, same-hash swarm reuse and telemetry.
- Fixed native player subtitle-fetch handoff race and Go cgo build-tag test failure.
- Added player/reader gates, tests and refreshed benchmark evidence.

### Accounts, privacy, backups, community
- Local auth lifecycle: change password, session list/revoke/revoke-others, account export, password-confirmed non-owner account deletion with owner safeguard and content anonymization.
- Optional passphrase-encrypted backup envelope (`MOCHIBKE1`, scrypt + AES-256-GCM with AAD) with legacy backup compatibility, CLI support and tamper/wrong-passphrase tests.
- Forum replies: deterministic cursor pagination, bounded limits (1–100, default 50), total counts, load-more UI, deduplication and post-reply updates; OpenAPI documented.

### Books and reader fixes
- Fixed **Standard Ebooks** token-interstitial download flow and same-origin canonical redirects with strict host/path/hop validation.
- Fixed **OPDS / Gutenberg OPDS / OpenAlex / DOI** 3xx redirects with bounded HTTPS hops, credential-origin protection, final type/size checks and stream cancellation.
- Reader now surfaces actionable JSON server errors and offers Find another edition for books/papers; remote API PDFs surface server errors.
- TXT reader is a bounded scroll container with page-turn scroll reset and intra-page scroll persistence.
- Paginated EPUB keyboard/footer navigation steps columns before chapters; footer page counter semantics fixed.
- EPUB highlights/search/TTS use canonical block-aware text projection with saved `textOffset`/occurrence matching and cross-block/TTS highlighting.
- EPUB/PDF in-reader navigation now updates reading progress; edition routes preserve `kind`.
- Open Library matches bundled editions by ISBN/work key/title preference; metadata-only entries show Find editions instead of Continue; Internet Archive wording corrected to “Unrestricted Internet Archive EPUB”; non-numeric scores hidden.

### Localization, docs, and CI stability
- Added 183 localization keys per language (FR/ES/AR/RU; dictionaries now ~809 keys each) for auth, account security, admin, comments, reader notices and unrestricted Internet Archive label; added key-parity/placeholder test.
- Localized/improved admin, comments, account, connection and error UIs; Guide/Developers and some player/reader strings remain English/deferred.
- Fixed browser regressions: explicit manga source/addon routing, duplicate search race, immediate chapter progress persistence, mobile RTL drawer/menu clamping, modal focus restore, curly-apostrophe offline banner, and viewport-aware RTL tests.
- Updated README, deployment, Android, desktop, releases, testing, features, roadmap and verification docs; OpenAPI expanded and tested.
- Service-worker precache reduced 129 → 76 entries (6.51 → 2.85 MB).

## 3. Deferred / residual limitations (documented)

- **Hosted identity / SMTP:** email verification, password reset, 2FA/passkeys, transactional email and hosted account deletion/export remain owned by the separate private identity service and require an SMTP provider/credentials. Local/desktop auth covers change-password, sessions, export and deletion; hosted accounts remain pseudonymous community accounts.
- **Code signing outside Android:** Android 5.0 artifacts are signed via repository secrets; Windows Authenticode, macOS Developer ID/notarization and iOS signing/device validation require external certificates/macOS toolchains and are not certified here. Desktop 5.0 packages remain unsigned and are labeled accordingly.
- **iOS:** AVPlayer limitations for MKV/AC-3/DTS/ASS and lack of Xcode/physical-device validation remain.
- **Player advanced gaps:** persistent split-buffer MSE/keyframe cache, direct-play bypass for browser-native MP4/WebM, multi-swarm racing/warm engine across infoHashes, full ASS/SSA libass/JASSUB typesetting, Android Media3 FFmpeg/libass extensions, Bluetooth A/V offset, TV/MediaSession controls and iOS player replacement.
- **Books:** unsaved OPDS/OpenAlex reading-state persistence redesign, PDF in-place annotation editor, bundled OCR model, TTS voice/rate/auto-advance, EPUB NAV/NCX TOC/lazy chapters, PDF reference lookup cancel/progress, citation CSL polish and Gutenberg header trimming.
- **Security/ops:** no independent penetration test; local auth rate limiting remains in-process (hosted forum has D1 rate limits); monitoring counters are per-process; encrypted backups exist but offsite automated backup/alerting remains operator-configured external infrastructure.
- **Accessibility/i18n:** automated axe/RTL/overflow coverage exists; manual screen-reader/real-device WCAG 2.2 AA audit not performed; Guide/Developers and some player/reader strings remain untranslated; all five interface languages need native-speaker review.
- **Sync/privacy:** cloud sync stores server-readable metadata snapshots (no media bytes), has a 900 KB ceiling, timestamp arbitration and cross-store atomicity limits; E2EE workspace sync is not implemented.
- **Local Windows WebKit player test:** Playwright WebKit on Windows lacks media codecs; Linux WebKit Playwright is verified in GitHub Actions.

## 4. GitHub Actions, release and deployment results

- [x] **Verify run #70 — SUCCESS** on release commit `9c1e192`: https://github.com/PoorDoomer/Mochi-PROTOTYPE-repo-/actions/runs/51205425682
  - `web-and-server`, `journeys (desktop)`, `journeys (mobile)`, `journeys (experience)` (133 passed + 1 Linux-WebKit skip), `journeys (player)` all green.
  - Previous commit `a6cc8ab` also verified green via run #69 attempt 2 after rerunning a single flaky WebKit comment assertion.
- [x] **Release dry run #4 — build passed / publishing skipped**: https://github.com/PoorDoomer/Mochi-PROTOTYPE-repo-/actions/runs/51197825227
  - `verify`, `prepare`, `build-desktop-linux`, `build-desktop-win` and signed Android build succeeded; the only failure was an overly strict `jarsigner -strict` verification check on the valid AAB, fixed in `a6cc8ab` and `9c1e192`.
- [x] **Release run #7 — SUCCESS** on `9c1e192`: https://github.com/PoorDoomer/Mochi-PROTOTYPE-repo-/actions/runs/51205445723
  - Published **`android-v5.0.0`**: https://github.com/PoorDoomer/Mochi-PROTOTYPE-repo-/releases/tag/android-v5.0.0
    - `Mochi-5.0.0.apk` (88,138,975 bytes) + `.sha256`
    - `Mochi-5.0.0.aab` (41,478,896 bytes) + `.sha256`
    - Local artifact verification: APK SHA-256 `3778b899f6183ce13f315bc75804b29ea0594e487df05aa7f4445911f553d054` matches published checksum; `apksigner` reports v2 signature valid; signer certificate DN `CN=Mochi, OU=Mochi, O=Mochi` SHA-256 `4b9811085b88d187a0e1c2dc058e5cdfb7495f616997a40c0df18dae3e347606`; `aapt` reports package `org.mochi.mobile`, versionCode `11`, versionName `5.0.0`, targetSdk 36.
  - Published **`desktop-v5.0.0`**: https://github.com/PoorDoomer/Mochi-PROTOTYPE-repo-/releases/tag/desktop-v5.0.0
    - `Mochi-Setup-5.0.0.exe` (162,169,888 bytes)
    - `Mochi-5.0.0.AppImage` (173,605,190 bytes)
    - `SHA256SUMS.txt` (175 bytes)
    - Packages remain unsigned (external code-signing certificates not configured), documented in release notes.
- [x] **Deploy production run #14 — SUCCESS** on `9c1e192`: https://github.com/PoorDoomer/Mochi-PROTOTYPE-repo-/actions/runs/51208290281
  - Live `https://mochi.bnadm.com/api/health` → `{"status":"ok","service":"mochi-local","version":"5.0.0",...}`
  - Live `/api/health/ready` → `status: ok`, `checks.database: ok`
  - Live identity `/health` → `{"ok":true,"service":"identity-desu"}`
  - Headers verified: CSP, HSTS, Permissions-Policy, Referrer-Policy, X-Content-Type-Options, X-Frame-Options
  - `node scripts/verify-release.mjs --live https://mochi.bnadm.com` → **PASS** (health version 5.0.0)

## 5. Sign-off

Final status: **RELEASED & DEPLOYED** — Mochi 5.0.0 is live on the web and published for Android/Desktop with documented platform limitations. The next major quality milestone is tracked in the [Mochi 5.5 reader audit](mochi-5.5-reader-audit.md).

Residual limitations remain unchanged: Windows/macOS signing, iOS device validation, hosted SMTP/2FA flows, manual screen-reader/device QA, advanced player gaps, unsaved OPDS persistence, E2EE cloud sync and other deferred items listed in §3.
