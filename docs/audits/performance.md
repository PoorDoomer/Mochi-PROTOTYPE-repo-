# Performance review and measurements — Mochi 3

The subsequent engineering pass adds measured identical-input merge and queue comparisons in [engineering-benchmarks.json](engineering-benchmarks.json), reproduced with `npm run benchmark:compare`. See [scope, tables and limitations](engineering-2026-10-11.md). The player measurements below are historical and separate from that algorithmic comparison.

Run `npm run build`, then `npm run benchmark`. The script creates a 1080p/30fps H.264 clip with FFmpeg, measures five Chromium playback samples for Mochi and native browser controls, three seeks per sample, FCP/LCP, compressed client bundles, and the actual forum query over 10,000 SQLite threads. It records the query plan, CPU/Node/Chromium and frame counters. Use `MOCHI_BENCH_CLIP` to reuse a clip and `MOCHI_BENCH_OUTPUT` to choose a report path. Complete samples are in [benchmark.json](benchmark.json).

| Metric             |    Mochi | Native browser controls |
| ------------------ | -------: | ----------------------: |
| Median first frame |  20.2 ms |                 27.1 ms |
| Median seek        | 254.9 ms |                279.2 ms |

Home FCP median: 276 ms; LCP median: 332 ms. Initial application JS: approximately 280 KB / 87 KB gzip. The indexed forum query over 10,000 threads measured 0.20 ms median and 1.93 ms p95. One dropped frame was reported across five Mochi samples; counters include decode/seek work rather than only presented playback frames.

The final run used Node 24.19, headless Chromium 156, three reported virtual CPU cores on an Intel Xeon Platinum 8573C, and a generated 18-second H.264 clip. Native builds and other browser audits were stopped. These are environment-specific measurements. Both players share Chromium's decoding pipeline; this is not a comparison against mpv/VLC hardware decoding or a universal fastest-player ranking.

## Implemented controls

- Lazy feature execution, PDF.js/Citation.js imports and HLS engine; native browser decoding. Heavy parsers do not execute on the home screen. The service worker warms application assets in the background to make all reader formats available offline; this deliberately trades a one-time background transfer for offline completeness.
- Bounded HLS forward/back buffers, asynchronous archive expansion, throttled video progress writes, stable no-op entry updates, reused IndexedDB connections and bounded decoded static-asset caches.
- Library pages mount at most 60 entries. Filtering/searching still covers the complete collection, including entries beyond the visible page. A browser journey exercises 10,000 entries and later-page search.
- Indexed thread/reply/vote queries; bounded listings; immutable hashed assets and a versioned offline cache.
- Paged manga renders one or two spread pages and prefetches the next. Vertical reading keeps at most seven images mounted, preserving page aspect ratios. Per-page loading/retry does not rerender every library cover. Chapter downloads use two concurrent image requests, a 200 MB chapter limit and a completion marker after every page is persisted.
- Persistent downloads run sequential jobs with bounded transfers and cancellation. Source HTTP manifests have a bounded TTL cache. Search reports independent sources progressively and rejects stale search generations.
- Local video responses preserve streaming backpressure rather than buffering an entire file in the main server. Torrents use a separate process, bounded peers/cache/rates/storage and temporary-file cleanup.
- Text pagination slices only the requested 5,000-character segment. It does not allocate every text page on each turn. PDF work runs in its worker; user annotations and reading history have explicit bounds.

Codecs, keyframe spacing, OS decoders, storage quota and external source latency constrain results. No finite benchmark proves the absence of all possible bottlenecks. The measurements and bounded workloads are the evidence for this release.
