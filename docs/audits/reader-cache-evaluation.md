# Reader image cache evaluation

## Current layers

| Layer | Bound | Scope | Notes |
| --- | --- | --- | --- |
| Raw page LRU (`server/manga.mjs`) | 32 MB / 128 entries | Process | Shared streaming single-flight; streams first request before upstream completes. |
| Transformed variant LRU | 24 MB / 96 entries | Process | Keyed by source URL, width bucket and WebP/AVIF format. |
| Image dimension cache | 1,024 entries / 30 min | Process | Header prefix parsing, single-flight; exposed at `/api/image-meta`. |
| Browser HTTP cache | `max-age=86400` | Per browser profile | Effective once a response has `Content-Length` (cached/transformed responses). |
| Client ratio persistence | 1,200 entries | localStorage | Small aspect-ratio records only; pruned by insertion order and validated on load. |

## Bounded disk cache assessment

A process-external disk cache for proxied page images was evaluated and intentionally
not added in this pass:

- The production worker runs on an edge runtime without a writable bounded
  filesystem; any disk path would be local-runtime only and would need a separate
  storage adapter, eviction loop, and degraded-mode tests.
- Source URLs often contain signed or rotating tokens and the upstream response is
  user-requested third-party content. Persisting it indefinitely adds retention and
  cleanup obligations that an in-memory LRU plus browser cache avoids.
- The realistic benchmark shows the measurable warm-path bottleneck was HTTP
  caching of streamed chunked responses, not cold process memory. Raw streaming
  keeps the first byte path fast; transformed and cached responses now carry
  `Content-Length` so the browser caches them for 24 hours, covering repeat opens
  and chapter revisits without server disk state.
- Local static assets already use a bounded 32 MB in-memory cache with Brotli/gzip
  variants; disk-backed caching there would only help across restarts and is outside
  the reader hot path.

## Measured effect

Realistic mobile benchmark (240 pages, 1-3 MB pages, 4x CPU / 4 MB/s throttle;
`docs/audits/reader-benchmark-realistic-before.json` vs `reader-benchmark.json`):

- Vertical cold: first page 2739 ms -> 1594 ms, jump 5857 ms -> 1610 ms,
  image bytes 41.3 MB -> 7.8 MB, scroll frame rate 18.5 -> 48.6 fps,
  scroll CLS 0.08 -> 0.02.
- Paged cold: turn P50 502 ms -> 143 ms, P95 1365 ms -> 247 ms,
  image bytes 27.1 MB -> 4.0 MB, long frames 33 -> 5.
- Warm vertical: jump 722 ms -> 147 ms, warm image transfer bytes
  7.2 MB -> 0-1.2 MB (a deferred fingerprint proxy scan can add one raw fetch).
- Warm paged: turn P50 193 ms -> 63 ms, warm image transfer bytes 0-1 MB.
- Benchmark timings vary with host load; the structural gains (virtualization,
  byte reduction, cached revisits) remain stable across runs.

Revisit disk persistence if telemetry shows a high rate of repeat chapter opens
after local server restarts; the existing variant size/key accounting can be reused
as the eviction policy.

## Decision after live-source validation

The 2026-12-21 live probe (`docs/audits/reader-live-validation.md`) confirmed
metadata parsing, raw image proxy, and WebP/AVIF transcoding against all seven
configured manga sources. The realistic benchmark already shows warm revisits
served from browser HTTP cache and the in-memory variant/raw LRUs (warm vertical
image transfer bytes = 0). There is no measured cross-restart hit demand yet, so a
local-only disk cache would add retention, cleanup, and signed-URL invalidation
complexity without evidence of a benefit. Keep the bounded memory + browser cache
design and leave disk persistence deferred.
