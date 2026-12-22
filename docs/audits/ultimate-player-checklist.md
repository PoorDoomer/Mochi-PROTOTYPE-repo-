# Mochi Streaming Player — Deep Audit & SOTA Master Checklist

Date: 2026-12-21  
Scope: End-to-end audit of Mochi's streaming & playback stack across **Go Torrent Engine**, **Desktop Media/FFmpeg/MSE Pipeline**, **Desktop/Web Cinema UI**, **Android Media3 Player**, and **iOS AVKit Bridge** — plus the architectural roadmap and measurable benchmark gates required to make Mochi the fastest, cleanest, most addictive open-source streaming player in the world.

---

## 1. Deep Audit of the Current State (Line-by-Line Reality)

Mochi already has a disciplined engineering foundation: clean `PlaybackSession` ownership, finite recovery, private diagnostics, a 14 MB minimal LGPL FFmpeg build, a bounded RAM LRU torrent cache (`memstorage.go`), and a custom Android Media3 Activity with Stremio-style artwork loading.

However, auditing every layer reveals **structural bottlenecks and UX gaps** that currently put Mochi behind mpv/IINA/Infuse/Netflix — and leave massive room to leapfrog Stremio itself.

### 1.1 Torrent & Transport Engine (`native/stream/engine/session.go`, `memstorage.go`, `server/native/torrent.mjs`)

| # | Severity | Confirmed Finding | Evidence | Impact |
|---|---|---|---|---|
| T1 | **Critical** | **Full process & swarm teardown on every episode/stream switch.** `torrentBridge.start()` kills the `mochi-stream` child process (`stop()`), drops DHT routing tables, drops all 50 peers, and discards metainfo — even when switching Ep 1 → Ep 2 inside the **exact same season-pack torrent**. | `server/native/torrent.mjs:96`, `native/stream/cmd/shared/main.go:45-52` | Every episode transition pays a fresh 5–20 s cold swarm penalty instead of < 200 ms instant playback. |
| T2 | **High** | **Only 2 hardcoded UDP trackers; addon-supplied trackers are thrown away.** `streamSearch.ts` strips `sources` (`tracker:...`, `dht:...`) and `session.go` appends only `opentrackr` + `open.demonii`. | `session.go:210-212`, `src/core/streamSearch.ts:30-60` | Slow peer discovery (10–30 s) on anime/niche torrents whose peers live on Nyaa/public/regional trackers. |
| T3 | **High** | **No container head+tail (`moov` / `Cues`) preemptive prioritization.** Engine waits for HTTP Range EOF requests from ffprobe/ExoPlayer before requesting the last 1–2 MiB of MP4/MKV files. | `session.go:250-291`, `session.go:450-455` | Adds an extra 1–4 s cold stall right when the player probes duration/seek tables. |
| T4 | **High** | **No live swarm telemetry reaches the UI.** `Session.Snapshot()` already computes `peers`, `seeders`, `pieces`, `residentBytes`, `receivedBytes`, but no IPC/plugin/HTTP channel surfaces it to Desktop or Mobile. | `session.go:384-390`, `desktop/main.mjs`, `MochiStreamPlugin.java` | Users stare at a static `"Finding torrent metadata…"` spinner with no speed, peer count, or dead-swarm feedback. |
| T5 | **Medium** | **No swarm racing / fast dead-torrent failover.** Single-session lock forces users to wait up to 90 s (metadata) + 30 s (first read) before manually picking another release. | `session.go:247`, `session.go:371`, `Reader.tsx:926-1008` | Dead torrents feel broken instead of self-healing in 3–4 s. |
| T6 | **Medium** | **4K remux buffer starvation & mobile piece thrashing.** Max readahead is 8 MiB (`< 0.8 s` of an 85 Mbps 4K remux); mobile cache is 32 MiB (`2` pieces on a 16 MiB-piece release); download rate capped at 20 MiB/s. | `session.go:190`, `session.go:453`, `cmd/shared/main.go:53` | Rebuffering on high-bitrate 4K streams and repeated re-downloads after minor rewinds on mobile. |

### 1.2 Desktop Media & Codec Pipeline (`server/native/media.mjs`, `FragmentStream.ts`, `useDesktopMedia.ts`, `desktop/main.mjs`)

| # | Severity | Confirmed Finding | Evidence | Impact |
|---|---|---|---|---|
| D1 | **Critical** | **3–4 sequential process spawns before first video byte.** Cold start spawns: (1) `ffprobe` streams, (2) `ffprobe -show_data` extradata, (3) `ffprobe -show_packets` keyframe if resuming > 0.1 s, (4) `ffmpeg` fMP4 muxer. Each opens a fresh loopback HTTP stream and resets torrent readahead. | `server/native/media.mjs:195-298`, `339-393` | 500–2,500 ms unnecessary startup & uncached-seek latency on every single playback start and seek. |
| D2 | **Critical** | **All embedded MKV subtitles are stripped (`-sn`) and ASS/SSA is unsupported.** No embedded subtitle track listing, no extraction, no font attachment extraction, no libass/JASSUB rendering. | `server/native/media.mjs:374`, `scripts/build-desktop-media.mjs:35-40` | Anime (SubsPlease/Nyaa/Judas) and dual-audio MKV releases lose their primary styled subtitles and typesetting completely. |
| D3 | **Critical** | **Every uncached seek & audio switch destroys the entire `<video>` + `MediaSource` + `PlaybackSession`.** Changing `source` URL triggers full React session disposal, `video.load()` (black flash), `ffprobe` keyframe probe, and fresh `ffmpeg` + `MediaSource` creation. | `VideoPlayer.tsx:263-339`, `387-399`, `420-429` | Jarring black screen and 1–3 s stutter on every seek outside the 20 s buffer or when switching Japanese ↔ English audio. |
| D4 | **High** | **Browser-native MP4/WebM torrents still get forced through FFmpeg.** `useDesktopMedia` intercepts every `/api/native-torrent/stream` URL unconditionally, even H.264+AAC MP4s that Chromium plays natively with instant byte-range seeking. | `useDesktopMedia.ts:19-22` | Unnecessary CPU, process spawns, and broken native range-seeking on already-compatible MP4s. |
| D5 | **High** | **No embedded pro decoder (libmpv) & uncoupled external players.** External `mpv`/`vlc` launches fire-and-forget (`stdio: "ignore"`), with zero watch-progress sync, no subtitle handoff, no Mochi HUD, and no next-episode flow. Chromium MSE fails on Hi10P, HDR10+/DV tonemapping, TrueHD/DTS-HD, and non-HEVC-licensed Windows GPUs. | `desktop/main.mjs:303-319`, `server/native/media.mjs:216-219` | Power users leave Mochi for mpv and lose all tracking/binge continuity. |
| D6 | **Medium** | **Single-buffer muxing couples audio switching to video.** Video and audio are muxed into one `SourceBuffer`, so switching audio discards up to 20 s of already-downloaded video frames. | `FragmentStream.ts:67-95`, `media.mjs:354-373` | Slow audio-track switching instead of instantaneous track swap. |

### 1.3 Desktop & Web Player UI/UX (`VideoPlayer.tsx`, `PlayerOptions.tsx`, `Reader.tsx`, `styles.css`)

| # | Severity | Confirmed Finding | Evidence | Impact |
|---|---|---|---|---|
| U1 | **High** | **Dated non-fullscreen chrome & broken seekbar UX.** Controls sit in a chunky opaque block *below* the `<video>` (`max-height: 68dvh`); seekbar is a raw `<input type="range">` with **no buffered-range track**, **no hover timestamp** (preview only appears while dragging and is hardcoded to `left: 50%`!), **no chapter markers**, and **no frame/thumbnail preview**. | `VideoPlayer.tsx:684-748`, `styles.css:4697-4761` | Feels like a 2015 HTML5 demo rather than a cinema player. |
| U2 | **High** | **Single-click vs double-click conflict & missing gestures/shortcuts.** Clicking video toggles play immediately (no double-click fullscreen, no double-tap ±10 s ripple, no hold-for-2× speed, no scroll-wheel volume). Keyboard map only has 6 keys (`Space/K/←/→/M/F`). | `VideoPlayer.tsx:566-597` | Missing basic muscle memory from YouTube, mpv, IINA, and Netflix. |
| U3 | **Critical** | **Zero binge loop (no Auto-Play Next, no Skip Intro/Outro, no Smart Release Matching).** Finishing an episode does nothing; user must manually switch episode, scroll 100+ raw Torrentio rows again, and pick a release every single time. | `Reader.tsx:1410-1428`, `1760-1965`, `VideoPlayer.tsx:608-610` | Massive friction between episodes; kills the "one more episode" addiction loop. |
| U4 | **High** | **Barebones subtitle parser & zero customization.** Naive regex SRT→VTT breaks on BOMs, Windows-1256/Shift-JIS encodings, `{\an8}` tags, ASS/SSA, and multi-line cues; zero font/size/color/shadow/position controls; no Dual Subtitles; no drag-and-drop `.srt/.ass`; no auto-selected preferred subtitle language; global `subtitleOffset` pollutes every other title. | `Reader.tsx:468-511`, `VideoPlayer.tsx:236-262`, `PlayerOptions.tsx:227-379` | Unusable for serious anime, foreign cinema, or language-learning workflows. |
| U5 | **High** | **Raw, noisy Stream Picker.** Dumps ungrouped Torrentio strings into `<details>` blocks; doesn't extract HDR/DV/Atmos/Dual-Audio/Release-Group/Debrid-Cached badges, doesn't collapse duplicates, and doesn't offer a 1-click "Play Best" hero CTA. | `src/core/streamSearch.ts:62-83`, `Reader.tsx:1867-1965` | Decision fatigue before playback even begins. |
| U6 | **Medium** | **No audio mastering or video enhancement.** Quiet 5.1 movie rips have inaudible dialogue + deafening explosions on laptop speakers; no Night Mode DRC, no >100% volume boost, no Bluetooth A/V sync offset, no aspect-ratio fill/zoom, no real-time GPU sharpening/Anime4K shaders. | `VideoPlayer.tsx`, `PlayerOptions.tsx` | Inferior viewing/listening comfort compared to mpv/IINA/Infuse. |

### 1.4 Android Native Player (`MochiPlayerActivity.java`, `MochiStreamPlugin.java`, `build.gradle`, `AndroidManifest.xml`)

| # | Severity | Confirmed Finding | Evidence | Impact |
|---|---|---|---|---|
| A1 | **Critical** | **External addon subtitles are never passed to Android.** `playTorrent()` only passes `url`, `token`, `title`, `resume`, `logo`, `background`. OpenSubtitles/addon tracks are completely unreachable on mobile. | `MochiStreamPlugin.java:83-106`, `Reader.tsx:975-984` | No subtitles on any movie/show lacking embedded MKV subs. |
| A2 | **Critical** | **No FFmpeg audio decoder extension (NextLib / Jellyfin Media3 FFmpeg) & no libass.** Stock Media3 relies solely on OEM platform decoders; AC-3, E-AC-3, DTS, TrueHD, and Opus/FLAC-in-MKV silently fail on many Android phones; ASS/SSA anime subs render unstyled/overlapping. | `android/app/build.gradle:48-51` | Silent video or `"device cannot decode"` errors on mainstream releases. |
| A3 | **High** | **No binge controls, no Skip Intro, no subtitle styling/offset, no audio-language preference.** Exiting the player is required to change episode; no Up-Next countdown; no subtitle sync/size; user's preferred audio/subtitle languages are ignored. | `MochiPlayerActivity.java:267-368`, `802-848` | Clunky round-trip back to WebView between every episode. |
| A4 | **High** | **Missing mobile-native ergonomics & system integration.** No vertical brightness/volume edge-swipe gestures, no horizontal drag-scrub, no hold-for-2× speed, no pinch-to-zoom/aspect-ratio toggle, no Screen Lock, **no PiP** (`supportsPictureInPicture` absent in manifest), no landscape auto-orientation lock, no `MediaSession` (headset/lockscreen/TV D-pad), and SeekBar has no buffered secondary progress & coarse 1,000-step granularity. | `MochiPlayerActivity.java:310-339`, `421-434`, `AndroidManifest.xml:29-31` | Feels far behind mpv-android, Nova, MX Player, and Netflix mobile. |
| A5 | **Medium** | **No crash-safe progress persistence & untuned ExoPlayer LoadControl.** Position only saves in `finish()`; OS process kill loses progress. Default ExoPlayer `DefaultLoadControl` is not tuned for P2P burst reads + 32 MiB cache. | `MochiPlayerActivity.java:859-863`, `961-968` | Lost resume position on memory pressure and unnecessary stalls. |

### 1.5 iOS Native Player (`MochiStreamPlugin.swift`)

| # | Severity | Confirmed Finding | Evidence | Impact |
|---|---|---|---|---|
| I1 | **Critical** | **Bare `AVPlayerViewController` cannot play MKV, AC-3/DTS, or ASS/SSA.** Over 80% of Torrentio streams are MKV — iOS native playback fails outright on them, and lacks custom controls, external subs, gestures, and binge flow. | `ios/App/App/MochiStreamPlugin.swift:58-78` | Effectively non-functional for real torrent libraries on iPhone/iPad without KSPlayer / mpvkit / local HLS remux. |

---

## 2. The Architectural Wedge — How We Make Stremio Look Obsolete

Stremio is popular because of its addon ecosystem, **not** because its player is good. Stremio's player suffers from: slow cold torrent startups, teardown between episodes, mediocre built-in subtitle rendering (broken ASS positioning/fonts), zero release-group memory for auto-play, no dead-swarm racing, no audio dialogue boost, no real-time upscaling/sharpening shaders, no dual-subtitles/language-learning tools, and fragmented mobile/desktop UX.

Mochi can leapfrog Stremio permanently through **six novel architectural decisions**:

1. **Daemonized Multi-Swarm Pre-Warming & Swarm Racing Engine (`mochi-stream` v2)**
   - Keep one persistent `mochi-stream` process alive for the app session (warm DHT routing table + persistent UDP/TCP port + LRU metainfo cache).
   - **Season-Pack Zero-Teardown**: Switching Episode N → N+1 inside the same `infoHash` does **zero** torrent restart — just opens a new reader on `fileIdx` while pre-prioritizing its head (2 MiB) + tail (1 MiB) during Episode N's final 60 seconds!
   - **Head + Tail Pre-Priority**: The instant `GotInfo()` resolves, automatically prioritize the first 2 MiB (`ftyp`/`moov`/`EBML`) and last 1 MiB (`moov`/`Cues`) of the target file so container probing & seek tables resolve on the very first round-trip.
   - **Swarm Racing**: When starting playback (or Auto-Play), race the top 2–3 ranked releases' tracker/DHT peer handshake in parallel (bounded, zero extra media bytes); the first release to verify peers + deliver its container header wins, and the losers cancel immediately. Dead torrents self-heal in `< 3.5 s`.
   - **Live Swarm HUD API**: Stream lightweight JSON telemetry (`peers`, `seeders`, `downBps`, `cacheFill`, `activePieces`, `headTailReady`) over loopback SSE/WebSocket so Desktop & Mobile show real-time connection physics instead of a blind spinner.

2. **Zero-Flash Single-Pass Pipeline + Optional Embedded `libmpv` Pro Engine**
   - **Direct-Play Fast Path**: Inspect magic bytes / `moov` in-memory (or a single combined `ffprobe` call with `-show_format -show_streams -show_data -show_chapters` — **1 spawn instead of 3!**). If the file is already browser-native MP4/WebM with compatible audio, bypass FFmpeg completely and stream straight from loopback with native range-seeking!
   - **Persistent Dual-Buffer MSE (`FragmentStream` v2)**: Never unmount `<video>` or `MediaSource` on seek or audio switch. Keep the last rendered frame frozen cleanly on-screen, call `SourceBuffer.abort()`, reset `timestampOffset`, and start appending from the new keyframe — **zero black flash**. Separate video & audio `SourceBuffer`s so switching audio languages never drops or re-downloads video frames!
   - **Embedded `libmpv` / JSON-IPC Pro Mode (Desktop)**: Offer a first-class embedded `mpv` backend (attached cleanly via IPC socket + transparent/native overlay or render bridge) that keeps **Mochi's exact UI, progress checkpoints, Up-Next, Skip Intro, and subtitles** while unlocking 100% of codecs (Hi10P, DV/HDR10+ tonemapping, TrueHD/DTS-HD, AV1 hwdec), native `libass`, and GPU shaders (**Anime4K / FSRCNNX / KrigBilateral**).

3. **Cinema + Language-Learning Subtitle Engine (Mochi's Signature Superpower)**
   - **Embedded MKV Subtitle & Font Extraction**: Replace `-sn` with on-demand subtitle track enumeration & streaming extraction (SRT/WebVTT/ASS/SSA + embedded TTF/OTF attachments) right from the local torrent stream.
   - **Full ASS/SSA Typesetting**: Render styled anime signs, karaoke, positioning, and embedded fonts via **JASSUB (libass WebAssembly)** on Desktop and **libass (mpv / Media3-libass)** on Android/iOS.
   - **Dual Subtitles + Click-to-Lookup**: Display two subtitle tracks simultaneously (e.g., Japanese + English) with independent sizing/positioning and tap-a-word pause + dictionary lookup — unifying Mochi's Reader and Player into one coherent craft.
   - **Zero-Friction Subtitle Hygiene**: Auto-detect character encodings (`chardet`/UTF-8/Windows-1256/Shift-JIS/CP1252), per-release sync offset memory, instant `G`/`H` ±100 ms tap-to-sync, drag-and-drop local `.srt`/`.vtt`/`.ass`, and automatic preferred-language selection across episodes.

4. **Addictive Zero-Friction Binge Engine ("Netflix on P2P")**
   - **Release Fingerprint Memory**: Remember the user's chosen release signature per show (`releaseGroup` + `resolution` + `codec` + `audioTags` + `dualAudio`, e.g., `SubsPlease · 1080p · HEVC`). On Episode N+1, Mochi auto-picks the exact matching release with one click (or zero clicks in Auto-Play) so subtitles, audio language, and quality stay 100% consistent across a 500-episode series.
   - **Pre-Buffered Seamless Next Episode**: At 60 s remaining (or when Outro begins), silently resolve Ep N+1's matching stream, pre-warm its torrent metadata + first 4 MiB, and display an unobtrusive floating **Up Next** card with artwork + countdown + instant "Play Now" / "Cancel" button — on **both Desktop and Android**.
   - **Skip Intro / Recap / Outro / Credits**: Integrate **AniSkip** (MAL IDs — Mochi already has MAL IDs!), **IntroDB**, and MKV chapter markers (`Opening`, `OP`, `Ending`, `ED`, `Recap`, `Preview`) into timeline segments + a floating `Skip Intro` pill (keyboard `S`, optional hands-free auto-skip).

5. **Cinema Audio Mastering & Real-Time GPU Video Shaders**
   - **Web Audio API Mastering Chain** (Desktop/Web) + **Media3 AudioProcessor** (Android):
     - **Night Mode / Dialogue Boost**: Broadcast-grade `DynamicsCompressorNode` + vocal-band EQ (`1.5–4 kHz` gentle lift) so quiet cinema dialogue is crystal clear without explosive action spikes.
     - **Volume Boost (100% → 300%)** with soft-clip limiter for quiet rips.
     - **Bluetooth A/V Sync Offset** (`-500 ms` to `+500 ms`) remembered per audio output device.
   - **WebGL2 Cinema Shader Pipeline** (reusing `src/core/reader/shader-pipeline.ts` architecture):
     - Contrast-Adaptive Sharpening (CAS), lightweight Anime4K line-art restore, debanding, dark-room warm tone, ambient edge-color cinema glow, and aspect-ratio crop/fill/zoom (`16:9`, `21:9`, `4:3`, `Fit`, `Fill`).

6. **Headless `@mochi/player-core` & Cross-Platform Parity Contract**
   - Extract a zero-framework TypeScript core (`packages/player-core/`) mirroring `@mochi/reader-core`:
     - Pure playback state machine & intent/recovery policy
     - Release parser, normalizer, deduplicator, codec/HDR/audio scorer & **Release Fingerprinter**
     - Subtitle parser (SRT/VTT/ASS/SSA), encoding normalizer, cue rebasing & dual-track scheduler
     - Timeline segment engine (chapters + AniSkip/IntroDB skip windows + seek-bar buffer/marker model)
     - Private playback telemetry & SOTA benchmark gate assertions
   - Define one typed **Native Player Bridge Contract** (JSON payload in, live events + checkpoints out) shared by Desktop, Android, and iOS so external subtitles, audio prefs, skip segments, episode queue, and progress sync work identically on every platform.

---

## 3. Hard SOTA Benchmark Targets (The Release Gate)

Every architectural claim must be backed by automated, reproducible measurements in `npm run benchmark:player:sota` and enforced by `npm run gate:player` (matching `gate:reader`).

| # | Metric | Current Measured Baseline | SOTA Target (Gate Threshold) | Why This Beats Stremio |
|---|---|---:|---:|---|
| B1 | **Cold Direct/HLS TTFF (fast)** | 17.6 ms direct / 111.5 ms HLS | **≤ 25 ms direct / ≤ 90 ms HLS** | Instant play on cached/debrid streams |
| B2 | **Cold Local-Seed Torrent → First Decoded Frame (Desktop)** | ~900–2,000 ms (4 spawns + cold DHT) | **≤ 350 ms p50 / ≤ 500 ms p95** | Warm daemon + 1-pass probe + head/tail priority |
| B3 | **Same-Season-Pack Episode Switch (Ep N → Ep N+1)** | Full teardown (5–20 s real swarm) | **≤ 150 ms p50 (pre-warmed) / ≤ 400 ms cold** | Zero torrent teardown + pre-buffered first 4 MiB |
| B4 | **Cached Seek → Presented Frame (p95)** | 24.9 ms direct / 39.7 ms HLS | **≤ 25 ms direct / ≤ 35 ms HLS / ≤ 50 ms MSE** | Zero black flash, persistent `MediaSource` |
| B5 | **Uncached Desktop Torrent Seek → Presented Frame (p95)** | ~1,200–3,000 ms + full black flash | **≤ 450 ms p50 / ≤ 750 ms p95, 0 black flashes** | Persistent MSE + keyframe index cache + no `<video>` reset |
| B6 | **Audio Track Switch Latency (Desktop)** | ~1,500–3,000 ms + video reload | **≤ 300 ms, 0 dropped video buffers** | Separate video/audio `SourceBuffer`s |
| B7 | **Dead-Swarm Auto-Failover Time** | 30–90 s manual retry | **≤ 4,000 ms automatic race/failover** | Parallel top-2 handshake racing |
| B8 | **4K High-Bitrate (80 Mbps) Sustained Rebuffer Ratio** | Starves at 8 MiB readahead (<0.8 s) | **0.00% rebuffers** on localhost/fast seed | Adaptive bitrate-aware readahead (up to 32 MiB) + 128 MiB desktop / 64 MiB mobile LRU |
| B9 | **HUD / Scrub / Gesture Frame Rate** | Unmeasured (React re-renders on `timeupdate`) | **≥ 58 fps p95, ≤ 4 ms main-thread per frame** | rAF scrub bar + decoupled HUD state |
| B10 | **Long-Session Soak (1,000 seeks + 50 track swaps + 20 episode switches)** | Existing session soak covers basic lifecycle | **0 leaked listeners, 0 leaked timers, 0 orphan ffmpeg/go procs, flat RSS ±5%** | Automated `soak:player:sota` gate |
| B11 | **Codec & Subtitle Matrix Pass Rate** | Desktop: no MKV subs, no ASS; Android: no AC-3/DTS/external subs; iOS: no MKV | **Desktop 100% (MSE + libmpv), Android 100% (Media3+FFmpeg+libass+external subs), iOS MKV+subs** | Plays literally every real-world anime & movie release |
| B12 | **Subtitle Parse + Sync Overhead (5,000-cue ASS/SRT)** | Naive regex, no ASS | **≤ 15 ms parse, ≤ 0.5 ms per-frame lookup** | Binary-search cue index + off-thread ASS render |

---

## 4. Phased SOTA Execution Checklist

Each phase ships with typecheck, unit tests, browser/native regressions, updated benchmarks, and zero security regressions (preserving loopback-only capabilities, private-peer blocklists, CSP, and no shell interpolation).

### Phase 0 — Headless `@mochi/player-core` & Permanent `gate:player` Harness
- [ ] Extract `packages/player-core/` (zero framework deps, native TS/ESM, mirroring `packages/reader-core/`):
  - [ ] `state-machine.ts`: pure playback phase, play-intent, recovery budget, and checkpoint arbitration.
  - [ ] `release-parser.ts`: structured release metadata parser (resolution, HDR10/HDR10+/DV/HLG, codec + 10-bit/Hi10P, audio codec/channels/Atmos/Dual-Audio, release group, source type REMUX/BluRay/WEB-DL, cached-debrid vs P2P, language flags, duplicate collapsing).
  - [ ] `release-fingerprint.ts`: per-series release fingerprint scorer so Episode N+1 automatically matches the user's chosen release group, quality, and audio profile.
  - [ ] `subtitles.ts`: real SRT / WebVTT / ASS / SSA parser, BOM & encoding normalizer (UTF-8 / Windows-1256 / Shift-JIS / CP1252 fallback), binary-search cue index, per-source offset rebasing, and dual-subtitle merge model.
  - [ ] `segments.ts`: unified timeline segments (chapters + AniSkip + IntroDB + Credits/Up-Next trigger windows).
- [ ] Add `scripts/benchmark-player-sota.mjs` (`npm run benchmark:player:sota`) + `scripts/gate-player.mjs` (`npm run gate:player`):
  - [ ] Measures TTFF, cached/uncached seek p95, audio switch, subtitle parse, release ranking throughput, and 1,000-seek/20-episode soak invariants.
  - [ ] Writes `docs/audits/player-sota-benchmark.{json,md}` and fails CI on any threshold regression.
- [ ] Add deterministic multi-track MKV + ASS + AC-3 + chapter test fixtures (`scripts/generate-player-fixtures.mjs`).

### Phase 1 — Torrent Engine Hyper-Optimization (`native/stream/`, `server/native/torrent.mjs`)
- [ ] **Persistent daemon architecture**: keep one `mochi-stream` process alive across stream switches (warm DHT table, stable UDP/TCP listen port, persistent peer/metainfo LRU cache of recent 16 infoHashes).
- [ ] **Multi-torrent slot support (up to 2 active swarms)**:
  - [ ] Active playback swarm + background pre-warm / race slot sharing one global RAM budget (`memstorage.go` already supports shared `Capacity`!).
  - [ ] **Season-pack zero-teardown**: switching `fileIdx` within the same `infoHash` reuses the existing swarm & connected peers with zero restart.
- [ ] **Head + Tail Pre-Prioritization**: on `GotInfo()`, immediately prioritize the first 2 MiB and last 1 MiB of the selected video file (plus any adjacent MKV cue/header pieces) before the first HTTP request arrives.
- [ ] **Validated tracker expansion**: preserve validated public `udp://` / `https://` trackers from addon `sources` (filtered through `privatePeers` + scheme/host allowlist + bounded to 8 trackers) alongside a curated healthy default set, while keeping webseeds & private IPs strictly blocked.
- [ ] **Adaptive bitrate-aware readahead & tiered cache budgets**:
  - [ ] Dynamically scale readahead from 2 MiB up to 32 MiB based on measured consumer read rate (`bytes/sec × 4 s`), clamped to `cacheCapacity / 2`.
  - [ ] Raise default cache budgets: Desktop **128 MiB** (configurable 64–256 MiB), Mobile **64 MiB** (adaptive to device RAM class, min 32 MiB), and raise download limiter default to **50 MiB/s** (uncapped for local/LAN gigabit).
  - [ ] **Pin container header + tail pieces** in `memstorage.go` so the LRU never evicts `moov`/`Cues` during long movies (eliminates seek-table re-downloads!).
- [ ] **Live Swarm Telemetry Stream**: expose `GET /stats` (capability-protected loopback SSE/JSON) reporting `peers`, `seeders`, `downBps`, `upBps`, `residentBytes`, `cacheCapacity`, `headTailReady`, `readaheadBytes`, and `pieceBitmap` (downsampled 200-bin progress map for the timeline!).
- [ ] **Swarm Racing & Fast Failover**: when auto-playing or clicking a torrent, optionally race the top 2 releases' peer discovery for up to 3.5 s and auto-failover if 0 peers connect or metadata stalls.
- [ ] Go race tests + long-read 4K throughput benchmark verifying B2, B3, B7, B8.

### Phase 2 — Desktop Zero-Flash Persistent MSE & Single-Pass Pipeline (`server/native/media.mjs`, `FragmentStream.ts`, `VideoPlayer.tsx`)
- [ ] **Direct-Play Bypass**: fast probe detects browser-native MP4/WebM with compatible video + audio + no embedded-sub extraction needed → streams straight from loopback without spawning FFmpeg (instant native range seeking!).
- [ ] **Collapse 3 `ffprobe` spawns into 1**: combine format, streams, chapters, embedded subtitles, and video extradata into a **single** `ffprobe` invocation (or parse MKV EBML/MP4 `moov` header directly in Node/Go in `< 10 ms`!).
- [ ] **In-Memory Keyframe Index Cache**: cache MKV `Cues` / MP4 `stss` keyframe timestamp → byte-offset table per file on first inspect so uncached seeks compute the exact keyframe in **`< 1 ms` with ZERO `ffprobe` spawn!**
- [ ] **Zero-Flash Persistent `MediaSource` (`FragmentStream` v2)**:
  - [ ] Keep one `MediaSource` and `<video>` mounted across uncached seeks (freeze last decoded frame during seek, `SourceBuffer.abort()`, update `timestampOffset`, append new keyframe segment — **0 black flashes**).
  - [ ] **Split Video & Audio `SourceBuffer`s**: separate video-copy stream and audio stream so switching audio languages (or audio transcode) **never flushes or re-downloads buffered video** (`≤ 300 ms` seamless switch!).
  - [ ] **Smooth Backpressure**: replace coarse `timeupdate` wakeups with a `requestAnimationFrame` / 100 ms buffer-level check and adaptive forward goal (25 s normal, 40 s smooth, 12 s data-saver).
- [ ] **Preserve hardware decode & codec verification**: probe `navigator.mediaCapabilities.decodingInfo()` (power-efficient + smooth) for H.264/HEVC/HEVC-10bit/AV1/VP9 so stream ranking knows real GPU hardware support, not just `MediaSource.isTypeSupported`.

### Phase 3 — Universal Subtitle & Language-Learning Engine
- [ ] **Embedded MKV Subtitle & Font Extraction (`server/native/media.mjs` + `scripts/build-desktop-media.mjs`)**:
  - [ ] Enable `subrip`, `ass`, `webvtt`, `mov_text` demux/decoders in the minimal LGPL FFmpeg build.
  - [ ] Enumerate all embedded subtitle streams (`language`, `title`, `codec`, `forced`, `default`) during the single probe pass.
  - [ ] Stream-extract selected embedded subtitle track (and attached `.ttf`/`.otf` fonts for ASS/SSA) on demand via capability-protected loopback route.
- [ ] **Full ASS/SSA Renderer (Desktop/Web)**:
  - [ ] Integrate **JASSUB** (WebAssembly `libass` running in a Web Worker with `OffscreenCanvas`, lazy-loaded only when an ASS/SSA track is selected so initial bundle stays tiny).
  - [ ] Full support for anime typesetting, signs, karaoke, margins, collisions, and embedded MKV fonts.
- [ ] **Custom Subtitle Compositor & Styling** (for SRT/VTT & plain cues):
  - [ ] Replace browser-inconsistent `::cue` with a crisp, GPU-composited subtitle overlay layer supporting: font family, font size (`60%–200%`), weight, color, outline/drop-shadow, background box opacity, vertical position (`0–25%`), and safe-area avoidance when HUD is visible.
- [ ] **Dual Subtitles + Tap-to-Lookup**:
  - [ ] Allow selecting a **Primary** + **Secondary** subtitle track simultaneously (top/bottom or stacked), independently styled.
  - [ ] Click/hover any subtitle word → auto-pause + instant dictionary/Wiktionary/copy/bookmark popover, resume on dismiss!
- [ ] **Smart Subtitle Hygiene**:
  - [ ] Automatic encoding detection (UTF-8, Windows-1256, Shift-JIS, EUC-KR, CP1252) on fetched/dropped files.
  - [ ] Remember preferred subtitle language (`videoSubtitleLanguage`, `videoSecondarySubtitleLanguage`, `preferForcedSubtitles`) and auto-select best match on every episode (hash-match / release-name similarity score!).
  - [ ] Scope `subtitleOffset` **per media/source** (never leak +1.5 s into another show!), with `G`/`H` ±100 ms hotkeys + "Tap when they speak" 1-click auto-sync helper.
  - [ ] Drag-and-drop local `.srt`/`.vtt`/`.ass`/`.ssa` directly onto the video stage.

### Phase 4 — Addictive Cinema UI/UX & Binge Engine (Desktop/Web)
- [ ] **True Cinema Canvas & Floating Glass HUD**:
  - [ ] Full-bleed edge-to-edge theater mode (picture fills 90–100% of viewport with floating translucent top bar — title, episode badge `S1 · E4`, swarm pill `14.2 MB/s · 38 peers`, back button — and floating bottom scrub/transport dock that smoothly fades out after 2.4 s of inactivity).
  - [ ] Zero React re-render spam on `timeupdate`: drive seekbar progress, buffered segments, and clock via direct ref/CSS custom-property updates at 60 fps.
- [ ] **SOTA Interactive Timeline**:
  - [ ] Multi-layer scrub track: played fill + **buffered ranges** + **torrent downloaded piece bitmap** + **chapter/intro/outro colored segments**!
  - [ ] Cursor-tracking floating preview bubble (follows pointer X, clamped to edges) showing **exact timestamp + chapter title** (plus keyframe thumbnail preview when available from local/FFmpeg frame grab or addon sprites!).
  - [ ] Click-drag anywhere on timeline with smooth inertia, snapping subtly to chapter/intro boundaries.
- [ ] **Fluid Gestures & Complete Power-User Keyboard Map**:
  - [ ] Disambiguate single-click (200 ms play/pause) vs double-click (fullscreen) on desktop; double-tap left/right halves on touch for cumulative `-10s / -20s / -30s` & `+10s / +20s / +30s` with animated ripple HUD!
  - [ ] **Hold-for-2× Speed**: press-and-hold video (or hold `Space` > 350 ms) for instant 2× fast-forward with subtle pill (`2× »`); release snaps back to normal speed.
  - [ ] Mouse-wheel over video adjusts volume (with transient HUD indicator); pinch / `A` cycles Aspect Ratio (`Fit`, `Fill / Crop`, `16:9`, `21:9`, `4:3`).
  - [ ] Full keyboard map + `?` overlay cheat sheet: `Space/K` play, `J/L` ±10s, `←/→` ±5s, `↑/↓` volume, `0–9` jump 0–90%, `,`/`.` frame-step, `F` fullscreen, `T` theater, `M` mute, `C` toggle subtitles, `V` cycle subtitle track, `B` cycle audio track, `G/H` sub sync ±100ms, `[`/`]` speed, `A` aspect, `S` skip intro, `Shift+N`/`Shift+P` next/prev episode, `I` live Stats-for-Nerds HUD.
- [ ] **Binge Engine ("Zero-Click Continuity")**:
  - [ ] **Skip Intro / Recap / Outro**: fetch segments from **AniSkip** (for anime MAL IDs) + **IntroDB** + MKV chapters; render floating `Skip Intro [S]` button and optional `Auto-Skip Intros` setting.
  - [ ] **Floating Up-Next Overlay**: at outro start or final 30 s, pre-resolve + pre-warm Ep N+1's matching release in the background and show a sleek corner card (episode still/artwork, title, 8 s countdown ring, `Play Next`, `Cancel`). Clicking `Play Next` transitions in `< 300 ms` without leaving fullscreen!
  - [ ] **In-Player Episode Drawer & Source Switcher**: slide-over drawer to jump to any episode or swap torrent release **without exiting the player**.
- [ ] **Stream Picker v2 (1-Click Clarity)**:
  - [ ] Hero **"Play Best"** button at top using `release-fingerprint` + device `mediaCapabilities` + cached-debrid/peer health.
  - [ ] Clean structured cards with pill badges (`4K DV`, `1080p`, `HEVC 10-bit`, `Atmos 7.1`, `Dual Audio`, `⚡ Cached`, `🌱 201 peers`, `2.4 GB`, `[SubsPlease]`), quick filter chips (`1080p`, `4K`, `Dual Audio`, `Cached`, `H.264`), and duplicate collapsing.
  - [ ] **Live Loading Stage (`MediaLoadingScreen` v2)**: show real-time stage progression (`Finding peers → 18 connected · 11.4 MB/s → Buffering header → Ready`), plus an instant `"Switch to #2 release"` button if startup exceeds 5 s.

### Phase 5 — Audio Mastering & GPU Cinema Shaders
- [ ] **Web Audio API Audio Engine** (`src/core/player/audio-engine.ts`, opt-in attach without breaking CORS/tainted streams):
  - [ ] **Night Mode / Dialogue Boost** preset (multiband/broadband `DynamicsCompressorNode` + gentle `1.5–4 kHz` peaking EQ + sub-bass tame).
  - [ ] **Volume Boost (100%–300%)** with `GainNode` + brickwall safety limiter.
  - [ ] **Bluetooth Audio Delay Sync** (`-500 ms` to `+500 ms`, persisted per device).
  - [ ] **Mono / Stereo Clarity** toggle for broken single-channel rips.
- [ ] **WebGL2 Real-Time Cinema Post-Processing** (`src/core/player/video-shaders.ts`, toggleable, zero overhead when off):
  - [ ] Contrast-Adaptive Sharpening (**CAS**) & lightweight **Anime4K** line-art restore shader for 720p/1080p anime on 4K displays.
  - [ ] Debanding pass (eliminates 8-bit dark-scene banding in anime!).
  - [ ] Warm night-cinema tint, brightness/contrast/saturation micro-tuning, and subtle ambient cinema glow behind letterboxed frames.

### Phase 6 — Android Native Player SOTA Overhaul (`android/`)
- [ ] **Codec & Subtitle Parity (`android/app/build.gradle`)**:
  - [ ] Bundle **NextLib / Media3 FFmpeg audio decoder extension** (`RenderersFactory` with `EXTENSION_RENDERER_MODE_PREFER`) so AC-3, E-AC-3, DTS, DTS-HD, TrueHD, FLAC, Vorbis, Opus, and ALAC decode natively on 100% of Android devices!
  - [ ] Integrate **libass-android** (or ExoPlayer-libass / Media3 subtitle renderer upgrade) for true styled ASS/SSA anime subtitles + embedded MKV fonts.
- [ ] **External Addon Subtitles + Styling + Sync (`MochiStreamPlugin.java`, `MochiPlayerActivity.java`)**:
  - [ ] Pass resolved external subtitle tracks (`url`, `lang`, `label`) + user's preferred audio/subtitle languages + subtitle style prefs + per-source offset + skip segments + next-episode metadata into `MochiPlayerActivity` via typed JSON contract.
  - [ ] Attach external VTT/SRT/ASS subtitles dynamically via `MediaItem.SubtitleConfiguration` (with loopback proxy or validated HTTPS fetch) + in-player **Subtitle Offset (`±0.1s`)**, **Subtitle Size/Position**, and **Dual Subtitles** support!
- [ ] **Mobile-Native Touch Ergonomics**:
  - [ ] **Left-edge vertical swipe** → Brightness (with smooth pill HUD); **Right-edge vertical swipe** → Volume (with pill HUD).
  - [ ] **Horizontal swipe anywhere** → Precision scrub with live timestamp + delta (`+0:42`) preview.
  - [ ] **Double-tap left/right** → cumulative ±10 s (`+10s → +20s → +30s`) with circular ripple animation.
  - [ ] **Long-press anywhere** → instant **2× speed** boost (`2× »` top pill), release returns to previous speed.
  - [ ] **Pinch-to-zoom / Aspect Ratio cycle** (`Fit`, `Zoom/Fill` for 20:9 notched phones, `Stretch`, `16:9`).
  - [ ] **Screen Lock** button (prevents accidental touches while watching in bed; tap lock badge to unlock).
- [ ] **In-Player Binge Flow & System Integration**:
  - [ ] **Skip Intro / Outro** floating pill + **Up-Next Episode** countdown overlay right inside `MochiPlayerActivity` (triggers next episode via bridge callback or seamless playlist swap without bouncing back to WebView!).
  - [ ] **Picture-in-Picture (PiP)** (`android:supportsPictureInPicture="true"`, `smallestScreenSize|screenLayout` in `AndroidManifest.xml`, `enterPictureInPictureMode` with video aspect ratio + play/pause/skip `RemoteAction`s).
  - [ ] **Auto-Landscape + Orientation Lock** toggle (`SENSOR_LANDSCAPE` / portrait-for-vertical-video / lock).
  - [ ] **`MediaSession` integration** (Bluetooth headset play/pause/next, lockscreen media card, Android TV D-pad navigation).
  - [ ] **Crash-Safe Checkpoints & Tuned Buffering**: persist position every 5 s via shared preferences/SQLite callback (survives OS process kill!), tune `DefaultLoadControl` for P2P streaming (fast 1.5 s start, 30 s target, 10 s back-buffer), upgrade `SeekBar` to 10,000 steps + `setSecondaryProgress()` for buffered range, and add a toggleable **Stats-for-Nerds / Swarm HUD** (peers, MB/s, video/audio codec, dropped frames, cache MB).
- [ ] **Night Mode / Dialogue Boost AudioProcessor** on Android ExoPlayer (`AudioSink` loudness enhancer / DRC).

### Phase 7 — Desktop Pro Tier (`libmpv`) & iOS Real MKV Player
- [ ] **Desktop Embedded `libmpv` / `mpv` IPC Pro Engine**:
  - [ ] Bundle or auto-detect `mpv` and drive it via `--input-ipc-server` JSON IPC (and native window/render embedding where supported) instead of fire-and-forget `spawn`.
  - [ ] Bi-directional sync: Mochi receives live `time-pos`, `duration`, `track-list`, `pause`, `eof-reached` (writes checkpoints + triggers Up-Next + Skip Intro!) and hands over external subtitles, preferred audio/sub languages, resume time, and Anime4K GLSL shaders automatically.
- [ ] **iOS Real Container & Codec Support (`ios/App/App/`)**:
  - [ ] Replace bare `AVPlayerViewController` with **KSPlayer** (FFmpeg + Metal + libass, MIT/LGPL) or **MPVKit** so MKV, HEVC 10-bit, AC-3/DTS, ASS/SSA, external subtitles, gestures, PiP, and Up-Next work natively on iPhone/iPad.
  - [ ] Fallback for Apple-only minimal builds: local Go/FFmpeg fMP4 HLS loopback adapter so AVPlayer can still play MKV containers without external frameworks.
- [ ] **Casting & Multi-Device Continuity** (stretch / v5):
  - [ ] Chromecast / AirPlay / DLNA local handoff with explicit capability checks and remote playback state sync.

---

## 5. Priority Order (Maximum Impact First)

If executing sequentially to hit SOTA as fast as possible:

1. **Phase 0 + Phase 1 (Torrent Daemon + Head/Tail + Season-Pack Reuse + Telemetry + Swarm Racing)** — immediately cuts real-world P2P startup from 10–25 s to 1–3 s and episode switches to `< 200 ms`.
2. **Phase 2 (Single-Probe + Keyframe Cache + Zero-Flash Persistent MSE + Direct-Play Bypass)** — eliminates black flashes, cuts desktop seek latency by 4–6×, makes audio switches instant.
3. **Phase 3 (Embedded MKV Subs + JASSUB ASS/SSA + Dual Subs + Auto-Sync + Styling)** — removes the #1 anime/cinema blocker and creates a signature feature Stremio doesn't have.
4. **Phase 4 (Cinema Glass HUD + Gestures + Skip Intro + Up-Next + Release Fingerprinting + Stream Picker v2)** — makes the player genuinely *addictive*.
5. **Phase 6 (Android Media3 FFmpeg + External Subs + Gestures + PiP + Up-Next)** — brings mobile from basic prototype to best-in-class native player.
6. **Phase 5 (Dialogue Boost DRC + WebGL2 Anime4K/CAS Shaders)** — cinema polish that makes users refuse to go back to any other player.
7. **Phase 7 (Desktop `mpv` IPC Pro Tier + iOS KSPlayer/MPVKit)** — 100% codec/platform perfection.
