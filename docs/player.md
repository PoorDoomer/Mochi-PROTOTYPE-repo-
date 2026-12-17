# Playback engineering

Mochi owns media identity, navigation, presentation, preferences, recovery and diagnostics. The browser owns decoding/rendering; hls.js owns HLS manifest/segment/ABR work, and the lazy Shaka DASH build owns DASH. No frontend code can create an encoding ladder, grant a DRM license or make an unsupported codec decode.

## Original implementation and changes

The original player supported native/progressive media and hls.js, saved one work-level playhead, and turned every fatal HLS error into a final failure. Its cleanup read a shared ref, native volume controls could disagree with saved preferences, PiP could silently do nothing, and episode selection replaced history. Settings separated the picture from controls on narrow screens.

- `PlaybackSession` captures its video element. Imports/events check disposal, and engine destruction finishes before a successor attaches. Owned listeners, watchdogs, recovery timers and frame observations are released on navigation. Manual retry creates a fresh session for failures during attachment as well as streaming.
- Engines retain mature ABR. Auto fits the viewport (HLS maximum DPR 2); Save data prefers renditions up to 360p and targets 10 seconds forward/30 behind; Smoothness targets 30 seconds forward/30 behind. Auto targets 20/30. Recent rewind buffering was retained after measured seek regression with a 15-second default back buffer and redundant downloads with an 8-second data-saving back buffer. Saving data reduces speculative forward work and resolution; it does not discard cheaply buffered recent pages. 720p/1080p are requested maximum caps, not fixed bitrates. If no rendition matches a soft ABR cap, the engine can use its lowest available rendition; no lower encoding is manufactured. HLS also uses the engine's capability and FPS-drop handling. Byte targets constrain encoded buffering policy, not total decoder/GPU memory.
- Mature engine retries precede at most two app-level transient-network recoveries, with 500/1500 ms delays. HTTP authorization/missing-resource failures are terminal; native decoder recovery has one attempt. A 25-second foreground readiness watchdog prevents indefinite loading. Hiding the app pauses diagnostic clocks/watchdogs rather than manufacturing rebuffer incidents.
- Seeking uses actual seekable ranges, including live windows and gaps. The browser/engine performs keyframe decoding and cancels obsolete operations. No linear time-to-byte mapping is invented. Presented-frame callbacks observe startup and outstanding seeks; ordinary playback does not generate a React update for every frame.
- A work plus selected episode identifies a checkpoint. Up to 200 checkpoints survive refresh/history and validated workspace transfer. Explicit workspace preferences resolve conflicting episode positions while retaining distinct episodes from both devices. A load/reset cannot save an unready zero over a checkpoint.
- One compact toolbar opens Audio, Subtitles and Settings panels. Subtitle selection, timing and retry share the same panel; keyboard Escape returns focus to its trigger. Source identity gates playback snapshots, so a new URL never borrows the previous source’s time. Native controls and desktop mpv/VLC remain available; unsupported PiP/quality controls communicate their limits. Fullscreen prioritizes the picture with an overlay toolbar. Touch targets are at least 44px and motion uses existing reduced-motion rules.
- Playback health exports bounded, local presentation counters without media URLs/titles/service keys. Startup, seek, paused/background time and actual rebuffering are distinct. Browser frame counters include intentional seek/decode work and should not be read as a complete decoder benchmark.
- Optional streaming engines are excluded from initial service-worker precaching and cached on first use. The offline book/local-video shell stays precached. Shaka's DASH-only distribution avoids shipping a second production HLS implementation.

## Protocol and platform boundaries

| Content | Implementation | Meaningful limit |
| --- | --- | --- |
| MP4/WebM/direct media | Browser `<video>` | Codec, range server and browser support decide playback; no ABR ladder is inferred |
| Apple/native HLS | Browser-native playback | JavaScript cannot expose all AVPlayer ABR/buffer controls |
| HLS on MSE browsers | hls.js | Mature ABR and retries, viewport/data caps, worker transmuxing |
| Clear DASH on supported MSE browsers | Shaka DASH-only build | Lazy dependency; platform/container/codec checks still apply |
| DRM-protected media | No connected license integration | EME capability is not an entitlement; no bypass is provided |
| Raw torrent | Optional [Mochi media service](media-service.md), Webtor or isolated Desktop bridge | Dedicated Node/FFmpeg compute is needed for own browser streaming; resource and codec ceilings apply |
| mpv/VLC | Explicit installed Desktop player | Native codec support; not an embedded libmpv/libVLC performance claim |

[Public-source research](player-research.md) compares actual hls.js, Shaka, dash.js, mpv, VLC, AVPlayer, Media3, MSE/EME/WebCodecs and FFmpeg decisions. YouTube/Netflix claims are restricted to public documentation. No universal superiority claim follows from these tests.

## Five opportunities, ranked

Scores are design judgments (1–5); cost/complexity are relative. None is claimed industry-first.

| Rank / idea | Impact / feasibility / originality | Cost / complexity | Implementation and validation |
| --- | --- | --- | --- |
| 1. Intent-preserving finite recovery | 5 / 5 / 3 | Low / medium | Implemented bounded session policy; preserve explicit pause and checkpoint, retry a fresh engine. Validate transient/permanent errors, no duplicate media and no infinite loading. No new service or telemetry |
| 2. A private playback evidence capsule | 4 / 5 / 4 | Low / low | Implemented 64-event/counter export without identifiers; diagnostics update only while open. Validate classifications, bounded memory and privacy, then use consented capsules to diagnose source/device problems |
| 3. Source-independent episode continuity | 5 / 4 / 4 | Low / medium | Implemented episode/history/checkpoint isolation. Next: explicit timeline-compatible edition mapping and stable language/role selection. Validate mismatched runtimes, track orders and conflicts; never transfer credentials between origins |
| 4. ABR profiles with decode-pressure restraint | 4 / 5 / 3 | Low / low | Implemented library ABR caps, data/smoothness targets and HLS FPS/capability checks. Next: controlled capability/network traces. Measure rebuffering, decoded quality, bytes and drops; no custom codec or new backend |
| 5. Demand-led torrent seeking | 4 / 3 / 4 | Medium / high | Existing range/cancellation worker is retained. Next: priority changes based on active byte ranges, bounded prefetch and peer diagnostics. Test rapid seeks/no peers/resource ceilings; keep process isolation and token-protected local endpoints |

Additional future investigations: thumbnail sprites supplied by trusted addon metadata; native Media3/AVPlayer adapters; consented long-session leak measurements on real hardware; authorized EME/license configuration; casting adapters with explicit capability checks. These are not represented as implemented features.

## Reproducible evidence

Run the commands in [testing](testing.md#playback-gates-and-benchmarks). The frozen original component, current component and default hls.js/Shaka reference adapters use the same original 40-second/24fps H.264 fixtures and actual browser decode. The harness replaces only Mochi's Store with minimal preferences; it is not a measurement of the full library/forum/backend workload.

Results and the final journey matrix are recorded in [the playback audit](audits/player-2026-10-12.md). Three runs per case are exploratory. First-frame time starts at the Play action, while sources may preload during UI mounting. Chromium CDP network shaping is enabled before navigation. Requested response lengths are not bytes proven delivered after cancellation. Main-thread task duration excludes decoder/GPU CPU; JS heap excludes total process/GPU memory. Long-run real-device power, frame stability, P99 and universal codec support remain unverified.


## Desktop 3.3 audio and seeking

`server/native/media.mjs` is an on-device adapter, owned by Electron. It accepts only the current torrent's validated loopback capability. A cached ffprobe result exposes real audio languages. FFmpeg copies video and AAC unchanged, or converts only the selected unsupported audio to stereo AAC at 192 kb/s. It never re-encodes video. HEVC/AV1/AVC MSE codec strings come from actual container configuration records; unsupported devices get a clear external-player path.

`FragmentStream.ts` sends fragmented MP4 into the browser's MediaSource parser. There is no JavaScript demuxer or decoder. The read loop waits when the forward buffer exceeds 20 seconds, evicts data older than 30 seconds, and keeps one append in flight. These are encoded-media time windows, not guarantees about total browser/GPU memory. Disposal cancels fetches, pending appends and the owned FFmpeg process. A local consumer may pause without the torrent server imposing a write deadline; unavailable peers retain a 30-second read deadline.

An uncached seek asks ffprobe for a real keyframe, restarts the local audio pipeline there and restores the remaining playhead inside MSE. A cached seek reuses buffered media. Explicit seeks cancel pending saved-position restoration. Newer seeks/track choices supersede old preparation; subtitle cues are rebased from original times rather than shifted cumulatively. Source URLs, capability tokens and service keys are excluded from playback exports.

A plain chunked MP4 element was rejected during testing: it rendered decoded video/audio but reported a zero seekable range when paused. MSE provides a finite, seekable timeline and reliable paused resume. Original-audio copy avoids unnecessary conversion; stereo compatibility conversion intentionally trades surround/lossless audio for browser playback. External players can consume the original stream.

The minimal FFmpeg build disables autodetection, third-party codec libraries, unrelated protocols and all video encoders. Matching source, LGPL license, configuration and build script accompany the Windows package. FFmpeg still parses untrusted media in a user-level process; IPC input checks are not an OS sandbox. Dedicated Windows AppContainer/macOS sandbox integration remains future hardening.

See [the player experience audit](audits/player-experience-3.3.md) for executed journeys, measurements and platform limits. Linux WebKit's native HLS fallback exposes one unlabeled audio track in this environment; language switching is separately verified in hls.js and Electron. Real iPhone/Windows hardware verification is not implied by browser automation.
