# Mochi 4 release checks

## Illustrated web release

Run `npm run build && node scripts/verify-studio.mjs` with Node 24 to check the packaged Worker, offline artwork, direct film catalog and portable source download. `node --test tests/views.test.mjs` checks rendered controls and saved preferences. These checks do not measure browser rendering or playback. The Playwright suite includes the feature carousel, reading layout, theme change and history restoration.

## What to try

| Journey | Change | Evidence and remaining checks |
| --- | --- | --- |
| Home → story → Back | Illustrated day and night story carousel, quick switcher, direct actions and full title routes. History entries hold the edition and return target. | Node renders guest and returning homes and title controls. Browser focus, history and scroll need a visual pass. |
| Search → editions → resume | Groups related editions, prioritizes readable or local matches and limits concurrency to six. Returning to an unfinished search reuses completed groups. Opening a result records a device-local History visit at `/history` instead of saving the title to the library. | Malformed catalog rows and duplicate IDs covered by tests. History visits (one record per title, re-open dedupe, bounded to 200) and the personal rating are covered by `tests/history-visits.test.mjs` and `tests/rating-personal.test.mjs`. Long list scrolling and slow responses still need browser QA. |
| Manga → chapters → reader | The Last Delivery ships in the offline shell. Choose a chapter, jump by thumbnail, change layout or use two-page spreads. The list scans stored keys in one transaction and offers small download batches. | Both chapters and six page assets checked. Browser spec covers forward, back and refresh. Test actual offline storage quotas and gestures on devices. |
| Library → text reader | Chapter-aware pagination, literal in-book search, device speech and character offsets for resume. | Included books yield 12 and 61 chapters. Unicode and old offsets tested. Speech depends on the installed voices. |
| Library → delete → history → rating | Removal is available in every layout: grid card, list row, bulk selection and the offline view. The entry and its sync tombstone are written first, then device files are cleaned up, and a cleanup failure is reported instead of silently swallowed. Personal 1–5 stars are stored as `rating` on the history record and the library entry, never in the catalogue `media.score`. | `npm run test:library` covers grid delete, bulk delete, offline view, tombstone-beats-merge, one-visit-per-title, rating set/change/clear and rating carry-over into a saved entry (20 tests, 20 pass). `npm run browser:library` runs the same journeys in Chromium (18 checks). History is device-local only and is not part of the synced workspace snapshot. |
| Movie or episode → source → playback | Progressive results, direct-link priority, source, quality and release filters. Results stay in place during selection. Bundled `mal:anime:*` ids are mapped through AniList → Cinemeta to an IMDb episode id (`<id>:<season>:<episode>`) before the stream request, and the first regular-season episode is selected, so Naruto Shippuden (`mal:anime:1735` → `tt0988824:1:1`) lists streams in the native apps. Exact MAL mapping, file selection and episode-specific checkpoints guard against resuming a different video. | Tests exercise stream ordering, cancellation, malformed inputs, Torrentio configuration, id mapping, file index semantics and checkpoint merges. `MOCHI_LIVE=1 node --test tests/torrentio.test.mjs` returned 141 live streams for `tt0988824:1:1` and 0 for `kitsu:1555:1:1`. The web app is reader-only: a remote video title renders the Watch in the Mochi apps notice and fires no stream, resource or playback-service requests; playback lives in Mochi Desktop, Mochi for Android and Mochi for iOS. |
| Audio and subtitles | Independent subtitle lookup, deduplication, loading and retry. On desktop the bundled tools probe and adapt audio where possible. | Subtitle validation and Linux media tests passed. A real Windows sound device, Android playback and iOS Safari were unavailable. |
| Discussion → post → manage | Chapter and episode rooms link to whole-work discussion. Users can edit and delete their comments in unlocked rooms or report a concern. | Local SQLite tests cover author restrictions, lock state, duplicate requests, cross-room changes, guest access and moderation. |
| Accounts → connect app | Browser approval with a five-minute code and a forum-only session. Desktop also supports local discussions. | Tests cover code expiry, replay, revocation and privilege limits. Hosted browser-to-device pairing needs a real signed-in session. |
| Backup → restore | Configured addon endpoints and custom manga manifests stay on the device. Restore preserves local configuration. | Snapshot and merge tests passed. Keep previous exports private and save provider settings separately. |

## Measurements

Run with Node 24 on Linux x64 after installing the locked dependencies. See [stream search](benchmarks/journeys-v4.json), [asset decoding](benchmarks/assets-v4.json) and [on-device transport](benchmarks/native-stream-v4.json) for the inputs and summaries.

| Command and metric | Reference | Current |
| --- | ---: | ---: |
| npm run benchmark:journeys · median time to first usable result | 300.76 ms | 20.37 ms |
| Same test · p95 | 306.71 ms | 22.53 ms |
| npm run benchmark:assets · median binary decode time | 698.60 ms | 15.41 ms |
| Same test · median process peak RSS | 279,348 KiB | 53,272 KiB |
| npm run benchmark:stream · first bytes p95 | 590.79 ms | 172.23 ms |
| Same test · seek p95 | 4.18 ms | 2.47 ms |

The search comparison uses timers of 20, 80 and 300 ms, one warmup and ten alternating samples per mode. It measures callback availability, excluding the network, DOM and decoder. Asset decoding uses six cold processes per implementation and 4,603,774 synthetic bytes. The original string iterator materialized intermediate values. The new decoder fills a typed array directly. Worker memory and CPU limits vary from Node.

### v4.1 checklist measurements

Measured 2026-12-17 on Windows x64 (Node v22.22.2, Intel Xeon E5-1620 v3). These are single-sample measurements on one development machine and are not comparable to the Linux reference column above.

| Command and metric | Measured value | Evidence |
| --- | ---: | --- |
| `npm run benchmark:stream-network` · archive.org first byte (Big Buck Bunny / Sintel) | 692.9 / 685.5 ms | [stream-network-v4.1.json](benchmarks/stream-network-v4.1.json) |
| Same run · cold seek at 1 MiB (64 KiB) | 481.1 / 403.7 ms | same |
| Same run · bounded 2 MiB throughput | 0.24 / 1.768 MB/s | same |
| `npm run benchmark:offline-dedup` · bytes saved, re-import / re-import with shared editions | 50.0% / 77.8% | [offline-dedup.json](benchmarks/offline-dedup.json) |
| `npm run soak:sessions` · 4 simulated hours, 2,880 ticks | 38.2 ms wall, 0 leaked listeners, 0 pending timers, heap +3.33 MB | [playback-soak.json](benchmarks/playback-soak.json) |
| `npm run soak:reading` · 1,440 reading turns over both bundled books | 0 resume drift, 23 ms wall, 3.22 / 2.27 ms to paginate Alice / Pride | [reading-soak.json](benchmarks/reading-soak.json) |
| `npm run addon:probe` · 15 offline fixtures | `status: "OK"`, 0 failed | [addon-probe-v4.1.json](audits/addon-probe-v4.1.json) |
| `npm run source:health` · recorded samples | healthy 1, degraded 2, dead 7 | [source-health-v4.1.json](audits/source-health-v4.1.json) |

The complete seven-item status, evidence paths, re-run commands and limitations are in [the v4.1 checklist report](audits/checklist-v4.1-report.md).

Build the Linux stream binary first with npm run stream:build. Set MOCHI_NATIVE_STREAM_BINARY to its absolute path for the tests and benchmark. The transport comparison uses a 2,988-byte legal localhost seed, 20 trials per engine and one warmup. It compares legacy WebTorrent and the bundled Go engine, both already in this repository. It cannot establish playback speed on the Internet or compare against external players.

## Release gates

- Reader waves A-D add \`npm run gate:reader\` (deterministic virtual reader + refreshed reading/playback soaks + benchmark evidence; see [reader-release-gate.md](audits/reader-release-gate.md)) and \`npm run gate:reader:full\` (re-runs the realistic 240-page browser benchmark with latency/window/CLS/request thresholds, evidence in [reader-benchmark.json](audits/reader-benchmark.json)).\n- Run npm run typecheck, npm test, npm run build and the Go race suite in native/stream. The suite includes local database, media, network policy and server-rendered React checks. `npm test` needs FFmpeg on PATH: with FFmpeg on PATH it reported 155 tests, 152 pass, 0 fail, 3 skipped (re-measured 2026-12-18 after the web reader-only change). Without it, the FFmpeg-dependent cases in `tests/desktop-media.test.mjs` fail. The three skips are the native-stream binary, the torrent bridge and the `MOCHI_LIVE`-gated Torrentio case.
- After the build, `node scripts/verify-studio.mjs` checks the packaged Worker, offline artwork, direct film catalog, API paths and source download. Re-measured 2026-12-18 after the web reader-only change: the same 12 routes, 98 offline assets, 16 new illustrations, 3 film stream listings, 51 API paths (the removed `/api/torrent/browser` and `/api/playback-service*` paths are gone) and a matching source ZIP. `npm run addon:probe` (15 offline fixtures) and `npm run source:health` (offline by default) are read-only checks.
- `npm audit --audit-level=moderate` reported 0 vulnerabilities across 760 packages (210 prod, 525 dev, 173 optional, 13 peer); the earlier 11 moderate findings in the Electron packaging dependency chain were not reported at the locked versions. Re-run 2026-12-17 in the final fix pass: still 0 vulnerabilities across the same 760 packages. Avoid running build tools on untrusted inputs.
- Run `npm run test:e2e:deterministic -- --project=desktop` on a browser-equipped checkout; browser matrices and live suites still need a browser-equipped pass before claiming support. On 2026-12-18 `npx playwright test tests/e2e/torrentio.spec.ts tests/e2e/media.spec.ts --project=desktop` passed all 12 Torrentio tests (web notice without stream requests plus native Desktop handoff and Torrentio settings) and the imported-MP4 local playback test; two unrelated `media.spec.ts` cases still fail on copy/fixture drift (the public-domain book test looks for "Alice in Wonderland" while the catalog says "Alice's Adventures in Wonderland", and the MAL import progress field reads 0 instead of 4).
- Live source checks sampled catalog data, chapter lists and images, and byte ranges from open films. MangaDex refused a request and Europe PMC timed out. Catalog responses do not establish an end-to-end stream. The web app is reader-only: remote video titles show the Watch in the Mochi apps notice without stream requests, and playback is verified only inside the native apps.
- The Windows x64 portable archive is unsigned and cross-built. Verify on a Windows PC before distributing it as a supported installer. New Android and iOS packages require their respective SDKs and device checks.
- The theme uses existing 140, 220 and 320 ms motion tokens with reduced-motion handling. Verify contrast, focus, fullscreen, animations, touch gestures and narrow screens on real hardware.
