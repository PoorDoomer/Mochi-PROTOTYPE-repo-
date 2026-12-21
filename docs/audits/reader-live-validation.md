# Reader live validation (2026-12-21)

Artifacts:

- `scripts/probe-reader-live.mjs` (`npm run probe:reader:live`)
- `docs/audits/reader-live-validation.json`

The probe searches each installed manga source with query `one`, resolves a
readable title/chapter, reads its page manifest, and then validates the first
page through `/api/manga/image-meta`, the raw proxy and the WebP/AVIF transform
path with Node v26.12.1 on Windows. No URLs with tokens are stored in the JSON
artifact.

## Source results

| Source | Search | Chapters | Pages (with dimensions) | Meta dimensions / type | Raw bytes | WebP bytes | AVIF bytes |
| --- | ---: | ---: | ---: | --- | ---: | ---: | ---: |
| MangaKatana | 20 | 14 | 40 (0) | 1100×1567 JPEG | 187,554 | 86,006 | 56,711 |
| MangaK | 24 | 27 | 9 (9) | 1200×929 WebP | 300,144 | 104,642 | 48,370 |
| Asura | 20 | 202 | 26 (26) | 1532×1024 WebP | 247,088 | 74,402 | 41,049 |
| MangaFreak | 79 | 2 | 36 (0) | 800×500 JPEG | 68,107 | 59,988 | 36,481 |
| MangaDex | 24 | 1 | 16 (0) | 1000×1389 JPEG | 81,674 | 54,808 | 36,725 |
| MangaPill | 50 | 1218 | 20 (0) | 784×1145 JPEG | 256,058 | 232,214 | 125,081 |
| Weeb Central | 32 | 1202 | 20 (0) | 784×1145 JPEG | 256,058 | 232,214 | 125,081 |

Every source returned valid WebP (`RIFF/WEBP`) and AVIF (`ftypavif`) magic
headers at an 800 px target width. Weeb Central's first page is served as JPEG
bytes despite a `.png` path; the signature check normalized it to `image/jpeg`.

## Real-source fixes found by the probe

- **Weeb Central image hosts**: added `scans-hot.planeptune.us` and
  `scans.planeptune.us` to the source image host allowlist.
- **MangaK canonical routing and pages**: search results now use canonical
  `titles/...` IDs; the adapter follows same-origin HTTPS redirects up to 3 hops
  for legacy `/slug` links, accepts uppercase canonical IDs, reads the new
  `initialChapter.pages` array with `width`/`height`, and allows the companion
  `tx.tvzk*.org` image hosts with the MangaK referrer.
- **MangaDex user agent**: `remote()` supports per-call user-agent overrides and
  MangaDex uses `Mochi/2.0`, avoiding its bot challenge for the browser-like
  compatibility string.
- **Cover dimensions**: Kitsu `posterImage.meta.dimensions` (19/20 live results
  in the probe, 550×780 sample) and Standard Ebooks `<img width height>`
  (12/12, 224×335 sample) now populate `coverWidth`/`coverHeight`.

## Step 2 verification notes

- **Batched dimension metadata**: `/api/image-meta` accepts repeated `url`
  parameters (maximum 16) and returns ordered `{ items }`; the reader batches
  nearby unknown pages in groups of 2–4, and cached dimensions are embedded
  into `pages` responses when known. Covered by unit tests plus the local
  route test.
- **Transform concurrency limiter**: `createConcurrencyLimiter` bounds active
  transforms (default 2, up to 8 by env) and queues at most 8; overflow and
  encoder errors return raw bytes. Covered by unit tests.
- **Paged CLS / trusted input**: a desktop 1280×900 probe with alternating page
  aspect ratios showed the programmatic synthetic turn added 0.01368 CLS
  (`hadRecentInput: false`), while a real `page.keyboard.press("ArrowLeft")`
  turn was recorded with `hadRecentInput: true` and added no CLS. The fit-height
  paged layout is intentionally kept; no fixed viewport box is needed because
  real keyboard/touch turns are excluded from CLS by the browser.
- **Disk cache**: live validation confirms the in-memory/browser cache path;
  no cross-restart hit evidence justifies a local disk cache. See
  `reader-cache-evaluation.md`.
- **Live browser reader**: against the rebuilt local app at
  `http://127.0.0.1:8788`, the real Asura chapter loaded in webtoon mode with
  source metadata ratio `1.49813 / 1` (1532×1024), 5 mounted pages and 21
  spacers, serving AVIF at `w=400` with no page errors. The real MangaK chapter
  (canonical `titles/...` ID) loaded through the new `initialChapter.pages`
  shape, serving AVIF at `w=400` with no page errors.
- **Batched metadata in browser**: with 30 mock pages and unknown ratios, the
  reader requested 11 nearby dimensions in 3 batched `/api/image-meta` calls
  (4 + 4 + 3 URLs), persisted all 11 ratios, and left unknown far-page spacers
  on the 0.7 fallback.
- **Playwright E2E**: deterministic suite run results are recorded below.

## Ultimate reader pass

- **Page manifest cache + adjacent chapter prefetch**: chapter-row hover/focus
  (80 ms intent debounce) warms the reader chunk and page manifest; opening that
  chapter reuses the cached manifest (live smoke: hover pages call 0 -> 1,
  opening kept it at 1). Nearing a chapter edge prefetches the adjacent
  chapter's manifest and first page at the active width (live smoke: chapter 2
  manifest + first image prefetched once).
- **Hot-path URL construction**: `pageProxy`/`mangaApi` cache the parsed manga
  addon endpoint keyed by the raw workspace snapshot instead of JSON-parsing
  localStorage once per page.
- **Spread-aware image width**: two-page spreads request half-width variants
  (live smoke: `w=880` single page -> `w=480` spread).
- **Responsive signals**: resize/orientation changes refresh adaptive viewport
  and DPR signals on the next animation frame.
- **Benchmark after this pass** (`docs/audits/reader-benchmark.json`): cold
  vertical first page 1594 ms, jump 1610 ms, 7.8 MB image bytes; cold paged turn
  P50 143 ms/P95 247 ms; warm paged turn P50 63 ms; warm cache bytes 0-1.2 MB.
  Host load causes timing variance; byte/DOM bounds stay stable.
- **Playwright E2E** after this pass: targeted regressions passed on both
  projects (chapter failure/obsolete-request recovery, metadata search retry,
  mobile HLS panel, Torrentio mobile). Full-suite reruns on this Windows host
  hit transient `workerd` connection resets / trace disk-space errors; every
  affected test passed when rerun directly.

## Playwright E2E

- Deterministic default suite after Step 1/2 fixes (before the ultimate-reader
  pass): **168 passed, 6 skipped, 0 failed** (desktop + mobile Chromium).
- Pinned Chromium revision 1248 installed for Playwright 1.64.0.
- Regression fixed: explicit Search submissions clear provider/manga search
  caches so a retry after a failed source actually hits the network.
- Mobile player fix found by the HLS media test: outside panel dismissal now
  listens on `click` instead of `pointerdown`, so closing the in-flow narrow
  viewport panel does not shift controls before the same tap completes.
- Production Worker build fix: the optional sharp loader no longer leaves a
  dynamic import specifier in the bundled Worker (Miniflare rejects dynamic
  module specifiers); local Node uses `process.getBuiltinModule` + `createRequire`
  and edge runtimes fall back to raw bytes.
