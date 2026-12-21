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

- [ ] PDF: offscreen page pre-render cache, deferred text extraction, fit modes,
  continuous scroll, text layer/search.
- [ ] EPUB: live CSS variable theme/font updates, idle next-chapter prep,
  optional paginated columns mode, in-book search/footnote popovers.
- [ ] Local CBZ uses the virtualized manga engine with lazy object-URL eviction.
- [ ] Permanent performance/soak release gates and updated benchmarks.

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
