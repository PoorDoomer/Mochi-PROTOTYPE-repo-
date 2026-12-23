# Mochi engineering verification — 2026-12-22 (5.0)

Scope: integrated `release/5.0` state on top of `main` `a1b6c1b` (4.0.4), including the player/reader overhaul, security overrides, local account lifecycle, encrypted backups, forum pagination, book-source/reader fixes, localization parity, documentation/OpenAPI pass, and browser-test stabilization. This is an internal engineering record, not an independent security certification. Detailed evidence and deferred items are in the [5.0 verification report](docs/audits/mochi-5.0-verification.md); the original gaps are tracked in the [5.0 readiness audit](docs/audits/mochi-5.0-readiness-audit.md) and [5.0 release checklist](docs/audits/mochi-5.0-release-checklist.md).

| Check | Result | Boundary |
| --- | --- | --- |
| TypeScript (`npm run typecheck`) | **Pass** | No diagnostics. |
| Node unit/integration (`npm test`) | **333 tests: 330 passed, 3 skipped, 0 failed** | Skips are environment/native-binary/live opt-ins. |
| Instrumented Node coverage (`npm run test:coverage`) | **84.34% lines / 72.15% branches / 83.12% functions** | Instrumented imported modules only; does not include React UI or native code. |
| Dependency audit (`npm audit --audit-level=moderate`) | **0 vulnerabilities** | Patched `plist` 6.0.1 and `domutils` 4.1.2 overrides. |
| Production build (`npm run build`) | **Pass** | Build emits canonical/OG/Twitter URLs from build origin, injects meta CSP and logs payload/precache totals. |
| Packaged Worker/offline graph (`node scripts/verify-studio.mjs`) | **Pass** | 12 routes, 76 precached assets, 66 API paths and matching source ZIP verified. |
| OpenAPI contract (`tests/openapi.test.mjs`) | **Pass** | 66 documented paths covering Worker/local/native routes, including local account lifecycle and forum pagination; `info.version` `5.0.0`. |
| Release consistency (`npm run verify:release`) | **Pass** | Package/desktop/Android (`versionCode 11`)/iOS (`5.0.0`, build `9`)/runtime health/OpenAPI/shell all aligned. |
| Reader gate (`npm run gate:reader`) | **Pass** | Virtual/reading/playback soaks, SOTA and realistic browser benchmark gates; 0 violations. |
| Player gate (`npm run gate:player`) | **Pass** | 8 player-core suites, SOTA benchmark thresholds and soak; 0 violations. |
| Go stream engine | **Pass** | `go test ./...` and `go vet ./...` in `native/stream`; `cmd/shared` test is cgo-gated. |
| Playwright deterministic desktop | **126 passed, 3 skipped, 0 failed** | Includes new book-reader, community pagination and security/reader tests. |
| Playwright deterministic mobile | **124 passed, 5 skipped, 0 failed** | 390×844 touch/mobile project. |
| Playwright experience matrix | **135 passed, 0 failed** | 27 tests × narrow-mobile, tablet, large-desktop, Firefox, WebKit. |
| Playwright player matrix | **PASS — 96 passed across desktop/mobile/Firefox/WebKit on Linux CI** | Local Windows WebKit lacks media codecs; GitHub Actions Linux WebKit verified all player tests after generating deterministic subtitle fixtures. |
| Addon probe / source health / DB generation | **Pass** | 15 offline addon fixtures; recorded source health fixture; `db:generate` reports no schema changes. |
| Android signed release | **PASS — published `android-v5.0.0`** | Signed APK (`Mochi-5.0.0.apk`, 88,138,975 bytes) + AAB (`41,478,896` bytes) + SHA-256 files. Local verification: SHA-256 matches `3778b899…d054`, `apksigner` v2 valid, signer cert SHA-256 `4b981108…7606`, `org.mochi.mobile` versionCode 11 / versionName 5.0.0. |
| Desktop release | **PASS — published `desktop-v5.0.0`** | `Mochi-Setup-5.0.0.exe`, `Mochi-5.0.0.AppImage`, `SHA256SUMS.txt`; unsigned as documented. |
| GitHub Verify / Release / Deploy | **PASS** | Verify #70 green on `9c1e192`; Release #7 green; Deploy #14 green with live `/api/health` version `5.0.0`, ready DB ok, identity health ok and all security headers. |
| macOS/Windows/iOS certification | **Not performed here** | Desktop packages are unsigned (certificates not configured); iOS has no verified binary or Xcode/macOS validation in this environment. |

## Build payload and service-worker precache

Measured with `npm run build` and `node scripts/verify-studio.mjs` on the integrated branch:

| Metric | Baseline 4.0.4 | Integrated 5.0 branch |
| --- | ---: | ---: |
| Service-worker `PRECACHE` entries | 129 | **76** |
| Service-worker precache bytes | 6.51 MB | **2.85 MB** |
| Embedded Worker assets | 139 | 139 |
| Raw embedded client bytes | 17.19 MB | 16.55 MB |
| Worker bundle `dist/server/index.js` | 23.42 MB | 22.50 MB |

The first-run precache keeps the app shell, icons/manifest, fonts, shell artwork and built route JS/CSS chunks needed for offline reading. It omits the PDF worker, optional HLS/Shaka chunks, public-domain demo texts, catalog/demo covers, social cards, API docs and download ZIP artifacts; `public/sw.js` runtime-caches omitted assets on first use. Source ZIP, Swagger UI and PDF worker remain embedded because current local/Worker routes serve them directly; moving them to external/static hosting is a follow-up optimization documented in [deployment payload notes](docs/deployment.md#payload-and-precache-footprint).

## Security, privacy, and platform notes

- Untrusted source responses remain bounded, timed out, HTTPS-only and redirect-limited; book acquisition now supports bounded validated Standard Ebooks token hops and safe OPDS/DOI/Gutenberg redirects without forwarding vault credentials cross-origin.
- Auth changes added local-only password change, session list/revoke, account export, password-confirmed non-owner deletion and optional passphrase-encrypted backups; hosted OIDC account recovery/2FA/email verification remains owned by the separate identity service and requires an SMTP provider.
- Forum thread replies are paginated with deterministic cursors and bounded limits; full-thread reads no longer return every reply.
- Player work includes native torrent stats/reuse, embedded subtitles, subtitle overlay/styling, shader/audio enhancements, Android PiP/gesture/external-subtitle support, desktop mpv IPC and player-core gates. Full ASS/libass rendering, Android Media3 FFmpeg/libass extensions, iOS player replacement and multi-swarm racing remain documented future work.

## Residual limits

- One long library scroll-restoration browser journey is skipped on the Linux WebKit CI project due to a runner hang; it runs in Chromium, Firefox and Windows WebKit.
- No independent penetration test, physical Android/iOS device certification, Windows/macOS signing/notarization, or human screen-reader audit was performed in this environment.
- Unsaved OPDS/OpenAlex reading-state persistence, full ASS/typesetting, iOS codec parity and hosted-identity SMTP flows remain deferred items documented in the 5.0 verification report.
- Cloud sync still stores server-readable metadata snapshots (no media upload), with the existing 900 KB snapshot ceiling and documented cross-store atomicity limits.

---

## Mochi 5.5.0 reader release candidate verification — 2026-12-23

Scope: `reconcile/5.5` on top of `origin/main` `e897f22` (which includes `ab2bae2` reader/discovery coherency phases A–D and the Home Manhwa chip) plus the reconciled tiered image pipeline (`4f7a2f2`) and the 5.5 zero-flash/resume/offline/native/version work. Detailed evidence and residual boundaries: [5.5 verification report](docs/audits/mochi-5.5-verification.md).

| Check | Result | Boundary |
| --- | --- | --- |
| TypeScript (`npm run typecheck`) | **Pass** | No diagnostics. |
| Node unit/integration (`npm test`) | **352 tests: 349 passed, 3 skipped, 0 failed** | Includes new resume/anchor selector tests and updated build precache assertions. |
| Production build (`npm run build`) | **Pass** | 134 embedded assets; 72 precached entries including PDF worker and `/theme-boot.js`. |
| Packaged Worker/offline graph (`node scripts/verify-studio.mjs`) | **Pass** | 12 routes, 72 offline assets, 66 API paths, source ZIP verified. |
| Release consistency (`npm run verify:release`) | **Pass** | Version `5.5.0`; Android versionCode `12`, iOS `5.5.0`/build `10`. |
| Reader gate (`npm run gate:reader`) | **Pass** | Soaks, SOTA and browser benchmark gate; 0 violations. |
| Player gate (`npm run gate:player`) | **Pass** | 8 player-core suites, SOTA thresholds and soak; 0 violations. |
| Playwright targeted reader/discovery matrix | **Pass** | 60 passed across desktop + mobile projects for P0, reader coherency/loader/UX/parity/a11y, discovery, Android intro and book-reader fixes. |
| Physical Android/iOS device, signing, real-device SSIM, full localization | **Not performed / open** | No device or Xcode environment; signing certificates not configured; reader localization and full cross-format gesture parity remain deferred/audit-unchecked. |
