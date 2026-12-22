# Mochi Streaming Player SOTA — Implementation Record

Date: 2026-12-22  
Companion audit: [`ultimate-player-checklist.md`](./ultimate-player-checklist.md)

This record lists what shipped for each phase, the verification evidence, and
the items that still require platform toolchains not available in this
workspace (Windows host without Xcode, and no bundled FFmpeg/libass Media3
extensions).

## Phase 0 — Headless `@mochi/player-core` + permanent gate

Status: **complete**

- Created `packages/player-core` (re-exported through `src/player-core/index.ts`)
  with release parsing/fingerprinting/ranking, SRT/VTT/ASS/SSA parsing and
  encoding detection, binary-search cue index, dual-subtitle text composition,
  chapter/AniSkip/IntroDB timeline merging, skip segments, and the pure playback
  state machine/faithful recovery/checkpoint/queue helpers.
- Wired `src/core/streamSearch.ts` to the core parser/ranking/fingerprint so the
  stream picker and binge engine share one source of truth.
- Added `scripts/benchmark-player-sota.mjs` (`npm run benchmark:player:sota`)
  and `scripts/gate-player.mjs` (`npm run gate:player`). The gate runs the
  player-core suites, the deterministic 5,000-subtitle/4,000-stream benchmark,
  and the 1,000-seek/50-swap/19-episode soak, then writes
  `docs/audits/player-sota-benchmark.{json,md}` and
  `docs/audits/player-release-gate.{json,md}`.
- Extended `scripts/generate-player-fixtures.mjs` with a deterministic
  multi-track MKV fixture (`multitrack-fixture.mkv`: two AC-3 audio tracks,
  ASS and SRT subtitle tracks, three chapters). DASH init/media files are now
  emitted into the fixture directory rather than the repository root.

## Phase 1 — Torrent engine hyper-optimization

Status: **core streaming improvements complete; multi-swarm racing remains**

- `native/stream/engine/session.go`: head 2 MiB + tail 1 MiB piece
  prioritization on open and on each range request, expanded curated tracker
  list, 50 MiB/s download limiter, up to 32 MiB dynamic readahead, 128 MiB
  desktop / 64 MiB mobile cache budgets, and `GET /stats` capability-protected
  JSON telemetry (`peers`, `seeders`, `pieces`, `residentBytes`,
  `cacheCapacity`, `receivedBytes`, `downBps`, `upBps`, `headTailReady`, 200-bin
  `bitmap`).
- `server/native/torrent.mjs`: same-hash `start()` reuses the live swarm
  (`reused: true`), and `/api/native-torrent/stats` is capability-protected and
  proxies engine stats. `tests/torrent-reuse.test.mjs` verifies reuse and
  telemetry.
- `Reader.tsx` no longer tears down the torrent when switching episodes in the
  same torrent; same-swarm episode changes keep DHT/peers warm.
- Desktop IPC/UI: `mochi:torrent-stats`, preload `torrentStats()`, typed
  `useDesktopMedia` polling, and player diagnostics for peers, bandwidth, cache
  budget and header/index readiness.
- Not implemented: persistent warm engine across different infoHashes,
  parallel 2-swarm racing/fast failover, and eviction-pinned header/tail pieces.
  Single-swarm same-hash reuse and telemetry are verified.

## Phase 2 — Desktop media pipeline

Status: **chapters, embedded subtitles and zero-flash frame hold complete;
persistent split-buffer MSE/keyframe cache remain future work**

- `server/native/media.mjs`: probe now collects chapters and embedded subtitle
  streams (`codec`, `language`, `title`, `forced`, `default`), and exposes a
  capability/origin-checked `/api/native-media/subtitle?ticket=…&index=…` route
  that streams the selected track as WebVTT via FFmpeg.
- `scripts/build-desktop-media.mjs`: enabled ASS/SRT/WebVTT/mov_text decoders
  and WebVTT/SRT encoders in the minimal LGPL FFmpeg build.
- Player now freezes the last decoded canvas frame over the stage while an
  uncached seek/audio switch re-prepares media, avoiding the previous black
  flash in the common uncached-seek path.
- `VideoPlayer` audio switches preserve the last frame and map through the same
  keyframe-safe prepare path.
- Verified with `tests/desktop-media-subtitles.test.mjs` (generates an MKV
  fixture and checks chapter/subtitle enumeration, 403/404/200 subtitle route
  behavior and WebVTT output).
- Not implemented: single-pass extradata probe, direct-play bypass for native
  MP4/WebM, persisted keyframe index for all seeks, and persistent split
  video/audio MSE SourceBuffers.

## Phase 3 — Universal subtitle and language-learning engine

Status: **shipped subtitle overlay, embedded MKV subtitles, local drop, dual
addon subtitles, styling and sync; full libass/JASSUB typesetting remains**

- `packages/player-core/src/subtitles.ts`: SRT/VTT/ASS/SSA parsers, legacy
  encoding detection (UTF-8/UTF-16/Shift-JIS/GB18030/EUC-KR/Windows-1256/1251/
  1252), cue index, offset/rebasing and dual subtitle helpers.
- `src/components/SubtitleOverlay.tsx` + `src/core/player/subtitle-style.ts`:
  GPU-friendly DOM overlay replacing browser-inconsistent `::cue`, with
  persistent size/color/outline/background/position style controls.
- Embedded MKV subtitles: native probe results map to capability-scoped
  `/api/native-media/subtitle` tracks via `src/core/player/native-subtitles.ts`
  and appear in the player's subtitle panel (`PlayerOptions`).
- Local subtitles: drag-and-drop `.srt/.vtt/.ass/.ssa` onto the player stage;
  files are parsed with the shared robust parser, converted to WebVTT and
  displayed through the overlay.
- Dual subtitles: secondary addon subtitle selector renders a second hidden
  track through the same overlay (both tracks compose with newline stacking).
- Subtitle offset shortcuts `G`/`H` (±100 ms), `C` toggle and `V` cycle.
- Full styled ASS/SSA via JASSUB/libass was not added in this pass; ASS/SSA is
  parsed and displayed (dialogue text/timing), and native desktop subtitles
  are transcoded to WebVTT. Embedded font attachment extraction is not done.

## Phase 4 — Cinema UI/UX and binge engine

Status: **implemented core HUD, smart timeline, gestures, shortcuts, AniSkip,
release memory, Stream Picker v2, Skip Intro and Up Next**

- `VideoPlayer.tsx` / `styles.css`: full-bleed cinema stage, glass-like
  controls that auto-hide after inactivity, custom multi-layer timeline
  (playhead, buffered range, chapter markers, intro/outro segments), hover
  timestamp + chapter bubble, seeking preview, media chapter markers.
- Gestures/shortcuts: single-click vs double-click fullscreen disambiguation,
  hold-for-2× speed with pill, wheel volume, double-click fullscreen, `Space/K`,
  `J/L/←/→`, `↑/↓`, `M`, `F`, `C`, `V`, `A` aspect cycle, `S` skip, `I`
  diagnostics, `[`/`]` speed, `0–9` jump, `Shift+N` next episode, `G/H`
  subtitle sync, and a `?` keyboard-shortcut sheet.
- Aspect ratios: Fit, Fill, 16:9, 21:9 and 4:3 stage modes.
- Skip segments: chapter classification plus AniSkip fetch helper
  (`src/core/player/skip-segments.ts`, tested in
  `tests/player-skip-fetch.test.mjs`), floating Skip Intro/Recap/Outro pill
  with `S` hotkey.
- Up Next: floating card with 8-second countdown, Play Now/Cancel, keyboard
  support, auto-play matching release fingerprint on episode change.
- Release memory / Stream Picker v2: per-title release fingerprint persistence,
  Play Best CTA, structured release chips/badges, codec support ranking, full
  release metadata filter matching, and quick filter chips
  (`1080p`, `4K`, `Dual Audio`, `Cached`, `H.264`).
- Not implemented: MP4/MKV keyframe thumbnail previews, background pre-warm of
  the next episode inside the swarm, and a dedicated in-player episode drawer.

## Phase 5 — Audio mastering and GPU cinema shaders

Status: **implemented opt-in Web Audio mastering and WebGL2 shader pipeline**

- `src/core/player/audio-master.ts`: opt-in Web Audio chain with neutral
  bypass, Night mode / clear dialogue (input trim + compressor + vocal-band EQ
  + bass shelf) and Loudness boost with safety compression. CORS/tainted
  cross-origin streams are refused with a clear message instead of breaking
  audio; preferences persist in `localStorage`.
- `src/core/player/video-shaders.ts` + `VideoShaderCanvas.tsx`: opt-in WebGL2
  fullscreen frame pipeline with Off / Cinema sharp / Anime detail / Deband /
  Warm night presets, same-origin/blob/data safety checks, automatic fallback
  when WebGL2 or texture upload is unavailable, and a hidden overlay canvas
  that never blocks controls.
- Settings UI exposes both selects with descriptions.
- Not implemented: Bluetooth A/V delay offset per output device, mono/stereo
  clarity toggle, and Android Media3 `AudioProcessor` parity.

## Phase 6 — Android native player overhaul

Status: **major native improvements complete and compile-verified**

- `MochiStreamPlugin.java` + `MochiPlayerActivity.java`: typed payload now
  carries external addon subtitles (validated HTTPS, up to 30, label/lang),
  `positionKey`, persisted resume positions, and attaches subtitles through
  `MediaItem.SubtitleConfiguration` (VTT/SRT/TTML MIME detection).
- Native touch controls: horizontal drag-scrub with live preview, left-side
  vertical swipe brightness, right-side vertical swipe media volume, double-tap
  ±10 s, long-press 2× speed, PiP, buffered secondary progress, 10,000-step
  seek bar, intro/artwork loader, and tuned `DefaultLoadControl`
  (1.5 s start / 30 s target / 10 s back-buffer).
- Crash-safe position persistence in `SharedPreferences` on stop/background,
  plus saved state/result checkpoint return to the WebView.
- Manifest enables `supportsPictureInPicture`, `resizeableActivity`, and the
  PiP resize configuration changes; PiP button/icon added.
- Verified with `.\gradlew.bat :app:compileDebugJavaWithJavac --offline`
  (`BUILD SUCCESSFUL`).
- Not implemented: Media3 FFmpeg audio decoder extension/libass renderer
  (offline Gradle cache has no FFmpeg extension), in-player Skip Intro/Up-Next
  callbacks, MediaSession/TV D-pad controls, orientation lock/screen lock, and
  the native Night-mode AudioProcessor.

## Phase 7 — Desktop mpv pro tier and iOS

Status: **desktop mpv JSON IPC tier complete; iOS still requires macOS/Xcode
replace-the-player integration**

- `desktop/mpv.mjs`: safe argument builder, named-pipe/TCP path helper,
  WebSocket-free newline JSON IPC parser/correlation, property observation,
  command timeout and cleanup. Unit-tested in `tests/player-mpv.test.mjs`.
- `desktop/main.mjs` + `preload.cjs`: `mochi:start-mpv` / `mochi:stop-mpv`
  handlers spawn mpv via `MpvSession` with IPC server, resume time, title,
  external subtitle files, audio language, fullscreen, and observe
  `time-pos`/`duration`/`pause`/`track-list`/`eof-reached`. Progress events
  stream back to the renderer; `VideoPlayer` wires them to checkpoints,
  Up Next, and progress 100%. The player's "Watch with mpv" setting now uses
  the IPC session for URL streams, with an existing-blob fallback.
- `desktop/package.json` includes `mpv.mjs` in packaged files.
- iOS: unchanged limitation — `MochiStreamPlugin.swift` still presents the
  AVPlayer controller and cannot decode MKV/AC-3/DTS/ASS without adding
  MobileVLCKit or MPVKit on macOS. No Xcode/Apple SDK is available on this
  Windows host, so no iOS change was made or claimed as verified. The local Go
  stream engine and external-subtitle bridge payload are already shared by the
  mobile contract for a future native player swap.

## Verification commands

```powershell
npm run typecheck
npm test
npm run gate:player
npm run fixtures:player
npm run build
npx playwright test tests/e2e/player.spec.ts --config=playwright.player.config.ts --project=desktop --project=mobile --workers=1 --trace=off
# native/stream
$env:Path = "$env:USERPROFILE\scoop\shims;$env:Path"
go test -p 2 ./engine ./cmd/mochi-stream
go vet ./engine ./cmd/mochi-stream
# android
cd android
.\gradlew.bat :app:compileDebugJavaWithJavac --offline
```

Latest verified results are recorded in the final response and in
`docs/audits/player-release-gate.md` / `player-sota-benchmark.md`.
