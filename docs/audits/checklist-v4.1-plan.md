# Mochi v4.1 release checklist — recon plan and wave 1 record

## Environment rule (verbatim from the user, 2026-12-17)

[HARD ENVIRONMENT RULE FROM THE USER — applies to every command you run from now on: use ONLY the D: drive. C: has insufficient free space and must not receive any new files, caches or tool downloads. Concretely: (1) put any temp/scratch file under D:\Moshi\.empryo\tmp\ (create it if needed) and set TMP= and TEMP= to that path for your commands; (2) never download or extract tools into C: — toolchains go to D:\Moshi\tools\ (Go and NDK are already there; extract ffmpeg to D:\Moshi\tools\ffmpeg and put its bin on PATH instead of using %EMPRYO_TMP% if %EMPRYO_TMP% resolves to C:); (3) redirect caches to D: for every tool you invoke: set npm_config_cache=D:\Moshi\.npm-cache, PLAYWRIGHT_BROWSERS_PATH=D:\Moshi\tools\ms-playwright, GOPATH=D:\Moshi\tools\gopath, GOMODCACHE=D:\Moshi\tools\gopath\pkg\mod, GOCACHE=D:\Moshi\tools\gocache, and if you use Electron/electron-builder point its download cache at D: too; (4) if something already needs a file that lives on C: (e.g. a previously downloaded zip under %EMPRYO_TMP%), copy it to D:\Moshi\tools first and work from there; (5) never delete or move existing files on C:, just do not add to it. If a step cannot be done without writing to C:, skip it and record it as a limitation instead.]

Recorded by the addons/community node. Its own commands set `TMP`/`TEMP` to `D:\Moshi\.empryo\tmp\` and `npm_config_cache` to `D:\Moshi\.npm-cache`. One limitation: the Playwright browser binaries already exist only in the pre-existing C: user cache, so the browser specs used that install read-only (no files written or downloaded to C:; `PLAYWRIGHT_BROWSERS_PATH=D:\Moshi\tools\ms-playwright` holds no browsers). New downloads must still target `D:\Moshi\tools\`.

## A. Baseline (this checkout, Windows x64, Node v22.22.2, 2026-12-17)

- `npm run typecheck`: **pass** (`tsc --noEmit`, no diagnostics).
- `npm test`: **116 tests — 111 pass, 4 skipped, 1 fail**; 11.7 s.
  - Failing: `tests/media-service.test.mjs:325` `spawnSync ffmpeg ENOENT` (FFmpeg is not installed on this machine; pre-existing and unrelated to the edited files; bundled copy exists at `desktop/native/win/x64/ffmpeg/bin/` but is not on `PATH`).
  - Skipped: 4 environment-gated cases (native stream binary via `MOCHI_NATIVE_STREAM_BINARY`, ffmpeg-dependent media cases).

## B. Per item

### 1. Complete real-network streaming benchmarks — DONE (wave 1, playback node)

- Exists: `scripts/benchmark-native-stream.mjs` (localhost TCP seed, legacy vs Go `mochi-stream`), `docs/benchmarks/native-stream-2026-10-13.json`, `native-stream-v4.json`, `docs/audits/native-stream-2026-10-13.md`, `docs/native-stream.md`, `tests/native-stream.test.mjs`, `tests/torrent-bridge.test.mjs`.
- Gap before: no public HTTPS endpoint measurement, no recorded URL/HTTP status/throughput, no SKIPPED path.
- Implemented: `scripts/stream-network-benchmark.mjs` streams the first two Open Cinema films exactly as `server/open-cinema.mjs` builds them from `shared/open-films.json`; enforces `server/security.mjs` `safeUrl` on every redirect hop and `server/local` `guardedLookup` for DNS; sequential, bounded (256 KiB first byte, 64 KiB seek at 1 MiB offset, 2 MiB sustained, 20 s timeout); records requested URL, redirect chain, final URL, HTTP status, content-range, TTFB, seek ms, MB/s and SHA-256; embeds the existing localhost comparison; writes `docs/benchmarks/stream-network-v4.1.json` and `docs/audits/stream-network.md`; exits 0 with `status: "SKIPPED"` when unreachable.
- Verification: `node scripts/stream-network-benchmark.mjs` → `status: "MEASURED"`, HTTP 206 on first-byte, seek and sustained requests for both films.
- Cannot prove here: real swarms/peers, ISP variance, CDN node stability across runs, decoder or device playback — recorded as single-sample limits in the report.

### 2. Playback recovery and audio-switching regressions — DONE (wave 1, playback node)

- Exists: `src/features/PlaybackSession.ts` (`recover`, `mediaError`, `reloadNative`, `applyResume`, `save`, `selectAudio`, `readNativeAudio`), `src/core/playback.ts`, `tests/playback.test.mjs`.
- Defects found (reproduced with an isolated probe) and fixed in `PlaybackSession`:
  1. `selectAudio(id)` set `state.audioId = id` even with no audio tracks (UI showed a nonexistent selection), and with native tracks an out-of-range id disabled every track; invalid input could silence audio.
  2. The chosen native track was lost after `reloadNative()`: `video.load()` resets `audioTracks[].enabled`, and `readNativeAudio()` re-reported the default track.
- Tests added in `tests/playback.test.mjs`: network recovery restores saved position (18 s), chosen audio track and playing intent in the same session; audio selection without a matching track is a safe no-op with unchanged state; mid-playback switch keeps position and never pauses/loads/removes the source.
- Verification: `node --test tests/playback.test.mjs` → 14/14 pass.
- Cannot prove here: real OS audio device, real decoder/media errors, hls.js/Shaka network paths (headless mocks only), devices.

### 3. Prolonged streaming and reading sessions — playback soak DONE; reading soak DONE (final fix pass)

- Implemented: `tests/playback-soak.test.mjs` (4 simulated hours, 2,880 five-second ticks with deterministic stalls, seeks, audio/quality switches and 4 source switches). Asserts per dispose: 0 live video/track/window/document listeners, 0 pending timers, peak armed timers ≤ 4, 0 object URLs, checkpoint at end equals final position, heap delta < 64 MB, metrics event log ≤ 64.
- Evidence script: `scripts/soak-sessions.mjs` writes `docs/benchmarks/playback-soak.json` and `docs/audits/playback-soak.md` (wall ms per simulated hour, listener peaks, timers, heap delta, final checkpoint).
- Reading soak: `scripts/soak-reading.mjs` and `tests/reading-soak.test.mjs` run 720 page turns per bundled book through the real `paginate`/`pageForOffset`/`pageAnchor` code with chapter jumps, back-tracking and a reopen every 120 turns rebuilt from the stored `textOffset` — 1,440 turns, 0 resume drift, 23 ms wall. Evidence: `docs/benchmarks/reading-soak.json`, `docs/audits/reading-soak.md`; re-run `npm run soak:reading`.
- Cannot prove here: wall-clock multi-hour sessions, real decode memory/GPU, mobile backgrounding — recorded as limits in `docs/audits/playback-soak.md`.

### 4. Addon compatibility and source health testing — open (addons node)

- Exists: `sdk/manga-addon/**`, `server/catalogs.mjs`, `server/manga-addons.mjs`, `server/providers.mjs`, `tests/integrations.test.mjs`, `tests/product-sources.test.mjs`, `tests/discovery-stability.test.mjs`, `docs/audits/torrentio-embed-2026-10-13.md`.
- Gap: no bounded addon contract probe (`search → meta → chapter → page`) with JSON diagnostics, and no recorded source-health expiry sample.
- Files: `sdk/manga-addon/**`, `server/manga-addons.mjs`, `server/catalogs.mjs`, `server/providers.mjs`, new `scripts/`/`tests/` probes.
- Verification: `node --test tests/integrations.test.mjs tests/product-sources.test.mjs tests/discovery-stability.test.mjs`.
- Cannot prove: third-party availability or live credentials; label as fixtures with `@live` excluded.

### 5. Cross-device forum, moderation and synchronization — open (addons node)

- Exists: `server/discussions.mjs`, `server/pairing.mjs`, `src/core/community.ts`, `src/core/SyncService.tsx`, `src/features/Community.tsx`, `Admin.tsx`, `tests/workspace-merge.test.mjs`, `tests/local-runtime.test.mjs`, `tests/e2e/workspace.spec.ts`.
- Gap: explicit two-device pairing/sync/moderation evidence (reviewed conflict, revocation, moderation across devices).
- Verification: `node --test tests/workspace-merge.test.mjs tests/local-runtime.test.mjs`; Playwright workspace spec when browsers exist.
- Cannot prove: real signed-in accounts, hosted pairings — state as limitation.

### 6. Offline storage deduplication and durable reading anchors — DONE (wave 1, offline node)

- Delivered: `src/core/contentStore.ts`, `src/core/hashWorker.ts`, `src/core/anchors.ts`; vault paths behind `vaultEnabled()` in `src/core/storage.ts`; reader wiring in `EpubBook.tsx`, `PdfBook.tsx`, `MangaReader.tsx`; `tests/content-store.test.mjs` (6 pass), `tests/reader-anchors.test.mjs` (6 pass); `scripts/benchmark-offline-dedup.mjs`, `scripts/generate-anchor-fixtures.mjs`; `docs/audits/offline-dedup.md`, `docs/benchmarks/offline-dedup.json`.
- Roadmap constraints (docs/roadmap.md #8/#9): measure duplication before migrating (done, memory store, honest synthetic label); never delete the last reference; never deduplicate across users/servers; migration resumable; anchors start with EPUB, bounded neighborhood then cached index, uncertain matches need approval, numeric fallback, anchor text excluded from sync/backup by default.
- Remaining for the `integrate` node: register npm scripts `benchmark:offline-dedup`, `fixtures:anchors`, `benchmark:stream-network`, `soak:sessions` in `package.json` (implementing nodes do not edit it).

### 7. Production monitoring, backups and security review — open (ops node)

- Exists: `server/security.mjs`, `server/index.mjs`, `docs/audits/security.md`, `docs/audits/apex-service.md`, `docs/deployment.md`, `.github/workflows/**`.
- Gap: monitoring/backup verification evidence and a fresh security review after wave changes.
- Verification: `node --test tests/security.test.mjs tests/local-runtime.test.mjs`, `npm audit --audit-level=moderate`.
- Cannot prove: hosted CI, production telemetry — state plainly.

## C. File ownership (no implementing node edits `package.json`, `docs/verification-v4.md`, `docs/releases.md`)

| Node | Items | Owned files |
| --- | --- | --- |
| playback | 1–3 | `src/features/PlaybackSession.ts`, `src/core/playback.ts`, `src/core/nativeStreaming.ts`, `VideoPlayer.tsx`, `BrowserTorrentPlayer.tsx`, `MochiTorrentPlayer.tsx`, `native/stream/**`, `scripts/benchmark-native-stream.mjs`, `benchmark-player*.mjs`, `benchmark-media-service.mjs`, `tests/playback.test.mjs`, `tests/native-stream.test.mjs`, `tests/e2e/player.spec.ts`, `tests/e2e/media.spec.ts`, new `stream-`/`playback-` scripts, tests and docs evidence |
| offline | 6 | `src/core/storage.ts`, `reading.ts`, `archive.ts`, `downloads.ts`, `types.ts`, new `src/core/*` (contentStore, hashWorker, anchors), `Reader.tsx`, `EpubBook.tsx`, `PdfBook.tsx`, `MangaReader.tsx`, `Library.tsx`, `Downloads.tsx`, their tests/fixtures |
| addons | 4–5 | `sdk/manga-addon/**`, `server/manga-addons.mjs`, `catalogs.mjs`, `providers.mjs`, `discussions.mjs`, `pairing.mjs`, `src/core/community.ts`, `streamSearch.ts`, `SyncService.tsx`, `Community.tsx`, `Admin.tsx`, `Sources.tsx`, `LibraryTools.tsx`, `ProviderHub.tsx`, `tests/integrations.test.mjs`, `product-sources.test.mjs`, `discovery-stability.test.mjs`, workspace/product/expansion specs |
| ops | 7 | `server/index.mjs`, `security.mjs`, `openapi.mjs`, `server/media/**`, `server/local/**`, `.github/workflows/**`, `docs/deployment.md`, `docs/android.md`, `docs/audits/security.md`, `apex-service.md`, `scripts/ci-desktop.sh`, new monitoring/backup modules |
| integrate | — | `package.json`, `docs/verification-v4.md`, `docs/releases.md` only |

## D. Constraints and release gates

- `docs/roadmap.md` #8 content-addressed vault: hash in worker, content by digest, transactional edition→content refs, refcounts with recoverable mark/sweep, incremental migration after duplication evidence, never dedupe across users/servers, never drop the last reference or claim unavailable files are offline.
- `docs/roadmap.md` #9 durable anchors: versioned format-specific anchors, bounded neighborhood search then cached index, explicit approval for uncertain matches, numeric fallback, lazy migration, anchor text private and excluded from sync/backups by default.
- `docs/verification-v4.md` release gates must keep passing: `npm run typecheck`, `npm test`, `npm run build`, Go race suite `native/stream`, dependency audit, Playwright browser suites (require browsers and FFmpeg; not available here).

## E. Risks

1. Streaming benchmark: adding outbound requests could hang CI off-network — SKIPPED path and timeouts contain it; never record capabilities/credentials.
2. Playback: tightening `selectAudio` changes state for trackless media (audioId stays -1); recovery tests depend on mock event order — keep watchdog timings untouched.
3. Soak: a timer left armed after dispose fails Node's handle check; instrumented timers must be restored in `finally`.
4. Addons: live provider checks must remain `@live` so the deterministic suite stays offline-safe.
5. Forum/sync: local identity-header seams must never become production defaults.
6. Offline: sweep/migration regressions can delete blobs; refcount and journal tests are the gate.
7. Ops: dependency or security-policy changes ripple through every suite.
