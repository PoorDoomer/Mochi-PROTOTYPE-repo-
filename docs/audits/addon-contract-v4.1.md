# Addon contract probe and source health (v4.1, item 4)

Delivered by the addons/community node. Everything here is fixture-driven and
offline-safe: no third-party request, account or credential is used by the
tests or the default script modes.

## 1. Bounded addon contract probe

Files: `sdk/manga-addon/probe.mjs` (engine + CLI), `sdk/manga-addon/fixtures.mjs`
(15 offline fixtures), `sdk/manga-addon/README.md`, `sdk/manga-addon/package.json`
(`npm run probe`), `server/manga-addons.mjs` (shared contract validation),
`tests/addon-probe.test.mjs`.

One diagnostic story per addon:
`manifest → search → details → chapters → pages → decode → download → offline-resume`.

`validateAddonPayload(m, action, payload)` and `validateAddonImage` are now
exported from `server/manga-addons.mjs` and used by both `customMangaApi` and the
probe, so a probe reports exactly the shape/host violations the server would
raise. Response normalization is unchanged.

Reported as JSON per run: `ok`, `failingStep`, per-step `ms` and `detail`,
`violations` (`type`: `policy`, `shape`, `mime`, `size`, `http`, `redirect`,
`deadline`, `network`), `warnings`, `recovery` entries and a `summary`
(`titles`, `chapters`, `pages`, `decodedPages`, `bytes`, `packageSha256`,
`transportCalls`).

Roadmap #5 constraints as implemented:

| Constraint | Implementation |
| --- | --- |
| Bounded titles/pages/bytes/concurrency | `PROBE_LIMITS`: 3 titles inspected (1 for details), 2 chapters, 3 pages/chapter, 2 MB/page, 6 MB total, 64 KB manifest, 512 KB JSON, 8 s per request, 30 s total, sequential (`concurrency: 1`), one pages refresh per chapter |
| Production URL policy | Manifest preflight is the same rule as `validateMangaManifest`: public HTTPS `/manifest.json` without a query (`safeUrl`); every resource and image URL is re-checked by `safeUrl`/`validateAddonImage` |
| Exact image host declarations | Pages are validated through `validateAddonPayload`, which requires the declared host and path prefix |
| Never run addon JavaScript | HTTP GET of JSON/image bytes only; no scripts, workers or `eval` |
| Sanitized diagnostics | `sanitizeUrl` keeps origin + path only; report never contains query strings or credentials |
| Opt-in third-party probing | `--live <manifest>` only; fixture mode uses an in-memory transport |

Fixtures and expected outcome (`node sdk/manga-addon/probe.mjs --fixture all`):

| Fixture | Expected |
| --- | --- |
| `working` | completes all 8 steps through offline resume |
| `expired-image` | two bounded pages refreshes recover the expired links |
| `expired-image-unrecoverable` | fails at `decode` (`http` violation) after one refresh attempt |
| `manifest-schema` | fails at `manifest` (shape) |
| `manifest-private-host` | fails at `manifest` (policy) |
| `manifest-endpoint-query` | fails at `manifest` (policy), 0 transport calls, no query echoed |
| `search-shape`, `search-html` | fail at `search` (shape / mime) |
| `details-shape`, `chapters-shape` | fail at `details` / `chapters` (shape) |
| `chapters-descending` | succeeds with one ordering warning |
| `pages-host` | fails at `pages` (policy) |
| `image-mime`, `image-signature` | fail at `decode` (mime) |
| `image-size` | fails at `decode` (size) |

Offline resume is proven by swapping the transport for one that throws: an
offline step that touched the network would fail, and every digest is re-read
from the in-memory package only (`networkCalls: 0`).

## 2. Source health

Files: `server/providers.mjs` (`sourceHealthVerdict`, `sourceHealthReport`,
`sanitizeHealthMessage`), `src/core/streamSearch.ts` (`classifySourceHealth`,
`sanitizeHealthMessage`), `src/features/ProviderHub.tsx` (Library tools source
health list: state · reason · timestamp · latency, per-source result, summary
counts and a JSON export), `scripts/check-source-health.mjs`,
`tests/fixtures/source-health-recorded.json`, `tests/source-health.test.mjs`.

Classification rules (identical on server and client, asserted by the test):

| Observed sample | State | Reason | Retryable |
| --- | --- | --- | --- |
| Success, no message | healthy | `ok` | no |
| Timeout / aborted | degraded | `timeout` | yes |
| Malformed payload or contract violation | dead | `malformed` | no |
| Rejected configuration link (Torrentio, addon endpoint query) | dead | `configuration` | no |
| HTTP 429 / rate limit | degraded | `rate-limited` | yes |
| HTTP 5xx / service unavailable | degraded | `server-error` | yes |
| HTTP 4xx / refused | dead | `refused` | no |
| Unknown failure, unreachable | degraded | `unavailable` | yes |

Recorded cases reproduced from `docs/verification-v4.md` and
`docs/audits/torrentio-embed-2026-10-13.md`: MangaDex refused (dead/refused),
Europe PMC timeout (degraded/timeout), malformed catalog rows (dead/malformed),
Torrentio `/configure`, query and repeated-settings links (dead/configuration),
Torrentio 403 refusal (dead/refused), a later healthy MangaDex ping
(healthy/ok), and a configured addon with a private query (degraded/unavailable,
query redacted from the diagnostics).

`node scripts/check-source-health.mjs` prints the recorded report with no
network access (the test runs it under a `fetch` that throws). `--live`
(`--timeout=`) is opt-in: it calls `remote()` sequentially on the recorded
endpoints, classifies the observation, marks unreachable sources
`status: "SKIPPED"` and exits 0 when offline.

## 3. Honest limits

- No live third-party account, addon host or credential is used. Live mode of
  the probe and the script was not run against real services for this evidence.
- The probe checks declared MIME types and image signatures; it does not decode
  pixels, lay out pages or verify visual content.
- Source health is a point-in-time classification of one sample; a transient
  4xx refusal is treated as dead until a later healthy sample proves otherwise.
- Browser rendering of the source-health list is covered by the Playwright
  workspace/expansion specs only; the SSR view test here proves markup and
  classifier wiring, not layout.
