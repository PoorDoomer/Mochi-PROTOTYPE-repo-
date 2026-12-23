# Testing Mochi

Use Node 24+, `npm ci`, and Chromium installed through `npx playwright install chromium` (or `--with-deps` on a supported system). No account is required for the guest reader.

```sh
npm run typecheck
npm test
npm run test:coverage
npm run build
node scripts/verify-studio.mjs
npm run test:e2e:deterministic
npm audit --audit-level=moderate
npm run db:generate
```

The current Node suite has **311 tests (304 passed, 7 skipped, 0 failed)** on this worktree; skips are environment/native/live opt-ins. Rerun `npm test` and update the recorded count in [VERIFICATION.md](../VERIFICATION.md) when suites change; do not carry old counts forward in release notes.

The deterministic runner is portable across shells. It sets `MOCHI_QA_OFFLINE=1` and excludes `@live` stories; the QA Worker's outbound seam returns only explicit fixtures and rejects other outbound requests. Playwright always starts its own Worker and refuses an occupied QA port, preventing stale builds or the wrong outbound mode from passing unnoticed. Stop a manually started audit Worker before running suites. CI pins actions by commit, uses read-only repository permissions and saves traces/screenshots on failures. The workflow must be executed in the repository's own GitHub environment before claiming hosted CI success.

`npm run test:e2e` includes live sources. To run only those checks: `npm run test:e2e -- --grep @live`. Source downtime is a live integration failure and should remain visible without making every contributor's deterministic checks depend on it.

`npm run probe:reader:live` exercises configured manga sources, image dimension metadata and WebP/AVIF transforms against the live network and reports per-source status; it is a manual validation tool, not part of the deterministic suite. See `audits/reader-live-validation.md`.

## Boundaries

- Node regressions exercise real functions. Worker concurrency tests use real temporary SQLite and the actual handlers; their identity headers represent the trusted transport seam, not a hosted-header spoofing test. Hosted authentication is checked separately.
- Playwright starts `scripts/dev-worker.mjs` at `127.0.0.1:8787`, applies actual SQL migrations to a QA D1 database, and traverses browser → Worker → D1 → response. DEV_AUTH and test keys belong only to this runner. Neither is a production default.
- Tests are sequential with isolated browser contexts at 1440px and 390px. Provider fixtures cover exact contracts, failures, media bytes and private-account operations. They do not prove a real OAuth grant works.
- Live manga journeys decode real first/second chapter images, change pages and reload resume state. The live paper test resolves an actual DOI and opens its OA PDF. Name live tests `@live` and describe fixture substitutions explicitly.
- The queue harness bundles the actual queue and replaces browser/provider I/O only. It checks cancellation, persistence cadence, declared lengths, compressed transfers, capacity and durable completion without exposing test hooks in production.
- Node coverage measures instrumented imported modules, including test helpers; esbuild-generated/data-URL modules and React UI are not a complete application coverage denominator. Browser stories provide separate behavioral evidence. Do not label Node's aggregate as whole-project coverage.

## Accessibility and native verification

With the QA Worker running, execute `node scripts/audit-workspace.mjs` and `node scripts/audit-interactions.mjs`. `node scripts/audit-readers.mjs` owns a temporary local runtime. These scan four themes at two widths; interaction checks include a long conflicting title and an active cancellable search. Axe and overflow checks complement keyboard/touch stories and screenshot inspection. EPUB chapter markup is audited separately outside its script-free sandbox; frame title/isolation is checked in the real reader. Human screen-reader testing remains necessary.

`npm run desktop:prepare` copies the built client and server/shared schema into the shell. `npm run test:desktop` requires a working display or Xvfb and exercises isolation, IPC rejection, imported MP4/fullscreen and a real seeded torrent. Set `MOCHI_ELECTRON_BINARY=/absolute/path/to/packaged/mochi-desktop` to test packaged resources. The container test uses `--no-sandbox`; the launcher does not. Android build success and mobile browser tests do not certify Android native UI. iOS requires Xcode.

## v4.1 checklist suites

`npm test` includes the v4.1 checklist coverage: `tests/playback.test.mjs` (recovery, audio selection and mid-playback switching), `tests/playback-soak.test.mjs` (4 simulated hours), `tests/content-store.test.mjs` and `tests/reader-anchors.test.mjs` (content-addressed vault, durable anchors), `tests/addon-probe.test.mjs` (15 offline addon fixtures), `tests/source-health.test.mjs` (recorded source-health cases), `tests/community-sync.test.mjs` (409 review/merge, moderation, pairing), `tests/monitoring.test.mjs` and `tests/backup-local.test.mjs`.

```sh
npm run benchmark:stream-network   # public HTTPS range sample; exits 0 with status SKIPPED off-network
npm run benchmark:offline-dedup
npm run fixtures:anchors
npm run soak:sessions
npm run addon:probe                # offline fixtures only
npm run source:health              # offline by default; append -- --live to opt in
```

No new dependencies were added for these. `benchmark:stream-network` and `soak:sessions` write the evidence under `docs/benchmarks/` and `docs/audits/`; rerunning them replaces those files. Status, evidence and limitations for all seven checklist items are in [audits/checklist-v4.1-report.md](audits/checklist-v4.1-report.md).

## v5 library and streaming suites

`npm test` includes `tests/library-delete.test.mjs`, `tests/history-visits.test.mjs` and `tests/rating-personal.test.mjs` plus the extended id-mapping cases in `tests/torrentio.test.mjs`. `npm run test:library` runs the three focused suites directly.

```sh
npm run test:library        # the three library/history/rating suites
npm run browser:library     # Chromium run against a dev server started with npm run dev
npm run probe:streaming     # live id-chain requests behind the v5 streaming audit (needs network)
MOCHI_LIVE=1 node --test tests/torrentio.test.mjs
MOCHI_LIVE=1 npx playwright test tests/e2e/live-naruto.spec.ts --project=desktop
```

`browser:library` expects `npm run dev` on 127.0.0.1:5173 and reuses the installed Playwright Chromium; it checks grid and bulk delete, the sync tombstone, history-only visits, rating persistence across reload and a 360 px overflow pass. `tests/e2e/live-naruto.spec.ts` is `@live` and therefore excluded from the deterministic run. Root causes, evidence and limitations are in [audits/v5-library-streaming-report.md](audits/v5-library-streaming-report.md).

## 5.0 docs, OpenAPI and payload checks

`npm test` also runs `tests/openapi.test.mjs` (asserts OpenAPI 3.1 validity basics, `info.version: 5.5.0`, and that the documented routes/methods/security flags cover the Worker, local-auth, OIDC and native-desktop inventory — currently 60 paths) and `tests/build-config.test.mjs` (canonical/OG/Twitter origin rewriting, meta CSP injection, service-worker precache filtering (including the PDF worker and theme bootstrap)).

```sh
npm run build
node scripts/verify-studio.mjs
VITE_MOCHI_PUBLIC_ORIGIN=https://mochi.example.test npm run build
```

The build logs embedded asset and precache totals. The precache keeps shell icons/manifest/fonts/artwork and built route JS/CSS chunks but omits the PDF worker, optional HLS/Shaka engines, catalog/demo covers and public-domain texts; `verify-studio.mjs` checks the 60 OpenAPI paths, precached offline graph and source ZIP. For canonical URL testing, inspect `dist/client/index.html` after building with and without `VITE_MOCHI_PUBLIC_ORIGIN`/`MOCHI_PUBLIC_ORIGIN`; unset builds keep the default `https://mochi.bnadm.com` origin. Remaining embedded payload sizes are documented in [deployment](deployment.md#payload-and-precache-footprint).

## Reproducing optimization evidence

```sh
npm run benchmark:compare
```

This runs frozen benchmark-only reference implementations from commit `042e10437fa1680a3df09567f3c2572fb54a7bcd` and current production algorithms sequentially with identical inputs. References stay outside production imports, so ZIP users can reproduce the comparison without private Git history. The report includes raw samples, workload, Node/CPU and limitations. Stop browsers/builds before measuring. `MOCHI_BENCH_OUTPUT` selects the JSON destination. See [the engineering report](audits/engineering-2026-10-11.md) for recorded results.

Use small, adversarial tests for invariants and full journeys for user behavior. Add regression tests before risky changes; avoid tests that simply restate a reversible visual edit. Concurrency, offline recovery, malformed imports, quota failure and real reader progress deserve explicit failure-path coverage.

## Reader optimization gates and benchmarks

The reader waves are covered by unit, browser and soak gates:

```sh
npm run gate:reader         # deterministic virtual reader/comic/text soak + refreshed reading/playback soaks + evidence check
npm run gate:reader:full    # also re-runs the realistic 240-page browser benchmark with gates enabled
npm run gate:release        # typecheck + unit tests + build + fast reader gate
MOCHI_BENCH_WRITE=1 npm run benchmark:reader
MOCHI_BENCH_PROFILE=synthetic npm run benchmark:reader
npx playwright test tests/e2e/reader-parity.spec.ts tests/e2e/reader-gpu.spec.ts --trace=off
npm run benchmark:sota       # head-to-head Fenwick lookup vs linear scan, streaming ZIP vs full unpack, prefetch throughput
npm run reader:core:demo    # standalone 25k-page virtual timeline demo for the forkable @mochi/reader-core package
node --test tests/reader-core.test.mjs tests/reader-panels.test.mjs tests/reader-gate.test.mjs
```

`tests/reader-performance.test.mjs`, `tests/reader-formats.test.mjs` and `tests/reader-gate.test.mjs` cover adaptive windows/prefetch, PDF/EPUB/comic helpers and the deterministic long-session soak. `scripts/gate-reader.mjs` refreshes and verifies the accelerated reading/playback soak evidence, validates the committed realistic browser benchmark gate and writes `docs/audits/reader-release-gate.json` / `.md`. The browser benchmark adds a `gate` block with latency, mounted-window, CLS, FPS and image-request ceilings and exits non-zero when `MOCHI_BENCH_GATE=1`. `@mochi/reader-core` (`packages/reader-core/`) is the dependency-free engine package with README, exports and interactive demo; `benchmark:sota` writes `docs/audits/sota-benchmark.{json,md}` and is enforced by `gate:reader`. The realistic profile measures a 240-page chapter on 390x844 @2x with 4x CPU slowdown, 4 MB/s / 50 ms network and end-to-end image proxy/cache/transcoder against stubbed upstreams; it is a repeatable regression gate, not a real-device or wall-clock endurance claim. `tests/e2e/reader-parity.spec.ts` exercises PDF fit/layout/search/text layer, EPUB live CSS/footnote/search/columns/prep, and lazy-evicting local CBZ object URLs.

## Complete product journeys

```sh
npx playwright install --with-deps chromium firefox webkit
npm run build
MOCHI_QA_OFFLINE=1 npm run test:e2e:experience
```

The experience configuration runs the same connected stories at 320, 390, 768, 1440 and 1920 pixels in Chromium, plus Firefox desktop and WebKit mobile. Stories cover list → detail → reader → Back/Forward, URL filters and pagination, refresh/deep links, more than 32 chapter switches, slow obsolete responses, missing content, image retries, early cached-image loads, frame-sampled theme contrast, keyboard focus, transient dialogs and forum context. File/provider mocks explicitly block service workers to prevent intercepted requests being bypassed; existing offline stories use the real worker instead.

A separate audit Worker can use `MOCHI_QA_PORT=8791 MOCHI_QA_STORE=.wrangler/audit-d1 MOCHI_QA_OFFLINE=1 node scripts/dev-worker.mjs`; point the scanner at it with `MOCHI_AUDIT_URL=http://127.0.0.1:8791 npm run audit:experience`. Its lifetime and database are independent of the browser suite. Default suite behavior still uses port 8787.

With a freshly built QA Worker running, `npm run audit:experience` scans every route at five widths, adds four-theme chapter/reader states, and saves screenshots plus raw axe/overflow results under `audit-reports/experience`. These checks do not replace human screen-reader, real-device gesture or extended-session profiling.

For an equivalent before/after navigation benchmark, build commit `ce4ab3e` in a separate checkout and run `MOCHI_BASELINE_CLIENT=/absolute/baseline/dist/client npm run benchmark:experience`. Both builds receive identical controlled responses on equivalent local static servers. Seven fresh contexts per width/phase measure repeat search requests, restored scroll and return timing; automation timing includes Playwright overhead. Stop other test/build jobs before measuring. Raw samples live in `docs/audits/experience-benchmarks.json`.

## Playback gates and benchmarks

Install FFmpeg and the three Playwright engines, then generate original test content:

```sh
npx playwright install --with-deps chromium firefox webkit
npm run fixtures:player
npm run build
npm run test:player
npm run benchmark:player -- --before
npm run benchmark:player -- --reference
npm run benchmark:player
```

`playwright.player.config.ts` uses its own Worker/D1 port and blocks service workers to isolate media fixtures. The suite covers real MP4/HLS/DASH decoding, selected episodes, history/refresh/resume, transient segments, expired URLs, manual retry, keyboard/fullscreen and five layout widths. Torrentio transport checks use declared fixtures; they do not prove the external provider permits a real user. The ordinary deterministic suite retains service-worker/offline coverage. CI generates fixtures with FFmpeg, which is a test prerequisite only.

Seek presentation accepts a frame within 0.5 seconds of the requested timestamp because playback advances after seeking; it is not a frame-accuracy test. An earlier 0.2-second harness window could miss an already resumed frame and falsely time out; all final variants use the same corrected condition.

The benchmark preserves the old component under `tests/benchmarks/`, also exercises unconfigured hls.js/Shaka references, and reports actual presented-frame startup and seeking. Its three samples per case are exploratory, not statistically conclusive. Main-thread task duration and JS heap are narrower than total decoder/GPU CPU and memory. See [measured results and conditions](player.md).

## Web reader-only gates

`tests/e2e/torrentio.spec.ts` covers the web read-only contract: opening a remote video title on plain web renders the **Watch in the Mochi apps** notice, fires no `/api/stream-ids`, `/api/addons/resource`, `/api/torrent/browser` or `/api/playback-service*` request, and mounts no player or iframe. The same file keeps the native Desktop handoff checks (`window.mochiDesktop` with mocked `streamTorrent`/`playTorrent`) and the Torrentio settings/install checks. `tests/e2e/media.spec.ts` still verifies that an imported MP4 plays in the local video reader, which remains a web feature.

The legacy media-service suites (`tests/media-service.test.mjs`, `tests/e2e/media-service.spec.ts`, `playwright.media.config.ts`, `npm run test:media` / `test:e2e:media` / `benchmark:media`) were removed on 2026-12-18 with `server/media/*` and the Worker playback-service relay. The native stream engine's desktop HLS pipeline is still covered by `npm run media:build` and `npm run test:desktop:media`.

The player harness also supports `MOCHI_BENCH_PROTOCOLS`, `MOCHI_BENCH_NETWORKS`, `MOCHI_BENCH_RUNS` and `MOCHI_BENCH_LABEL` for focused, named runs. [The frozen v14 player source and commands](../tests/benchmarks/apex-v14/README.md) preserve VideoPlayer, PlaybackSession and core/playback together from commit `59774c17699238eda817adc0149bff944e580c7d`. A native codec reference is a narrower workload than Mochi's UI/state layer. Failed presented-frame seeks remain in the raw results.
