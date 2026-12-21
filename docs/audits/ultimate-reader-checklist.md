# Ultimate Reader Optimization Checklist

Status tracker for the A→D optimization waves. Each wave is verified with
typecheck, unit tests, production build, targeted Playwright reader checks and a
commit/push.

## Wave A — Pure speed, zero flash, huge-page safety

- [x] **Zero-download fingerprint hash**: `/api/image-hash` computes SHA-256 while
  raw page bytes are already in memory/cache; reader anchors use it without a
  second upstream download. (`server/manga.mjs`, `providers/manga.ts`)
- [x] **Zero-flash paged turns**: double-buffered `PagedSpread` keeps the
  previous spread visible until all incoming pages have settled; bounded decoded
  frame pool keeps 4 recent prefetched images alive.
- [x] **Ultra-tall webtoon safety**: persisted ratio validation accepts strips down
  to `0.01`; server skips AVIF above the 8192 px mobile GPU limit and encodes
  WebP instead, with `sharp` sequential read + pixel limit.
- [x] **Scroll anchor compensation**: vertical/webtoon layout changes capture the
  current page offset and restore it in `useLayoutEffect`/next frame; CSS enables
  native `overflow-anchor`.

## Wave B — Reading craft & layout intelligence

- [x] Smart spreads: landscape pages render solo; optional cover-page offset
  (`spreadOffset`); spread-aware prefetch and half-width requests.
- [x] Seamless chapter transitions: paged next-at-end auto-advance and
  vertical/webtoon edge wheel/swipe continuation with prefetched manifests.
- [x] Focal-point pinch/double-tap zoom, bounded momentum pan, Ctrl+wheel zoom,
  touch double-tap zoom.
- [x] Tap-zone presets (standard/swapped/off), scrubbable page bar with preview
  pill, auto-scroll speed control, brightness + warm/gray/contrast/invert filters,
  expanded keyboard map (`F/S/M/N/P/B/?`) with shortcut sheet.

## Wave C — Network, image pipeline & offline mastery

- [x] Smart sharp output: content-aware grayscale/line-art quality policy; a
  transcode is never returned when it would be larger than the raw page, and
  passthrough decisions are remembered per variant instead of re-encoding.
- [x] ETag/304 conditional image cache (raw and transformed variants share SHA-256
  validators) + bounded 120-entry LRU service-worker page image cache with
  stale-while-revalidate conditional checks; downloads bypass it explicitly.
- [x] Fast-scrub request protection (debounced page commits, dwell-debounced
  low-res preview, prefetch paused while scrubbing) and transform cancellation /
  deprioritization (low-priority preview jobs, abortable shared transforms,
  queue cancellation + priority eviction, server 499 on aborted requests).

## Wave D — PDF, EPUB, CBZ parity & permanent gates

- [x] PDF: bounded offscreen pre-render cache (8 pages) with next-page idle
  warmup, deferred idle text extraction/anchors, fit modes (page/width/actual/
  custom zoom), virtualized continuous scroll, selectable text layer and
  in-document search with match navigation/highlighting. (`PdfBook.tsx`,
  `reader-formats.ts`)
- [x] EPUB: live CSS-variable font/spacing/theme updates without iframe reload,
  idle hidden next-chapter pre-render, optional paginated columns mode with
  page bar/wheel/keyboard chapter handoff, in-book search with cross-chapter
  highlights, and sanitized footnote popovers. (`EpubBook.tsx`)
- [x] Local CBZ uses the virtualized bounded manga strip/window engine
  (`ComicReader.tsx`) with lazy object-URL materialization/revocation, paged and
  vertical-strip layouts while retaining spreads/zoom.
- [x] Permanent performance/soak release gates: `gate:reader` runs a
  deterministic virtual reader/comic/text soak, refreshes and verifies
  reading/playback soaks and validates benchmark evidence; `gate:reader:full`
  re-runs the realistic 240-page browser benchmark with latency/window/CLS/request
  thresholds; `gate:release` chains typecheck + tests + build + gate. Updated
  browser/soak evidence committed under `docs/audits` and `docs/benchmarks`.

## Verification log

- Wave A: `npm run typecheck`, `npm test`, `npm run build`; targeted Playwright
  reader suites (6 passed, desktop).
- Wave B: `npm run typecheck`, `npm test`, `npm run build`; targeted Playwright
  reader suite across desktop + mobile (18 passed); live smoke confirmed smart
  spread grouping, Ctrl+wheel focal zoom, shortcut sheet, and auto-scroll.
- Wave C: `npm run typecheck`, `npm test` (178 passed, 7 skipped), `npm run
  build`; targeted Playwright reader/download suites across desktop + mobile (24
  passed); browser smoke confirmed the bounded SW image cache, ETag 304
  revalidation, and throttled fast-scrub preview/commit requests.
- Wave D: `npm run typecheck`, `npm test` (183 passed, 7 skipped), `npm run
  build`, `npm run gate:reader` (PASS: 15,000 paged turns, 30,000 vertical
  shifts, 5,000 text turns with 0 drift, comic URL max live 6, reading/playback
  soaks OK); realistic 240-page browser benchmark gate PASS
  (`docs/audits/reader-benchmark.json`: first-page p50 1,221.6 ms vertical /
  990.9 ms paged, paged turn p95 180 ms cold, mounted pages 5/1); targeted
  Playwright format/parity suites across desktop + mobile (20 passed): PDF,
  EPUB, CBZ, security, immersive and new parity stories
  (`tests/e2e/reader-parity.spec.ts`).

## SOTA reader program (Phases 0–6)

- [x] Phase 0: headless `@mochi/reader-core`, O(log N) Fenwick virtual timeline, zero-CLS paged stage.
- [x] Phase 1: Worker decode pool + bounded ImageBitmap LRU, WebGL2 tone/sharpen pipeline, crisp zoom overlay.
- [x] Phase 2: spring-physics swipe, panel/auto-crop analysis, Mokuro overlay protocol, edge continuation.
- [x] Phase 3: streaming ZIP/CBZ engine and OPFS content-addressed offline tier.
- [x] Phase 4: EPUB FXL/vertical-CJK/CFI/TTS/lookup and PDF citation portals/outline/crop/night/links.
- [x] Phase 5: predictive prefetch brain, inline preview tokens, pooled upstream transport.
- [x] Phase 6: standalone `packages/reader-core` package + demo, head-to-head SOTA benchmark, final gates.

Detailed phase log, measured outcomes and verification: [reader-sota-journal.md](reader-sota-journal.md), [sota-benchmark.md](sota-benchmark.md), [reader-release-gate.md](reader-release-gate.md), [reader-benchmark.json](reader-benchmark.json).
