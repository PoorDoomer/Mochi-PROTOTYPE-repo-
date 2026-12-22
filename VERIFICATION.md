# Mochi engineering verification — 2026-12-22

Scope: `wt/docs-api-perf` documentation, OpenAPI and build/payload pass on top of `74fd0b8`. This is an internal engineering record, not an independent security certification. 5.0 readiness gaps and release gates are tracked in the [5.0 readiness audit](docs/audits/mochi-5.0-readiness-audit.md) and [5.0 release checklist](docs/audits/mochi-5.0-release-checklist.md); report the release-commit results separately once all gates run.

| Check | Result | Boundary |
| --- | --- | --- |
| TypeScript (`npm run typecheck`) | Pass | Run on this worktree before commit. |
| Node unit/integration (`npm test`) | **311 tests: 304 passed, 7 skipped, 0 failed** | Skips are generated player fixtures, native-binary/live opt-ins; see per-test skip messages. |
| Production build (`npm run build`) | Pass | Build emits canonical/OG/Twitter URLs from build origin and injects the meta CSP; inspect `dist/client/sw.js` and `dist/server/index.js`. |
| Packaged Worker/offline graph (`node scripts/verify-studio.mjs`) | Pass | 12 routes, 76 precached assets, 60 API paths and matching source ZIP verified. |
| OpenAPI contract (`tests/openapi.test.mjs`) | Pass | **60 documented paths** covering the expected Worker/local/native route inventory, methods, required parameters and security flags; `info.version` is `5.0.0`. |
| Dependency audit (`npm audit --audit-level=moderate`) | **3 high, 0 critical** on this worktree | Not green; dependency remediation remains a P0 5.0 release gate. |
| Deterministic browser suites | Not re-run in this docs/API/payload worktree | The 5.0 readiness audit records baseline/WIP failures that must be fixed and rerun on the release commit. |
| Instrumented Node coverage | 81.08% lines / 72.07% branches / 81.43% functions recorded in the 5.0 readiness audit | Instrumented imported modules only; not whole-project coverage and not React/native certification. |
| Native Android / desktop / iOS | Not re-certified here | Published Android test packages are debug-signed, desktop test packages are unsigned, and iOS has no verified release binary. Signed artifacts, physical-device checks and codec/player validation remain release gates. |

## Build payload and service-worker precache

Measured with `npm run build` and `node scripts/verify-studio.mjs` on this worktree:

| Metric | Baseline | After this pass |
| --- | ---: | ---: |
| Service-worker `PRECACHE` entries | 129 | **76** |
| Service-worker precache bytes | 6,508,940 (6.21 MiB) | **2,909,357 (2.77 MiB, −55.3%)** |
| Embedded Worker assets | 139 | 139 |
| Raw embedded client bytes | 17,193,805 (16.40 MiB) | ~17.21 MB (16.41 MiB; includes the source ZIP with the new helper/tests) |
| Worker bundle `dist/server/index.js` | 23,420,735 bytes (22.34 MiB) | **~22.31 MiB (~23.39 MB decimal)** |

Precache policy (`scripts/build-helpers.mjs`):

- Keeps `/`, shell icons/manifest, fonts (`fredoka.woff2`, `mochi.woff2`), shell artwork (`mochi-journey`, `mochi-night`, `movietime`, `rabbit`, `mochi-stamps-*`, `sprouts-*`) and built route JS/CSS chunks (including the PDF route chunk) needed for the offline reader shell.
- Omits `pdf.worker.min-*.mjs`, optional `hls-*`/`shaka-player.*` streaming chunks, public-domain demo texts (`pride.txt`, `alice.txt`), catalog/demo cover images, catalog SVG covers, delivery demo pages, social cards, `/opds-example.json`, `/api-docs/*` and download `.zip` artifacts. Omitted static/lazy assets are served online and runtime-cached on first use by `public/sw.js`.

Remaining embedded payload is intentional for current single-file/local hosts: `/mochi-source.zip` (7.36 MiB), Swagger UI bundle (1.51 MiB), PDF worker (1.21 MiB) and downloadable addon/SDK ZIPs remain embedded because `/mochi-source.zip`, `/api-docs`, `/addon-starter.zip` and `/manga-addon-sdk.zip` are public routes and `verify-studio.mjs` checks the source ZIP. Moving those build-only artifacts to external/static hosting is a follow-up release optimization; see [deployment payload notes](docs/deployment.md#payload-and-precache-footprint).

Canonical/social URL check: building without env keeps `https://mochi.bnadm.com`; building with `VITE_MOCHI_PUBLIC_ORIGIN=https://mochi.example.test` rewrote `canonical`, `og:url`, `og:image`, `og:image:secure_url` and `twitter:image`, removed the hardcoded default, and kept the injected CSP meta tag.

## Historical performance evidence

The earlier 2026-10-11 engineering baseline (commit `042e10437fa1680a3df09567f3c2572fb54a7bcd`, 30 Node regressions, old browser counts and coverage) is preserved for history in [the engineering report](docs/audits/engineering-2026-10-11.md), [raw benchmark samples](docs/audits/engineering-benchmarks.json) and [machine-readable verification](docs/audits/verification-2026-10-11.json). Those counts are historical, not current 5.0 certification. Current reader performance evidence lives in [before/after](docs/audits/mochi-before-after.md), [SOTA benchmark](docs/audits/sota-benchmark.md), [reader benchmark JSON](docs/audits/reader-benchmark.json) and [gate results](docs/audits/reader-release-gate.md); rerun `npm run gate:reader` and `npm run benchmark:sota` on the release commit.

## Authorization, source and platform limits

The hosted owner dashboard is account-authorized; guest reading remains available. Forum writes, private connections and cloud sync require sign-in. Production smoke checks verify guest denial and forged-header denial separately from trusted-transport unit tests. Provider-token fixtures verify storage/authorization/request contracts, not a real personal OAuth grant.

Cloud sync validates nested snapshots and atomically acknowledges one winner per revision. Its 900 KB metadata ceiling, whole-snapshot timestamp arbitration and cross-store localStorage/IndexedDB atomicity remain limitations. Backups allow 10 MB metadata and optional 200 MB / 3,000 stored files; configured addon URLs may include access keys and backups must remain private. Provider vault credentials are excluded. Downloads remain device-local.

The 27 bundled manga adapters implement provider HTTP contracts independently; source availability varies and some sources have documented gaps (for example Asura tiled pages are unsupported). Stremio HTTP compatibility is subject to codec/DRM/torrent/platform limits. Kindle DRM and direct Anna's Archive/Z-Library acquisitions remain unimplemented, explicitly labeled capabilities. Public-domain books, DRM-free files, OPDS and available OA papers have in-app readers.

This is an internal adversarial engineering review, not independent security certification or proof of universal fastest-reader/player performance. See [remaining debt and engineering highlights](docs/audits/engineering-2026-10-11.md), [the ranked roadmap](docs/roadmap.md) and the [5.0 readiness audit](docs/audits/mochi-5.0-readiness-audit.md).
