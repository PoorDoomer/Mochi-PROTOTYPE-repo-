# On-device streaming and browser recovery audit

This work changes the default architecture to Webtor on the web and an owned,
on-device torrent engine in native builds. No separately hosted media service
was deployed. The previous Node/FFmpeg prototype remains an optional legacy
module; it is no longer the recommended setup.

## Confirmed problems and fixes

| Problem | Root cause | Implemented change |
| --- | --- | --- |
| Webtor CSRF page appeared connected | Iframe load was treated as successful service connection | Only decoded-playback feedback clears the post-Play deadline; error/retry and a correctly scoped first-party tab remain available |
| Safari embedded session fails | Live provider POST refuses CSRF despite `_csrf` and `_sessionID` fields | First-party Webtor recovery; no cookie/token proxy or CSRF bypass |
| Desktop rejected normal movie torrents | Old worker limited files to 2 GiB and filtered out MKV | New native byte streamer recognizes six container families and validates larger metadata without allocating full-file disk storage |
| Cache eviction caused an eventual process crash | Client completion state survived eviction; upstream capped-reader retried a cancelled read recursively | Invalidate completion promptly, synchronize verifier teardown, and omit that capacity contract while retaining bounded read windows/unverified bytes/LRU storage |
| Peer timeout lost its error response | Write deadline expired while waiting for torrent data | Read and write deadlines cover separate operations, preserving recoverable HTTP errors |
| Delayed native operations affected newer selection | Background start/stop execution order differed from invocation order | Native ordering IDs are allocated and checked in the shared engine |
| Mobile cannot play private HTTP in HTTPS WebView | Browser mixed-content policy is the wrong playback layer | Android Media3 reads the loopback stream with a private capability; WebView protection stays enabled |
| Source ZIP bloated native apps and the Worker | Source collector included compiled native libraries/executables | Generated native outputs excluded; archive went from approximately 33 MiB to 4.2 MiB |

The long-read regression streams an original 80 MiB byte fixture through the
real peer protocol, checks its SHA-256, then seeks into evicted and retained
regions. It now passes. URL-free diagnostic samples reached 64 MiB resident
cache; this is not a measurement of total process RSS. The earlier failing run
exhausted a 1 GiB goroutine stack, demonstrating why tiny fixtures were insufficient.

## Benchmark evidence

[Collected data](../benchmarks/native-stream-2026-10-13.json). Linux amd64,
localhost TCP seed, a 2,988-byte original MP4, one warmup plus twenty samples per
engine, alternating order and awaiting process teardown. These startup timings
include process/module loading and metadata negotiation. Shared development
workloads and a small sample limit conclusions about tails. This does not measure
first decoded frame, real swarms, CPU/GPU usage, codecs or superiority to Stremio.

| Metric | Previous WebTorrent worker | Mochi native engine |
| --- | ---: | ---: |
| Metadata P50 | 734.0 ms | 141.7 ms |
| First 1 KiB P50 | 833.9 ms | 197.3 ms |
| First 1 KiB P95 | 1452.6 ms | 298.7 ms |
| Warm 64-byte tail seek P95 | 19.8 ms | 12.3 ms |

Use `npm run benchmark:stream` with the matching binary to reproduce. The much
larger byte-integrity test is correctness coverage, not an encoding benchmark.

## Verification

- 77 Node tests passed with the native binary enabled, including real range,
  simultaneous-read, capability, original-index and long-read/eviction paths.
- Go race tests passed for shared request ordering, cache invariants, HTTP/range
  handling and resource validation; `go vet` passed.
- Actual Electron: sandbox/bridge boundaries, local backend startup and
  loopback torrent → decoded HTML5 video passed.
- Browser protocol fixtures: desktop/mobile Chromium and WebKit pass failure,
  retry, exact file, stale selection, credential-safe Torrentio configuration and
  actual MP4 decoding: **57/57 passed**. Native handoff/checkpoint UI is mocked
  in those browser tests; JNI/device verification is separate.
- Android arm64/x86_64 native libraries and app/test APK compile. Instrumentation
  was attempted; the unaccelerated emulator repeatedly lost Android's system
  server and crashed system apps, so native device decoding is not verified.
- iOS bridge/Apple build script are provided. No Apple SDK or physical-device
  validation is available here. AVKit codec/container and lifecycle limits apply.
- npm audit reports zero vulnerabilities. govulncheck 1.9.0 initially reported
  seven reachable vulnerabilities; patched transitive versions now report zero
  reachable/imported-package vulnerabilities. An unused OpenPGP module warning
  has no fixed version; that package is not used by this engine.
- Live WebKit: embedded Webtor CSRF refusal reproduced; first-party selection
  reaches provider anti-bot verification. Live provider playback is not certified.

## Tradeoffs and remaining work

Native playback removes dependence on Webtor for native clients. Browser
BitTorrent still needs an HTTP provider; a web deployment cannot become a TCP
BitTorrent engine. Direct HTTPS provider configurations remain optional.

Windows cross-build integrity does not certify Windows installation/startup.
Android needs a stable emulator or physical device; iOS needs an Apple build and
real device tests. Public DHT/UDP swarms, long-session media decoding, mobile
background playback, mobile stream progress after an OS process kill and broader
codec/device matrices remain release gates. No transcoder, DRM bypass or custom
codec was introduced. Existing 3.1 packages keep their old engine until upgraded.

The strongest decisions are the shared platform-neutral core, data-only native
interface, demand-driven verified reads, immediate cache invalidation with bounded
teardown, and keeping provider verification outside the library/account origin.
