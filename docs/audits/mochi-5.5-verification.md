# Mochi 5.5.0 verification report

Date: 2026-12-23
Branch: `reconcile/5.5` (merged onto `origin/main` `e897f22`)
Scope: completed P0 reader fixes, image fidelity, resume/anchor restoration, offline PDF guarantees, zero-flash entry/native immersion wiring, discovery/search coherency carried in from `ab2bae2`/`e897f22`, and release version alignment to `5.5.0`.

This is an internal engineering verification record, not an independent security certification or physical-device certification. Residual platform limits are listed at the end and remain unchecked in the [5.5 reader audit](mochi-5.5-reader-audit.md).

## Completed in this candidate

- **Zero-flash entry and theme bootstrap**: `Details` is eager; reader chunks are warmed at idle and on resume intent; navigation uses React transitions with a stable Suspense boundary and a full-bleed `ReaderBoot` matching the reader background; `ReaderPage` remounts only by media identity, not query; `MangaReader` chapter changes stay in place; loaded pages no longer fade from `opacity: 0`; synchronous `img.complete && naturalWidth` detection. A CSP-safe `/theme-boot.js` script applies the saved theme and reader surface before first paint. `KawaiiIntro` never appears in the midnight theme. Native splash is held (`launchAutoHide: false`) and hidden after the first committed paint, with neutral day/night Android splash colors.
- **Root reader surfaces**: `html[data-reader-surface="ink|paper|theater"]` drives matching `body` backgrounds and disables overscroll overrides; reader `<meta name="theme-color">` follows the reader surface.
- **Native fullscreen**: Android `MochiImmersive` is wired for manga and file readers (fullscreen, transient bars, hardware Back order, keep-screen-on, restore on leave). `VideoPlayer` fullscreen uses the native bridge on Android and defers Back to exit fullscreen before closing the reader.
- **Image fidelity**: Auto/High/Original/Data-saver tiers retained; DPR request cap raised to 4×; paged requests are no longer capped by the reading-column width preference; fit-height requests are aspect-aware; zoom triggers a bounded high-res fetch; default page imagery no longer carries a filter/compositing layer; PDF canvas density is DPR-aware up to 3×; server tier/format/raw/grayscale/fallback work is preserved from `4f7a2f2`.
- **Resume/sync**: Title CTA derives resume from entry or history (`Resume chapter N`); `MangaReader` resolves the synced `entry.reader.page` before local fallback and resolves durable comic anchors by content fingerprint (same-page hit trusted without hashing the chapter, ambiguous duplicates rejected). Resolved pages flow through the existing progress writer.
- **Offline PDF**: PDF.js worker is now part of the first-run service-worker precache and `/theme-boot.js` is precached for offline cold launch; `warmPdfRuntime()` runs when a PDF is queued/completed; PDF loading continues to pass bytes directly to pdf.js (single copy) with progress/cancel; “Check offline files” verifies both the saved file and the cached PDF worker when Cache Storage exists.
- **Offline chapters**: Saved chapter metadata is persisted and downloaded later-batch chapters are merged into the title chapter list offline and online; direct reader saves are recorded in the download queue; chapter drawer/header select show read/partial markers and are sorted by the chosen order; Manhwa/Manhua auto layout selects long-strip LTR/width; analysis map is bounded; “Remember layout” persists across remounts.
- **Discovery/navigation**: `/explore` URL normalization (`kind=manga` + `format=manhwa|manhua|webtoon`), header intent combobox, one-action Manhwa browse, language-grouped sources and active nav state from `ab2bae2`/`e897f22` remain intact and pass their browser specs.
- **iOS target compatibility**: `Package.swift` uses `.iOS(.v17_4)` and Xcode project `IPHONEOS_DEPLOYMENT_TARGET = 17.4`, matching `AbortSignal.any`/`AbortSignal.timeout` usage. No Xcode/macOS build or iOS device run is available in this environment.
- **Release alignment**: version `5.5.0` in root/desktop package and lock files, Android `versionName 5.5.0` / `versionCode 12`, iOS marketing/build `5.5.0`/`10`, Worker/local/monitoring health, OpenAPI `info.version`, and Shell fallback.

## Verification results

| Check | Result | Evidence / boundary |
| --- | --- | --- |
| `npm run typecheck` | **PASS** | No diagnostics. |
| `npm test` | **PASS** | 352 tests: 349 passed, 0 failed, 3 skipped (pre-existing environment/native/live opt-ins). Includes new `tests/reader-resume.test.mjs` and updated build-config precache assertions. |
| `npm run build` | **PASS** | 134 embedded assets (16.77 MB raw); service-worker precache 72 entries (4.17 MB), including `/assets/pdf.worker.min-*.mjs` and `/theme-boot.js`. |
| `node scripts/verify-studio.mjs` | **PASS** | 12 routes, 72 offline assets, 66 API paths, matching source ZIP; PDF worker and theme bootstrap precached. |
| `npm run verify:release` | **PASS** | Version consistency verified: `5.5.0`, Android `versionCode 12`. |
| `npm run gate:reader` | **PASS** | Virtual/prefetch/spread/comic soaks, SOTA benchmark, realistic browser benchmark gate; 0 violations. |
| `npm run gate:player` | **PASS** | 8 player-core suites, SOTA thresholds and soak; 0 violations. |
| Playwright targeted reader/discovery matrix | **PASS** | 60 tests passed across desktop + mobile projects: `p0`, `reader-coherency`, `reader-loader`, `reader-ux`, `reader-parity`, `reader-a11y-coherency`, `discovery-coherency`, `android-intro`, `book-reader-fixes`. |
| `git diff --check` | **PASS** | No whitespace errors (CRLF conversion warnings only from Windows checkout). |
| Physical Android device | **Not performed** | No device/emulator available here; instrumentation/device checks for bars, Back, wake lock, rotation, offline and zoom screenshots remain open. |
| iOS/macOS Xcode build & device | **Not performed** | Target metadata raised to 17.4, but no macOS/Xcode or device exists in this environment. |
| Signing/notarization | **Not performed** | Windows Authenticode and macOS notarization certificates are not configured; Android release signing/keystore is outside this run. |
| Reader localization / full gesture parity / real-device SSIM | **Open** | Reader components remain largely English-only; shared cross-format gesture layer, TTS controls, SSIM/PSNR real-device matrices and background download service remain unchecked/deferred. |

## Residual boundaries (honest)

- This candidate closes the P0 issues that cause visible flashes, low-resolution requests, ignored synced pages/comic anchors, PDF save-then-offline failure, and native fullscreen/Back wiring. It does **not** claim full 10/10 acceptance under every criterion in the 5.5 audit.
- Reader UI localization (en/fr/es/ar/ru), Arabic EPUB `dir`, full PDF/TXT/CBZ gesture parity, vertical/webtoon pinch zoom parity, EPUB lazy spine, TTS voice/rate/auto-advance, completion/rating end-of-book prompts, live source-health recovery suggestions, and a background Android download service remain future work.
- No physical-device screenshots/video, Android instrumented WebView run, packaged Electron smoke run in this pass, iOS build, or human screen-reader audit were performed. Do not describe those as certified.
- Cloud sync still stores server-readable metadata snapshots; service-worker runtime caching and the existing documented platform limits apply.
