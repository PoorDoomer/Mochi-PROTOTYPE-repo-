# Apex: owned media service and playback continuity

Date: 2026-10-12. Baseline: published v14, commit `59774c17699238eda817adc0149bff944e580c7d`. This report separates implementation, executed checks and limits.

## Architectural comparison

| System | Proven responsibility | Mochi decision | Boundary |
| --- | --- | --- | --- |
| mpv / VLC | Native demux/codec/output clocks, hardware paths and cache controls | Retain explicit external-player choices; use FFmpeg at the service layer | Browser code is not libmpv/libVLC and cannot claim native decoder superiority |
| hls.js | MSE HLS, throughput/buffer ABR, worker transmuxing and retries | Keep mature ABR; supply explicit profiles and real service renditions | Byte targets do not cap decoder/GPU memory |
| Shaka / dash.js | Mature DASH/EME/ABR and distinct retry policies | Use the lazy Shaka DASH build; study dash.js rather than bundle duplicate engines | An EME API does not grant a license; no DRM bypass |
| Apple AVPlayer / Media3 | Platform lifecycle, adaptive tracks and native decode | Native HLS where supported; service-side rendition caps for Safari | A WebView does not become Media3; physical-device behavior is not certified |
| YouTube / Netflix | Public QoE/ABR/encoding information | Separate readiness, first frames, seeks and rebuffering | No proprietary player access or invented performance comparison |
| FFmpeg / MSE / WebCodecs | Processing and browser decode primitives at different layers | FFmpeg prepares missing compatibility representations; browser/MSE decodes them | No custom codec, WASM full-movie transcode or JavaScript frame-copy renderer |

The [upstream research](../player-research.md) contains inspected public sources and access limitations. Additional FFmpeg format/seek and WebTorrent file/HLS controller sources were fetched during this task. The implementation keeps these boundaries rather than claiming a frontend can outperform an encoder.

## What v14 lacked

v14 could play native/progressive video, HLS and DASH, and exposed browser torrent playback through Webtor or an isolated Desktop worker. It did not own browser torrent retrieval/transcoding. The Desktop worker accepted MP4/WebM/M4V within 2GB/100 files. Safari's raw-torrent limitation was real; removing its message could not implement missing processing.

The existing session model already had captured media ownership, finite recovery, local QoE and episode checkpoints. This pass found additional continuity issues during real service execution: obsolete metadata could consume restoration, source changes could lose recent time/play intent, queued events could disagree with the Play/Pause label, and a returning seek could join a cancelled encode. Pending seeks were not reliably saved before refresh. The web relay initially dropped wait/state fields; a failing regression test exposed a busy-poll path, and forwarding those fields fixes the cause.

Screenshot inspection also exposed illegible Safari native selects and movies being marked complete halfway through playback. Explicit select styling and 44px targets fix the former; movie completion now requires at least 98%, including the reader's close path. Tests wait for presented decoded frames rather than trusting a moved playhead. The screenshot fixture is an original generated test pattern, not third-party film content.

## Implemented systems

- `server/media/policy.mjs`: exact file/codec/timeline policy, dimensions/resource constraints, rendition sizing, tiny-tail handling and static VOD manifest construction.
- `server/media/transcode.mjs`: real ffprobe and bounded shell-free FFmpeg jobs, whitelisted inputs, reduced child environment, frame-rate policy and explicit SDR boundary.
- `server/media/service.mjs`: session/capability ownership, actor admission, state-change waits, sparse encode queue, request deduplication, cache/read pins, cancellation, byte-range delivery and HTTP contracts.
- `server/native/torrent*.mjs`: reuse process isolation; retain Desktop defaults; introduce a separately selected service profile, original paths/indices and suffix-range support.
- `server/media-relay.mjs`, `server/index.mjs`, local/QA runtime: server-only key, pinned service origin, bounded control messages and strictly loopback development transport. Production media bypasses the Worker.
- `MochiTorrentPlayer.tsx`, `Reader.tsx`: configured-service discovery, explicit selection/audio/retry flows, guest operation, private lease creation before network dispatch, page-hide cleanup and cached-page recovery.
- `PlaybackSession.ts`, `VideoPlayer.tsx`, `core/playback.ts`: intent-based controls, validity-gated restoration, saved start positions, latest checkpoint across sources, preserved play/pause intent, terminal-event protection and known VOD/live distinction.
- Tests, Swagger, container/lockfile/Compose, CI and the [operator guide](../media-service.md) make the service reviewable and reproducible.

No extra production player engine was added. The media container has its own minimal Node runtime manifest; it does not install the frontend/PDF/React dependencies. Source-generation excludes test artifacts and benchmark outputs.

## Five engineering highlights

1. Sparse preparation serves the requested time range instead of eagerly encoding a whole movie. The same cache key shares work; cancellation completes before a successor can reuse its temporary path.
2. Native-compatible formats avoid encoding entirely. Browser format hints are coarse capability evidence, and a compatibility fallback remains available. Safari data saving caps the actual manifest.
3. Read tokens and control tokens have separate powers. Predetermined private leases plus short cancellation tombstones handle close-before-create-response races without exposing the server key.
4. State waits wake on actual transitions. They remove a polling delay while retaining bounded request duration, capacity and cancellation.
5. Source ownership includes intent and restoration validity. Stale DOM/library work cannot use an unready reset as a meaningful position; HLS begins at the saved position rather than first fetching from zero.

## Important tradeoffs

The service is a bounded single-instance prototype for deployment, not an unbounded public streaming platform. In-memory leases and caches disappear on restart; the browser checkpoint survives and can create a new lease. Multi-instance routing requires affinity or a shared coordinator. Per-session caches avoid cross-viewer data/credential confusion but do not yet deduplicate encoding between viewers.

Cold segments incur FFmpeg startup and retrieval costs. Independent segments declare discontinuities; gapless audio and long-session synchronization need longer/physical-device verification. Compatibility HLS is currently SDR and at most 720p; higher-frame-rate content is capped to 30fps on that path. The service rejects known HDR transfer functions instead of silently producing incorrect colours. Original supported files retain their encoding.

The hosted Worker cannot run this server. A dedicated HTTPS Node/FFmpeg host with public-peer access is still required to activate it in production. No VPS credentials were available in this environment; the live web update must not be described as a live media-server deployment. Keep the reader open for external mpv/VLC handoff; independent external-player lease transfer is not implemented.

Physical iPhone/Android playback, PiP/background/casting, hardware efficiency, public peers, sustained multi-hour memory and production capacity remain unverified. An earlier fast-DASH presented-frame timeout occurred during concurrent work (2/3 samples succeeded). An isolated diagnostic passed 5/5, and the final isolated v14/final/reference comparison passed 3/3 DASH samples each. Those repetitions do not establish a universal cause or long-session guarantee; the failed experiment is retained below.

## Five further investigations, ranked

Scores are design judgments, 1–5; cost and complexity are relative, not benchmark numbers. No industry-first claim.

| Rank / opportunity | User impact | Feasibility | Originality | Performance cost / complexity | Implementation and success criterion |
| --- | ---: | ---: | ---: | --- | --- |
| 1. Cross-viewer content-addressed encode leases | 5 | 4 | 3 | Lower repeated CPU / medium | Key trusted output by content/file/codec/profile; ref-count jobs without sharing credentials. Measure CPU/job reduction and correct cancellation under concurrent viewers |
| 2. Packet/index-aware remux windows | 5 | 3 | 4 | Lower encoding CPU / high | Validate real keyframe/time indices before replacing re-encoding. Prove seek correctness and audio continuity; never guess byte offsets from elapsed time |
| 3. Device-specific codec/energy negotiation | 4 | 4 | 3 | Low control overhead / medium | Use actual metadata with MediaCapabilities/native adapters. Measure dropped frames and device power; retain browser fallback rather than fake hardware guarantees |
| 4. Authorized timeline/source reconciliation | 4 | 3 | 4 | Small metadata cost / medium-high | Compare editions/durations and preserve language/role across equivalent sources. Measure successful resumes; never blindly transfer a timestamp between different cuts |
| 5. Demand-built preview and next-episode metadata | 4 | 4 | 3 | Bounded extra I/O/CPU / medium | Prefer trusted source sprites; generate only requested windows and prepare only metadata for the next episode. Measure scrub usefulness/startup while enforcing cancellation and resource ceilings |

## Experience map and verification scope

Discovery/detail → stream choices → **Play in Mochi** → metadata/probe → explicit file choice if ambiguous → native-compatible video or compatibility HLS → seek/audio/quality/fullscreen → return to detail/library. A refresh creates a fresh private lease and retains the canonical work/episode checkpoint. Reader comments still use the canonical work/episode rather than addon identity. Existing Webtor, direct HTTPS, Desktop and external-player choices remain available.

| Journey | Previous behavior / risk | Final behavior | Evidence and limits |
| --- | --- | --- | --- |
| Raw torrent → own player | v14 required a third-party iframe or Desktop | Real locally seeded MKV is probed, encoded and decoded inside Mochi | Actual Worker/service/FFmpeg path on desktop and WebKit; public peers unverified |
| Cold late seek | No owned service timeline; seek position could disappear before data arrived | Only requested windows prepared; intended position saved; test waits for a presented frame | Real segment tests and browser timeline clicks; no frame-accuracy claim |
| Audio change while playing/paused | Source replacement could consume stale metadata or lose intent | New immutable audio URL retains position and play/pause intent | Two real AAC tracks; desktop/WebKit browser stories |
| Quality/data saving | Native Safari could disregard frontend engine limits | Service master caps actual ladder to 360p when requested | Browser request/manifest assertions; compatible source retained |
| Temporary segment failure | New service path did not exist | Bounded retry recovers without refresh or duplicate video element | Injected real segment HTTP 503; no claim about dead peers recovering |
| Refresh / pending seek | Unready reset could overwrite checkpoint | Validated seek saved before data; new lease resumes correct media | Unit regressions and real browser refresh |
| Close / fast cancel / next request | Late creation could resurrect a session; a request could join an aborted job | Predetermined lease/tombstone; complete old-job cleanup before successor | Adversarial service concurrency tests; page-hide remains best effort |
| Partial movie → Back | Rounded half-progress could become Completed | In progress until the end or an explicit mark-complete action | Real browser close regression; series aggregate counting remains debt |
| Episode → Back/Forward / refresh | Existing path, additional stale-event risk | Canonical episode checkpoint isolation and captured teardown | Main player suite across Chromium, Firefox and WebKit |
| Safari and narrow controls | Native select labels could be invisible | Explicit foreground/background/appearance and touch targets | Screenshots, overflow checks and scoped axe; physical phone unverified |
| Fullscreen / keyboard / imported media | Existing behavior must survive service additions | Same player controls and explicit native fallback | Main browser suite; PiP/casting/background physical-device paths unverified |

The automated browser media path mocks only discovery/catalog metadata. It executes the real private relay, original torrent seeding, ffprobe, FFmpeg and browser decoding. HTTP failures are injected deliberately. Test cleanup deletes leases when automation closes browsers without page-hide; production crashes use idle expiry.

## Remaining limitations

Compatibility HLS does not extract embedded MKV subtitles yet; addon-provided browser tracks remain available. Generic episode aggregate counting needs a domain-specific completion model. The service cache is single-instance and per-session, rather than a shared production coordinator. No production host was provisioned, no registry image published, and no new Desktop/Android package built in this pass. The Docker smoke covers non-root/read-only-root execution and genuine local MP4 acquisition/probe/ranges, not a full OS vulnerability scan or public-peer penetration test.

## Collected performance evidence

Measurements ran sequentially after the browser/build jobs finished, on Node 24.19.0 / Intel Xeon Platinum 8573C. There are three paired service samples. The source is an original 24.021-second 720p/30fps MKV with two AAC tracks; both strategies use the same H.264 Main/veryfast settings, two encoder/decoder threads and first audio track. Whole-file preparation and a requested late four-second segment complete different amounts of work. v14 had no owned media service; this is a strategy comparison, not a fabricated earlier production implementation.

| Metric, median of three | Whole-file strategy | On-demand strategy | Difference |
| --- | ---: | ---: | --- |
| FFmpeg wall preparation | 6,765.9 ms | 1,657.9 ms | 75.5% lower |
| FFmpeg child CPU time | 13.19 s | 2.76 s | 79.1% lower |
| FFmpeg peak RSS | 178,950,144 bytes | 178,405,376 bytes | 0.3% lower; no meaningful memory win established |
| Prepared output | 8,772,644 bytes | 1,538,404 bytes | 82.5% lower; less video prepared |
| Source file-read bytes | 27,388,532 bytes | 19,333,187 bytes | 29.4% lower |

Input reads do not fall in proportion to encoded duration: index/keyframe placement and demux/decode work still matter. These counts are file reads, not measured delivered network bytes. RSS/CPU describe the child, not the whole service/decoder/GPU. No cold OS-cache or production TLS claim. [Raw samples and conditions](media-service-benchmarks.json).

| Readiness strategy, median of three | One-second polling | State-change waits | Difference |
| --- | ---: | ---: | --- |
| Observed metadata/probe readiness | 1,012.1 ms | 619.6 ms | 38.8% lower |
| Control requests | 2 | 3 | One extra request on this short fixture |

The waits observe separate metadata/probe transitions rather than sleeping through them. This measures service readiness, not time to first video frame. [Raw startup samples](media-startup-benchmarks.json).

### Player and plain-engine references

The harness uses the same installed libraries, original 40-second/24fps H.264 fixtures, 1280×900 viewport and Chromium 156.0.8078.4. The fast condition is CDP 100Mbps/zero added latency; source loading may start before the Play clock. Each row has three samples and fifteen presented-frame seeks, with a 0.5-second frame window. P95 uses nearest rank across those fifteen seeks. The references are plain browser video, unconfigured hls.js and unconfigured Shaka; they do not reproduce Mochi's UI/state responsibilities.

| Case | v14 / final / reference median Play→frame, ms | v14 / final / reference P95 seek, ms |
| --- | --- | --- |
| Direct MP4 | 5.8 / 83.5 / 80.2 | 37.5 / 32.1 / 185.4 |
| HLS auto | 112.9 / 154.2 / 112.6 | 72.0 / 81.0 / 31.7 |
| HLS data saver | 107.3 / 125.1 / unavailable | 47.1 / 32.3 / unavailable |
| DASH | 202.6 / 206.3 / 199.7 | 48.2 / 91.8 / 117.2 |

All final runs succeeded: v14 12/12, final 12/12, reference 9/9. The final short steady windows recorded one dropped frame across the twelve samples and no rebuffer time; this cannot certify multi-hour smoothness. Results are mixed: no consistent frontend latency improvement over v14 or the references was demonstrated. The proven gains in this pass are the media-service capability, bounded processing, source ownership and recovery correctness. Three samples are insufficient to confidently attribute small differences to code rather than shared-runner/preload/scheduling variance. No claim of beating mpv, VLC, AVPlayer, Media3 or proprietary players.

[v14 raw samples](player-apex-v14-player.json) · [final raw samples](player-apex-final-player.json) · [reference raw samples](player-apex-reference-player.json). These also include requested response lengths, main-thread task time, JS heap and frame counts. JS heap is narrower than total media memory; main-thread task time is narrower than total CPU/GPU. The earlier [failed DASH experiment](player-apex-service-baseline.json) and [isolated diagnostic](player-apex-service-dash-diagnostic.json) remain available.

## Final executed checks

- TypeScript and production build passed. Vite still warns about the lazy HLS/Shaka/PDF chunks exceeding 500kB; no new production playback dependency was added.
- `npm test`: **75/75** Node tests, including actual local torrent/FFmpeg processing, cancellation/cleanup, relay waits, capability isolation and stale-event/checkpoint regressions.
- Dedicated media suite: **8/8** journeys across desktop Chromium and mobile WebKit. The final movie-close/audio regression also passed **2/2** after its close-path change.
- Existing player/Torrentio suite: **88/88** across desktop/mobile Chromium, Firefox and WebKit. DASH verifies actual decoding where available and explicit codec/platform limitations elsewhere.
- The final media Docker image built; smoke test passed as non-root with a read-only root, no external network, restricted capabilities and a real locally seeded MP4/ffprobe/range path.
- Application production dependencies and the separate minimal media lockfile each reported **zero known npm advisories** at scan time. This is not an OS/image/codec vulnerability certification.
- Formatting checks and `git diff --check` passed. Scoped axe checks, overflow checks and desktop/mobile screenshots were executed; human screen-reader and physical touch/gesture checks remain open.

Reproduction commands live in [testing](../testing.md), [the frozen v14 reference](../../tests/benchmarks/apex-v14/README.md) and [the operator guide](../media-service.md). No live service claim is made: activating the owned backend still requires the separate host described there.

![Own service reader on desktop](../images/media-service-desktop.png)
![Own service reader on mobile WebKit](../images/media-service-mobile.png)
