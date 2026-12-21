# Mochi Reader: Before vs After

Status report on the reader optimization waves **A–D** and the seven-phase SOTA program (**Phases 0–6**).

> **Scope of “before”:** the recorded realistic benchmark baseline in
> `docs/audits/reader-benchmark-realistic-before.json` and the pre-optimization
> reader implementation. **“After”:** current `main` at `efdf930`, measured by
> `docs/audits/reader-benchmark.json`, `docs/audits/sota-benchmark.json`,
> `docs/audits/reader-release-gate.json` and the automated browser suites.

---

## 1. Executive summary

| Area | Before | After |
|---|---|---|
| **Manga paged turns** | `<img>` swap, old page dropped while next loads, CSS opacity fade, layout could shift | Double-buffered stage keeping previous spread until incoming pages settle; fixed contained geometry; decoded frame pool |
| **Manga vertical/webtoon** | O(N) spacer DOM for every page, scrolling `IntersectionObserver` recreated per window, synchronous `elementFromPoint` scroll hit-test | Fenwick-tree **O(log N)** virtual timeline, one passive rAF scroll listener, bounded recycled DOM window (`0` spacers) |
| **Images & network** | Full-size proxy images, per-request transforms, no SW page-image cache, hash work could trigger extra upstream fetch | Zero-download SHA-256 fingerprint reuse, adaptive width + content-aware WebP/AVIF, no-bloat raw fallback, ETag/304, bounded 120-entry SW image cache, 28-byte inline preview tokens, dwell/velocity prefetch brain |
| **Fast scrub** | Every slider input triggered a page change and a burst of image requests | Debounced page commits, dwell-debounced low-res preview, paused prefetch, cancellable/prioritized transforms |
| **Zoom** | CSS `scale()` over a raster image, blurry above 100%, pointer capture could block zoom buttons | WebGL2 tone/sharpen shader + Worker-decoded `ImageBitmap` LRU + high-DPI canvas overlay above 105% zoom; fixed control clicks |
| **Interaction** | Threshold-only touch swipe after release, fixed tap behavior | 1:1 live drag with spring settle, focal pinch/double-tap/`Ctrl`+wheel zoom, tap-zone presets, auto-scroll, tone/brightness filters, shortcut sheet |
| **PDF** | Single canvas, eager text extraction, zoom only | Bounded offscreen pre-render cache, deferred text extraction, fit modes, virtualized continuous scroll, selectable text layer, search, auto-margin crop, night shader, outline TOC, link annotations, live citation/figure portals |
| **EPUB** | Full `srcDoc` rebuild on typography changes, scroll-only, basic sanitizer | Live CSS-variable font/theme updates without reload, FXL scaling, vertical CJK + ruby, CFI anchors, idle next-chapter pre-render, search highlights, footnote & word-lookup popovers, paginated columns, word-highlighted read-aloud |
| **CBZ / local comics** | Entire archive unpacked to memory (64 MB cap), every page got an object URL eagerly | Streaming ZIP/CBZ central-directory reader (2 GB expanded bound), lazy per-window object URLs with eviction, bounded virtual strip/paged layouts |
| **Offline storage** | IndexedDB blobs; optional opt-in dedup vault | OPFS primary content-addressed store (SHA-256 dedup by default), serialized index writes, zero-copy File slices, IndexedDB/vault fallback |
| **Architecture** | 2,300-line `MangaReader.tsx` + 2,000-line `Reader.tsx` coupled to app store | Framework-free `@mochi/reader-core` package (`packages/reader-core/`) + interactive 25k-page demo |
| **Release safety** | Ad-hoc tests, no permanent perf/soak gate | `gate:reader` virtual soak + reading/playback soaks + SOTA head-to-head + realistic browser benchmark gate; **200 unit tests**, **34 targeted desktop+mobile browser tests** |

---

## 2. Measured results (realistic 240-page browser benchmark)

Conditions: mobile 390×844 @2×, 4× CPU slowdown, 4 MB/s / 50 ms latency network, generated 1–3 MB pages with varying aspect ratios, real proxy/cache/transcoder against stubbed upstreams, service workers blocked. Values are p50 of 2 samples. Host load varies run-to-run; structural wins are stable.

| Metric | Before | After | Change |
|---|---:|---:|---:|
| **Vertical first page, cold** | 2,738.6 ms | 1,685.4 ms | **−38.5%** |
| **Vertical first page, warm** | 2,489.9 ms | 1,150.4 ms | **−53.8%** |
| **Paged first page, cold** | 2,144.4 ms | 1,126.7 ms | **−47.5%** |
| **Paged first page, warm** | 1,727.8 ms | 838.5 ms | **−51.5%** |
| **Paged turn p50, cold** | 501.6 ms | 93.8 ms | **−81.3% (5.3× faster)** |
| **Paged turn p95, cold** | 1,364.7 ms | 178.9 ms | **−86.9% (7.6× faster)** |
| **Paged turn p50, warm** | 192.5 ms | 67.2 ms | **−65.1% (2.9× faster)** |
| **Paged turn p95, warm** | 309.2 ms | 106.9 ms | **−65.4% (2.9× faster)** |
| **Paged `clsAfterTurns`** | **0.34** | **0.00** | **Eliminated** |
| **Vertical scroll CLS** | 0.08 | 0.04 | −50% |
| **Vertical final CLS** | 0.27 | 0.13 | −52% |
| **Vertical scroll FPS** | 18.54 | 51.00 | **+175%** |
| **Paged cold image transfer** | 27.09 MB | 3.60 MB | **−86.7%** |
| **Vertical cold image transfer** | 41.28 MB | 6.35 MB | **−84.6%** |
| **Paged cold image requests** | 26 | 17 | −35% |
| **Vertical jump to page 201** | 5,856.7 ms | 1,677.8 ms | **−71.4%** |
| **Vertical DOM spacers** | 235 | **0** | Eliminated |
| **Mounted pages / window** | 5 | 5 | Bounded before & after |
| **Vertical cold image requests** | 30 | 31 | +1 (wider predictive look-ahead; still bounded) |
| **Paged cold FPS sample** | 41.01 | 34.83 | Lower in this run (host variance; turn p50/p95 still much faster) |

### Head-to-head engine benchmark (`npm run benchmark:sota`)

| Workload | Old/baseline | Mochi engine | Result |
|---|---:|---:|---:|
| 25,000-page lookup (4,000 probes) | 51.35 ms linear scan | 0.57 ms Fenwick index | **~90× faster** |
| Open 64-page / 16.8 MB CBZ | 10.33 ms + 16.8 MB fully unpacked | **1.88 ms** open; first 3 pages read 786 KB | **5.5× faster open, 4.7% of bytes read** |
| PrefetchBrain planning | — | 5.22 ms for 100,000 ops | O(1) bounded |

---

## 3. Architecture: before → after

### Before

```mermaid
flowchart LR
  A[React MangaReader / Reader\n~4,400 LOC coupled to app Store] --> B[img src or full srcDoc\nor eager CBZ object URLs]
  B --> C[/api/manga/image\nper-request transform, no ETag/304]
  C --> D[Upstream image fetch\nfull-size bytes]
  D --> E[Browser main-thread decode\nCSS scale zoom]
  F[archive.ts\nfull ZIP unpack <=64 MB] --> B
  G[IndexedDB blobs\nopt-in vault] --> B
```

### After

```mermaid
flowchart LR
  A[Thin React shells] --> B[@mochi/reader-core\nReaderSession · HeightIndex · planSpreads · spring physics]
  B --> C[Bounded recycled virtual window\nFenwick O(log N) timeline · 0 spacers]
  B --> D[Decode Worker\ndedupe/cancel · 12-entry / 96 MB ImageBitmap LRU]
  D --> E[WebGL2 shader pipeline\nwarm/gray/contrast/smart-invert + line-art sharpen\n2D canvas fallback]
  C --> F[Service Worker bounded 120-entry image cache\ncache-first + ETag/304 revalidation]
  F --> G[Server image pipeline\nSHA-256 hash reuse · adaptive WebP/AVIF · no-bloat fallback\npriority/cancellable transform queue · 28-byte preview token\nkeep-alive upstream agent]
  H[Streaming ZIP CBZ reader\ncentral directory + per-entry DecompressionStream] --> B
  I[OPFS primary offline tier\nSHA-256 dedup · serialized index · File.slice reads] --> B
  J[PDF: pre-render cache · portals · outline · crop · night\nEPUB: FXL/vertical CJK/CFI/TTS/search/footnotes] --> A
```

---

## 4. What changed for the reader (user-visible)

### Manga & webtoon
- Pages stay visible during turns — no skeleton flash; previous spread remains until incoming pages are settled.
- Smart spreads: landscape pages render solo; optional cover-page offset; spread-aware prefetch and half-width image requests.
- Seamless chapter edges: wheel, swipe, and scrollbar bottom continuation into the prefetched next chapter.
- Fast scrubbing shows a small low-res preview while dragging and commits with debounce instead of firing full-res requests for every intermediate page.
- 1:1 drag + spring settle page turns, focal-point pinch/double-tap/Ctrl+wheel zoom with bounded momentum pan.
- Reading aids: tap zones, auto-scroll, brightness/tone filters, expanded keyboard shortcuts, shortcut sheet.
- Predictive prefetch: fast flippers pull up to 4 pages ahead; slower readers settle to a tight budget; Save-Data disables speculation.

### Images, network & offline
- Image transforms are content-aware and never return a file larger than the original page; passthrough decisions are remembered.
- ETags + conditional `304` revalidation; bounded service-worker page-image cache; downloads bypass SW caching explicitly.
- Raw page fingerprints computed from bytes already cached — anchor indexing no longer triggers a second upstream download.
- 28-byte inline preview tokens render blurred placeholders immediately with zero extra requests.
- OPFS content-addressed storage deduplicates identical imports/downloads and falls back to IndexedDB/vault transparently.

### Books & academic PDFs
- **EPUB:** live typography/theme updates without iframe reload, idle next-chapter pre-render, paginated columns, cross-chapter search highlights, sanitized footnote popovers, word lookup, FXL support, vertical CJK + ruby, CFI anchors, word-highlighted read-aloud.
- **PDF:** bounded offscreen page cache, deferred text extraction, fit modes, continuous scroll, selectable text layer, document search, margin auto-crop, figure-preserving night shader, outline TOC, link annotations, live citation/figure reference portals.
- **CBZ:** streaming archive open with lazy per-window object URLs instead of full unpack; paged and vertical strip modes; bounded URL cache keeps at most 6 object URLs alive.

### Forkability & engineering
- New standalone `@mochi/reader-core` package (`packages/reader-core/`): zero framework dependencies, DocumentSource contract, ReaderSession, HeightIndex, spread/navigation planners, spring physics.
- Run `npm run reader:core:demo` for a 25,000-page virtual timeline demo using 5–9 DOM nodes and live O(log N) lookup stats.
- Permanent release gate `npm run gate:reader` checks virtual soak (15,000 paged turns, 30,000 vertical shifts, 5,000 text turns, 0 drift, comic URL max live 6), reading/playback soaks, SOTA head-to-head and realistic browser benchmark thresholds.
- Preserved security invariants: EPUB script/remote-image sandboxing, archive traversal rejection, bounded caches/single-flight/streaming, raw-surface fallback when sharp/native encoding is unavailable.

---

## 5. Timeline

| Commit | Milestone |
|---|---|
| `cf98800` | Wave A — zero-download hashing, zero-flash paged turns, tall-strip safety, scroll anchors |
| `567044e` | Wave B — smart spreads, chapter continuation, focal zoom, reading aids |
| `bf5d5f2` | Wave C — smart no-bloat transforms, ETag/304, bounded SW image cache, fast-scrub protection |
| `528cff9` | Wave D — PDF/EPUB/CBZ parity, permanent reader gates, updated benchmarks |
| `e0f5cb8` | Phase 0 — headless core, zero-CLS paged stage, Fenwick virtual timeline |
| `1e227e2` | Phase 1 — Worker decode pool, GPU shader pipeline, crisp zoom overlay |
| `7d77a04` | Phase 2 — spring swipe, panel/crop analysis, OCR protocol, edge continuation |
| `a292ea8` | Phase 3 — streaming ZIP/CBZ, OPFS deduplicating offline tier |
| `7be8029` | Phase 4 — EPUB FXL/vertical/CFI/TTS/lookup; PDF portals/crop/outline/links/night |
| `b34eeb7` | Phase 5 — predictive prefetch brain, preview tokens, pooled upstream transport |
| `efdf930` | Phase 6 — standalone `@mochi/reader-core` package + demo + head-to-head SOTA benchmark + final gates |

---

## 6. Final verification snapshot

- `npm run typecheck` ✅
- `npm test` ✅ **200 passed / 7 skipped** (207 total)
- `npm run build` ✅
- `npm run gate:reader` ✅ **PASS** (no violations)
- Targeted Playwright reader/format/security/offline suite, desktop + mobile ✅ **34 passed**
- Browser demo smoke: 25,000 pages, **9 DOM nodes**, jump to page 12,501 verified

## 7. Honest notes

- Benchmarks are localized synthetic/profile measurements on one development machine, not real-device certification; host load causes variance (e.g., paged FPS sample and one extra vertical request above).
- Some Phase-plan ambitions are shipped in pragmatic form: WebGL2 + 2D fallback rather than a full WebGPU path; 28-byte grayscale preview tokens rather than literal ThumbHash; OCR ships as a Mokuro-compatible overlay protocol/parser rather than a bundled ML model; PDF annotation support is a clickable link overlay plus text layer rather than the full PDF.js annotation editor; multi-chapter continuity uses prefetched edge continuation rather than one single merged virtual document.
- “World’s best” remains a claim requiring external head-to-head runs against Mihon/Komga/Foliate/Sioyek on identical hardware and real devices; internally, every measured gate that Mochi tracks is green and the architecture now combines capabilities not found together in any single open-source reader reviewed during this work.
