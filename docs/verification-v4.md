# Mochi 4 release checks

## Illustrated web release

Run `npm run build && node scripts/verify-studio.mjs` with Node 24 to check the packaged Worker, offline artwork, direct film catalog and portable source download. `node --test tests/views.test.mjs` checks rendered controls and saved preferences. These checks do not measure browser rendering or playback. The Playwright suite includes the feature carousel, reading layout, theme change and history restoration.

## What to try

| Journey | Change | Evidence and remaining checks |
| --- | --- | --- |
| Home → story → Back | Illustrated day and night story carousel, quick switcher, direct actions and full title routes. History entries hold the edition and return target. | Node renders guest and returning homes and title controls. Browser focus, history and scroll need a visual pass. |
| Search → editions → resume | Groups related editions, prioritizes readable or local matches and limits concurrency to six. Returning to an unfinished search reuses completed groups. | Malformed catalog rows and duplicate IDs covered by tests. Long list scrolling and slow responses still need browser QA. |
| Manga → chapters → reader | The Last Delivery ships in the offline shell. Choose a chapter, jump by thumbnail, change layout or use two-page spreads. The list scans stored keys in one transaction and offers small download batches. | Both chapters and six page assets checked. Browser spec covers forward, back and refresh. Test actual offline storage quotas and gestures on devices. |
| Library → text reader | Chapter-aware pagination, literal in-book search, device speech and character offsets for resume. | Included books yield 12 and 61 chapters. Unicode and old offsets tested. Speech depends on the installed voices. |
| Movie or episode → source → playback | Progressive results, direct-link priority, source, quality and release filters. Results stay in place during selection. Exact MAL mapping, file selection and episode-specific checkpoints guard against resuming a different video. | Tests exercise stream ordering, cancellation, malformed inputs, Torrentio configuration, file index semantics and checkpoint merges. Real upstream availability and playback remain device-specific. |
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

Build the Linux stream binary first with npm run stream:build. Set MOCHI_NATIVE_STREAM_BINARY to its absolute path for the tests and benchmark. The transport comparison uses a 2,988-byte legal localhost seed, 20 trials per engine and one warmup. It compares legacy WebTorrent and the bundled Go engine, both already in this repository. It cannot establish playback speed on the Internet or compare against external players.

## Release gates

- Run npm run typecheck, npm test, npm run build and the Go race suite in native/stream. The suite includes local database, media, network policy and server-rendered React checks.
- The production dependency audit and desktop audit found zero reported vulnerabilities. The full development tree still has 11 moderate findings in the Electron packaging dependency chain. Avoid running build tools on untrusted inputs.
- The Sites skill requires its managed browser helper for browser QA. It was unavailable in this workspace. Playwright cases were enumerated only. Run npm run test:e2e:experience and npm run test:player in a browser-equipped checkout before claiming a browser matrix pass.
- Live source checks sampled catalog data, chapter lists and images, and byte ranges from open films. MangaDex refused a request and Europe PMC timed out. Catalog responses do not establish an end-to-end stream. Webtor can refuse embedded sessions, particularly on Safari. Its first-party tab and direct HTTPS sources remain alternatives.
- The Windows x64 portable archive is unsigned and cross-built. Verify on a Windows PC before distributing it as a supported installer. New Android and iOS packages require their respective SDKs and device checks.
- The theme uses existing 140, 220 and 320 ms motion tokens with reduced-motion handling. Verify contrast, focus, fullscreen, animations, touch gestures and narrow screens on real hardware.
