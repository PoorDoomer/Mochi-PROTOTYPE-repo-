# Mochi Project Apex: playback and Torrentio research

Research date: 2026-10-12. This is source/documentation research, not a benchmark or a claim of superiority. Research was collected before implementation; see [the final implementation](player.md). Public source URLs were fetched during this task unless an access limitation is stated.

## Original application

The inspected app uses React, an HTML video element, lazy hls.js, a Worker API, and an isolated Electron/Node torrent worker. Installed versions were hls.js 1.7.3 and Electron 44.7.0. `src/features/VideoPlayer.tsx` currently identifies HLS by a `.m3u8` URL suffix, uses 30 seconds of forward buffer, a 60-second maximum forward target and 30 seconds of back buffer, and enables hls.js workers. Its fatal HLS error callback currently reports failure immediately. The source cleanup destroys HLS, pauses video, removes `src`, and calls `load()`.

The native torrent bridge already uses an isolated child process and a capability-protected local HTTP endpoint. A player redesign should preserve those boundaries. Progressive HTTP video and a single torrent file do not have an adaptive bitrate ladder unless the provider supplies alternate representations.

## Engine comparison and choices

| Engine/platform | Evidence from public implementation | Useful choice for Mochi | Limits |
| --- | --- | --- | --- |
| hls.js | EWMA throughput estimates, different headroom for keeping/downshifting versus upshifting, buffer-aware level choice, load policies, typed errors, worker transmuxing and explicit media-error recovery. | Keep it for clear HLS on MSE-capable browsers. Add a bounded app-level recovery controller, quality selection and optional resolution/decode-pressure caps around its existing ABR. | `maxBufferSize` is not a hard process-memory ceiling: the guaranteed forward-duration target can exceed it, and decoder/GPU allocations are separate. MSE cannot decode arbitrary codecs. |
| Shaka Player | Default ABR uses EWMA bandwidth samples and switching hysteresis; distinct manifest/segment/license retry policies; configurable forward/back buffers, stall/gap handling, quota recovery and rate-limited MediaSource recovery. | Lazy-load for DASH and, separately, explicitly authorized EME integrations. It is a practical route to DASH without writing another manifest/demux/DRM stack. | Adds code size and integration surface. A supported key system does not grant a license or access to a streaming service. |
| dash.js | Its current dynamic mode switches between throughput-based selection and BOLA buffer-based selection. Additional rules address insufficient buffer, abandoned slow requests, dropped frames, switch history, L2A and LoL+. | Useful research/benchmark comparison for DASH. Select one DASH engine for production rather than bundling Shaka and dash.js for the same task. | BOLA/L2A/LoL+ are not a universal win; live, low-latency and VOD objectives differ. No player manufactures missing encodings. |
| Native Apple playback / AVPlayer | `timeControlStatus` separates playing, paused and waiting. `automaticallyWaitsToMinimizeStalling` may delay startup/resume. A zero `preferredForwardBufferDuration` leaves buffering to the system; higher values use more resources. `preferredPeakBitRate` is a requested bandwidth limit. | Prefer browser-native HLS when supported on Apple browsers. A future native Apple adapter can expose AVPlayer item/access-log metrics through the same player contract. | Browser JavaScript does not expose every AVPlayer property. Native HLS ABR cannot be controlled like hls.js. Actual Apple hardware/Safari checks remain necessary. |
| Android Media3/ExoPlayer | AdaptiveTrackSelection considers bandwidth and buffered duration before increasing/decreasing quality. LoadControl distinguishes local/remote startup and rebuffer thresholds. LoadErrorHandlingPolicy distinguishes retry, location fallback and track exclusion. PlaybackStats separates startup, seeking, pause and rebuffering. | Use these state/metric principles now. Use an actual Media3 adapter when adding native Android playback, rather than describing a WebView as Media3. | It requires native implementation and device verification. A WebView APK does not prove Media3 decoder behavior. |
| mpv/libmpv | Native decoder/output integration, supported-hardware probing with fallback, demux cache limits, separate cache-pause behavior, asynchronous commands, observed properties and an event queue that clients must drain. | Keep mpv as an explicit external-player option. If later embedding libmpv, expose one bounded session through a native adapter and keep event processing/render callbacks away from React. | Embedding requires platform surfaces, graphics interoperability, lifecycle integration and separate packaging/license review. Launching installed mpv does not prove embedded-player performance. |
| VLC/libVLC | Separate input/decoder/output clocks and threads, hardware decoder paths, frame-drop constraints for stateful codecs, retain/release rules and asynchronous stopping in current source. | Keep VLC as an explicit codec/container fallback. Its clock, flush and release discipline is relevant to app session ownership. | Current master APIs can differ from stable VLC releases; choose and pin an SDK if embedding. Do not treat custom frame copying as free. |

### Recovery and lifecycle

1. Keep one active decoder/engine per source generation. Every async import, fetch, engine event, recovery timer and native response must carry the generation and ignore superseded work.
2. Let engines perform their ordinary fragment/manifest retries. Do not add an outer retry for every nonfatal event.
3. For fatal HLS network failures, consider a bounded restart only for transient failures. Authentication failures, unsupported content, malformed manifests and exhausted retries need specific recovery actions rather than an infinite loop.
4. hls.js documents `recoverMediaError()` as resetting MediaSource and resuming the last playhead. Use it when the media element is in an error state, with a cooldown and a finite per-session budget.
5. Preserve position, playback intent, rate, volume and selected language across a legitimate source/engine restart. Recovery must not start playback that the user paused.
6. Classify startup, seek-buffering and rebuffering separately. A waiting event while paused, or at the end of content, is not a rebuffer incident. For live playback use `seekable` ranges and the live edge rather than assuming a finite duration.
7. Destroy engine listeners, timers, SourceBuffers/object URLs, pending fetches and owned native sessions on replacement/unmount. Save progress once at the ownership boundary, not from stale session callbacks.

### ABR and buffering

hls.js currently documents EWMA fast/slow half-lives and asymmetric bandwidth factors. Shaka documents a switching interval and different upgrade/downgrade targets. Media3 delays quality increases until sufficient media is buffered. These all demonstrate a shared principle: estimate throughput conservatively, downshift promptly when needed, and require stability before increasing quality.

Use explicit user profiles such as Balanced, Save data and Prioritize smoothness. Change conservative caps/targets and report the resulting engine configuration; retain the engine's tested ABR. Treat values as tunable hypotheses and validate them on controlled bandwidth traces. Do not increase buffering without also accounting for bitrate, memory, seek waste and startup time. Low-latency playback is a separate live-stream objective, not a promise that VOD seeks become faster.

`MediaCapabilities.decodingInfo()` can supply `supported`, `smooth` and `powerEfficient` hints for a complete codec/resolution/bitrate configuration. They are advisory capability results, not proof that the current session uses a particular GPU decoder. `canPlayType()` and `MediaSource.isTypeSupported()` are also capability checks rather than guarantees. Avoid inferring codec support from a filename or a resolution label alone.

## Public YouTube/Netflix engineering evidence

- YouTube's official debugging guide documents **Stats for nerds** and playback diagnostic information, including device, playback identifiers and bandwidth details. Mochi can offer a similarly inspectable local diagnostic view, with stronger redaction for private addon configuration URLs.
- YouTube's public 60fps HTML5 streaming announcement describes providing 720p60/1080p60 encodes and a 30fps option on devices without high-frame-rate support. The transferable principle is capability-aware representation selection. It is not evidence that Mochi can reproduce YouTube's proprietary infrastructure or current ABR.
- Netflix's actual public VMAF implementation and documentation were inspected. VMAF evaluates perceptual quality against a reference and documents assumptions about display resolution/viewing distance. Current VMAF v1 documentation also states remaining high-frame-rate modeling limits.
- VMAF is not a startup/rebuffer/seek metric, and the FAQ warns that transmission-error artifacts can be modeled inaccurately. Two player UIs decoding the same encoded asset should be compared using playback/QoE measurements, not an invented VMAF advantage.
- The Netflix TechBlog ABR and shot-encoding article URLs returned HTTP 403 in this environment. Their content was not treated as inspected evidence, and no proprietary Netflix/YouTube player internals were available.

For Mochi, measure click-to-first-presented-frame, startup failures, join delay, seek-to-first-presented-frame, rebuffer count/time ratio, representation changes, dropped/presented frame deltas and teardown/resource retention. Record protocol, resolution, codec, platform, visibility and warm/cold status. Sample transport/buffer counters sparsely; do not run React state updates for every decoded frame.

`requestVideoFrameCallback()` exposes presentation-related metadata and may run at video-frame or display cadence, with no strict synchronization guarantee. Use it to identify actual presented frames when available. `getVideoPlaybackQuality()` exposes frame counters; handle unsupported APIs and counter resets. Separate decoder-pressure drops from intentional seeks, background suspension and initial loading when interpreting results.

## Platform/API boundaries

| Technology | What it provides | What it does not provide |
| --- | --- | --- |
| HTML video | Browser decoding, presentation, audio clock, native controls/fullscreen/PiP where supported. | Every codec/container, uniform audio-track APIs, or access to remote resources that fail authorization/CORS. |
| MSE | Append/remove encoded media segments and support adaptive-stream clients. Browser workers can perform supported off-main-thread work. | New codecs, a DRM license, unlimited buffer/GPU memory, or automatic universal protocol support. |
| EME | A browser/CDM key-session interface for authorized encrypted playback. | Service access, DRM removal or a guarantee that Electron ships a usable CDM. License servers, entitlement and platform support remain requirements. |
| WebCodecs | Lower-level encoder/decoder access, configurations and explicitly owned VideoFrame/AudioData resources. | A ready demuxer, A/V clock, adaptive player, captions, EME replacement or uniform hardware acceleration. Close frames/data promptly; account for codec reclamation and device-specific preferences. |
| FFmpeg | Native probing, remuxing and optional transcoding; broad format support. | Cheap universal browser decoding. A WASM full-transcode path can consume substantial CPU/memory and battery. Remuxing also cannot make an unsupported codec playable. |

Keep normal playback on native HTML video/MSE. If a native FFmpeg helper is added, make it optional, isolated and cancellable, validate inputs/protocols, pass argv without a shell, constrain concurrency/cache/process lifetime, and prefer remuxing when codecs are already compatible. FFmpeg's license depends on build options: LGPL by default, GPL when optional GPL parts are enabled. Record the actual build configuration before distributing binaries.

## Five product-specific improvements, ranked

Scores are planning estimates, not measurements. Impact, feasibility and product-specific originality: 1 low–5 high. Cost and complexity: 1 low–5 high. Originality means usefulness of the combination for Mochi; no claim of patent novelty.

| Rank | Improvement | Impact | Feasibility | Cost | Complexity | Originality |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 1 | Finite recovery with preserved reading/watching intent | 5 | 5 | 2 | 3 | 2 |
| 2 | Local playback diagnostic timeline spanning addon → transport → decoder → presentation | 5 | 5 | 2 | 3 | 3 |
| 3 | Protocol-aware smoothness/data profiles with decode-pressure feedback | 4 | 4 | 2 | 3 | 3 |
| 4 | Seek cancellation and prioritization for the native torrent transport | 5 | 4 | 3 | 4 | 4 |
| 5 | Episode/audio/subtitle continuity across compatible source and player changes | 4 | 4 | 3 | 4 | 4 |

1. **Finite recovery:** a typed session state machine selects network retry, media reset, alternate source or explicit external player. Use bounded backoff/cooldowns; expose the current action and remaining attempts. Test transient failure, hard failure, rapid replacement, user pause during recovery and complete cleanup.
2. **Diagnostic timeline:** collect local bounded events for addon lookup, manifest load, torrent metadata, first byte, media readiness, first presented frame, stall, seek and recovery. Redact entire configured addon URLs/tokens; use safe provider IDs. Export a small report. Test metric classification and secret exclusion. This makes failures actionable instead of offering a generic error.
3. **Profiles:** retain library ABR, apply data/resolution/buffer caps and cautiously lower available HLS quality when sustained decode pressure is observed. Respect user-fixed quality and save-data intent. Do not pretend raw torrent/progressive sources have ABR. Test bandwidth steps, manual quality, dropped-frame pressure, tiny viewports and unsupported capability APIs.
4. **Torrent seek handling:** use the browser's real HTTP byte-range requests as demand; cancel superseded range streams promptly and prioritize the active read. Do not map seconds to byte offsets linearly. Surface real peer/metadata/download progress, with bounded prefetch and one owned session. Test repeated seeks, out-of-order cancellation, no peers, partial data, stop/restart and the worker's resource ceilings.
5. **Continuity:** retain canonical episode identity, language/role preferences, subtitle offset and playhead across compatible source selection. Map tracks by stable language/role metadata rather than numeric index. Only resume automatically when edition/timeline compatibility is established; otherwise make the change explicit. Test different track orders, forced subtitles, unavailable languages, mismatched durations and external-player handoff.

## Torrentio: Safari installation and configuration contract

The upstream `landingTemplate.js` generates:

```text
stremio://<current-host>/<configuration>/manifest.json
```

`INSTALL` is an anchor to that custom scheme. Safari cannot open it when no OS application has registered the Stremio protocol handler. Upstream **Copy Link** instead replaces `stremio://` with `https://`. Therefore an in-Mochi configurator should save/consume the HTTPS manifest directly and never navigate to the OS scheme. Importing a copied custom-scheme link can normalize only its scheme while preserving the configured path.

`configuration.js` parses pipe-separated `key=value` pairs. Selected list values split on commas. The official UI generates nonempty pairs in this order:

```text
providers | sort | language | qualityfilter | limit | sizefilter | debridoptions | active-service
```

The actual URL uses complete pairs, for example `sort=seeders|qualityfilter=scr,cam|limit=3`, in one path segment before `/manifest.json`. Empty defaults are omitted. The router accepts an optional `/:configuration` prefix for configuration, manifest and resource requests.

- `providers`: selected provider keys; omission means all. Official UI also turns an empty selection into omission/all, so an app must avoid presenting empty selection as “no providers.”
- `sort`: `quality` (default), `qualitysize`, `seeders`, `size`.
- `qualityfilter`: **excluded** categories, not included qualities. Current keys: `brremux`, `hdrall`, `dolbyvision`, `dolbyvisionwithhdr`, `threed`, `nonthreed`, `4k`, `1080p`, `720p`, `480p`, `other`, `scr`, `cam`, `unknown`.
- `limit`: the upstream UI accepts integer strings 1–999. In quality sorting this is per quality; in seeders/size sorting it is maximum results.
- `language`: comma-separated language preference keys.
- `sizefilter`: preserve the upstream string; do not invent units or invert inclusion semantics without implementing its full filter contract.
- `debridoptions`: current supported values are `nodownloadlinks` and `nocatalog`.
- Current service keys: `realdebrid`, `premiumize`, `alldebrid`, `debridlink`, `easydebrid`, `offcloud`, `torbox`, `putio`, `highway`.
- Put.io uses `clientId@token` as its configuration value; the upstream UI presents those as separate fields.
- Preserve unknown settings during edits. Be explicit whether selecting a new active service replaces previously configured service entries; do not silently keep multiple private keys or discard unrelated settings.
- Configuration paths can contain private service keys. Do not emit them in telemetry, logs, screenshots, public source, diagnostics or default share/export flows.
- The official parser requires exactly two pieces after splitting a pair on `=`. Values containing `|` or `=` cannot round-trip through this contract. Validate delimiters/control characters and encode the path safely; preserve imported opaque valid settings.
- The public configurator returned HTTP 403 from this workspace. An offline-generated valid configuration is **saved configuration**, not a successfully authenticated service/manifest. Availability must be checked through actual manifest/resource/playback access when reachable.

No service credentials were supplied or tested. No provider account was registered.

## Evidence URLs

### Adaptive engines

- https://github.com/video-dev/hls.js/blob/master/docs/API.md
- https://github.com/video-dev/hls.js/blob/master/src/config.ts
- https://github.com/video-dev/hls.js/blob/master/src/controller/abr-controller.ts
- https://hlsjs.video-dev.org/api-docs/
- https://github.com/shaka-project/shaka-player/blob/main/lib/abr/simple_abr_manager.js
- https://github.com/shaka-project/shaka-player/blob/main/lib/util/player_configuration.js
- https://github.com/shaka-project/shaka-player/blob/main/lib/media/streaming_engine.js
- https://github.com/shaka-project/shaka-player/blob/main/lib/net/backoff.js
- https://dashif.org/dash.js/pages/usage/abr/
- https://github.com/Dash-Industry-Forum/dash.js/blob/development/src/core/Settings.js
- https://github.com/Dash-Industry-Forum/dash.js/blob/development/src/streaming/rules/abr/BolaRule.js

### Native engines

- https://mpv.io/manual/master/
- https://github.com/mpv-player/mpv/blob/master/include/mpv/client.h
- https://github.com/videolan/vlc/blob/master/include/vlc/libvlc_media_player.h
- https://github.com/videolan/vlc/blob/master/src/input/decoder.c
- https://github.com/videolan/vlc/blob/master/modules/codec/avcodec/video.c
- https://github.com/androidx/media/blob/release/libraries/exoplayer/src/main/java/androidx/media3/exoplayer/DefaultLoadControl.java
- https://github.com/androidx/media/blob/release/libraries/exoplayer/src/main/java/androidx/media3/exoplayer/trackselection/AdaptiveTrackSelection.java
- https://github.com/androidx/media/blob/release/libraries/exoplayer/src/main/java/androidx/media3/exoplayer/upstream/DefaultLoadErrorHandlingPolicy.java
- https://github.com/androidx/media/blob/release/libraries/exoplayer/src/main/java/androidx/media3/exoplayer/analytics/PlaybackStats.java
- https://developer.apple.com/documentation/avfoundation/avplayer/automaticallywaitstominimizestalling
- https://developer.apple.com/documentation/avfoundation/avplayer/timecontrolstatus-swift.property
- https://developer.apple.com/documentation/avfoundation/avplayeritem/preferredforwardbufferduration
- https://developer.apple.com/documentation/avfoundation/avplayeritem/preferredpeakbitrate

Apple's public documentation JSON was fetched from the corresponding `https://developer.apple.com/tutorials/data/documentation/...json` paths because its HTML shell requires JavaScript. Android documentation pages redirected in a loop in this environment; the actual release-branch Java source above was examined instead.

### QoE and browser boundaries

- https://support.google.com/youtube/answer/7519898?hl=en
- https://blog.youtube/news-and-events/60fps-live-streaming-on-youtube-in-html5/
- https://github.com/Netflix/vmaf/blob/master/README.md
- https://github.com/Netflix/vmaf/blob/master/resource/doc/models_v1.md
- https://github.com/Netflix/vmaf/blob/master/resource/doc/faq.md
- https://developer.mozilla.org/en-US/docs/Web/API/HTMLVideoElement/requestVideoFrameCallback
- https://developer.mozilla.org/en-US/docs/Web/API/HTMLVideoElement/getVideoPlaybackQuality
- https://developer.mozilla.org/en-US/docs/Web/API/MediaCapabilities/decodingInfo
- https://developer.mozilla.org/en-US/docs/Web/API/Media_Source_Extensions_API
- https://developer.mozilla.org/en-US/docs/Web/API/Encrypted_Media_Extensions_API
- https://www.w3.org/TR/webcodecs/
- https://ffmpeg.org/legal.html

### Torrentio

- https://github.com/TheBeastLT/torrentio-scraper/blob/master/addon/lib/landingTemplate.js
- https://github.com/TheBeastLT/torrentio-scraper/blob/master/addon/lib/configuration.js
- https://github.com/TheBeastLT/torrentio-scraper/blob/master/addon/lib/filter.js
- https://github.com/TheBeastLT/torrentio-scraper/blob/master/addon/lib/sort.js
- https://github.com/TheBeastLT/torrentio-scraper/blob/master/addon/moch/moch.js
- https://github.com/TheBeastLT/torrentio-scraper/blob/master/addon/moch/options.js
- https://github.com/TheBeastLT/torrentio-scraper/blob/master/addon/serverless.js
