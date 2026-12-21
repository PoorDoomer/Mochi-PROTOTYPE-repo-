# Reader SOTA Build Journal

Tracking execution of the 7-phase plan to make Mochi's reader engine the reference open-source reader.

## Phase 0 — Core architecture, zero-CLS paged stage, O(log N) virtual timeline

- Added framework-free `src/reader-core/` (`HeightIndex`, `ReaderSession`, `planSpreads`, DocumentSource contracts, navigation helpers) with Node tests.
- Replaced the inline spread planner and paged navigation helpers in `MangaReader` with core engine helpers.
- Eliminated paged layout shift: fixed contained stage geometry; benchmark `clsAfterTurns` went from **0.35 → 0.0000** (p50) on both cold and warm runs.
- Replaced O(N) `.manga-spacer` DOM, scrolling `IntersectionObserver` teardown and `elementFromPoint` with a Fenwick-tree height index, one passive rAF scroll listener, and a bounded recycled window (`spacers: 0`, `readerObservers: 0`).
- Updated ghost-benchmark jump navigation to use the bounded virtual reader and tightened the paged CLS gate to `≤ 0.02`.
- Fixed stale view-test expectations after web-video format hiding landed in `03ac415` (`format-rail` 3 web formats, 6 non-video shelf cards).

Verification:
- `npm run typecheck` ✅
- `npm test` ✅ 186 passed / 7 skipped (including 4 new reader-core tests)
- `npm run build` ✅
- Targeted Playwright desktop+mobile (manga offline/recovery + product immersive/manhwa) ✅ 6 passed
- Realistic 240-page browser benchmark (2 samples) ✅ gate PASS, `clsAfterTurns = 0`
- `npm run gate:reader` ✅ PASS

## Phase 1 — Worker decode pool, GPU tone/sharpen shader and high-DPI zoom overlay

- Added `src/workers/decode.worker.ts` + `src/core/reader/decode-pool.ts`: off-main-thread fetch/createImageBitmap, zero-copy `ImageBitmap` transfer, request dedupe/waiter cancellation, bounded 12-entry / 96 MB LRU with explicit `bitmap.close()` eviction.
- Added `src/core/reader/shader-pipeline.ts`: WebGL2 shader with warm/gray/contrast/content-aware smart-invert tone modes and line-art unsharp pass, plus 2D canvas fallback for software/headless GPUs.
- Added `src/core/reader/tiled-canvas.ts` (pixel/dimension budget fitting + tile grid/visible tile helpers).
- Added `DecodedPageOverlay` in paged spread zoom: zooming >105% upgrades the page to worker-decoded bitmap composited by the shader pipeline; zoom-out restores the standard image path.
- Fixed `ZoomSurface` pointer capture stealing clicks from zoom controls when already zoomed (multi-step zoom + reset now work reliably).
- Added unit tests for decode-pool dedupe/cancel/LRU/tiling GPU uniforms and desktop+mobile Playwright GPU overlay test.

Verification:
- `npm run typecheck` ✅
- `npm test` ✅ 189 passed / 7 skipped
- `npm run build` ✅ (decode worker emitted as hashed asset)
- Playwright `reader-gpu.spec.ts` desktop+mobile ✅ 2 passed; manga/zoom regression desktop+mobile ✅ 4 passed
- Realistic benchmark spot-check with samples=1 ✅ gate PASS (paged turn p95 167 ms cold, 14 requests)

## Phase 2 — Spring-physics swipe, panel/auto-crop analysis, OCR protocol and edge continuation

- Added `src/reader-core/gesture-physics.ts`: stable spring stepper, rubber-band dragging, velocity-aware swipe release; integrated 1:1 live horizontal page drag + spring settle into paged manga/webtoon reader.
- Added `src/core/reader/panel-detection.ts`: model-free gutter/panel bounding-box detector with RTL/LTR ordering and uniform white/black border auto-crop, executed inside the decode worker on a 72px luminance thumbnail; exposed via `DecodePool.analysisFor(url)`.
- Added `src/core/reader/overlay-protocol.ts`: Mokuro-compatible normalized OCR text-block parser/hit-testing protocol (validation, bounds, vertical text, multi-line blocks) for language-learning overlays.
- Added scrollbar/assistive-scroll next-chapter edge continuation in vertical/webtoon mode (alongside existing wheel/touch continuation and next-chapter prefetch).
- Added unit tests for panels/crop, Mokuro overlays, spring/swipe physics and worker analysis plumbing.

Verification:
- `npm run typecheck` ✅
- `npm test` ✅ 193 passed / 7 skipped
- `npm run build` ✅
- Targeted desktop+mobile Playwright (GPU overlay, manga reader/offline, seamless manhwa, immersive, comic spreads, chapter/history stories) ✅ 18 passed across runs

## Phase 3 — Streaming ZIP/CBZ engine and OPFS deduplicating offline tier

- Added `src/core/reader/streaming-zip.ts`: EOCD + central-directory parser, random-access Blob slicing, native `DecompressionStream("deflate-raw")` single-entry inflation, path-traversal and 64 MB/entry + 2 GB expanded safety limits. Opening/reading never requests the whole archive buffer.
- Local CBZ now opens via streaming archive in `Reader.tsx`; `ComicReader` accepts lazy `load()` assets, materializes object URLs only for the bounded window, and revokes them on eviction/unmount.
- Added `src/core/reader/opfs-store.ts`: OPFS primary offline blob store keyed by SHA-256 content digest, JSON index with serialized read-modify-write queue to prevent concurrent download clobbering, zero-copy File slices on read, prefix removal, clear and dedup stats. IndexedDB remains transparent fallback when OPFS is unavailable.
- Wired `storage.ts` save/read/remove/keys through OPFS first, then legacy IndexedDB/vault; identical imports now share one physical blob.

Verification:
- `npm run typecheck` ✅
- `npm test` ✅ 196 passed / 7 skipped (streaming ZIP on-demand, traversal/corrupt/64 MB limits, Node OPFS fallback)
- `npm run build` ✅
- Targeted Playwright desktop+mobile (offline downloads, local text offline, EPUB/CBZ import, comic reader, OPFS dedup test) ✅ 14 passed

## Phase 4 — EPUB reading-model upgrades and academic PDF portals

- EPUB: FXL (pre-paginated) detection from package/chapter viewport metadata with fixed canvas sizing + fit-scaling; vertical CJK (`writing-mode: vertical-rl`) detection for vertical/Japanese/Chinese/Korean content with ruby preservation; canonical EPUB CFI generation attached to durable anchors; read-aloud TTS with word-level highlight on `onboundary` and pause/resume/stop controls; selection word-lookup popover with copy/online dictionary actions.
- PDF: Sioyek-style citation/figure/table/equation reference extraction and live floating page-preview portal (no page jump); offscreen luma analysis + auto-margin crop toggle; figure-preserving smart-invert night mode using the WebGL shader pipeline; PDF outline TOC panel (`doc.getOutline()` + destination resolution); clickable internal/external link annotation overlay.
- Added `epub-cfi.ts`, `pdf-references.ts`, unit tests and E2E coverage for FXL/vertical EPUB and PDF citation portals + crop/night toggles.

Verification:
- `npm run typecheck` ✅
- `npm test` ✅ 198 passed / 7 skipped
- `npm run build` ✅
- Targeted desktop+mobile Playwright (EPUB FXL/vertical, PDF portals/crop/night, EPUB/PDF regressions, security/immersive) ✅ 18 passed

## Phase 5 — Predictive prefetch brain, inline preview tokens and pooled upstream transport

- Added `PrefetchBrain` (`src/core/reader/prefetch-brain.ts`): EMA of page dwell + scroll velocity, flow/balanced/settled modes, bounded planned ahead/behind distances respecting Save-Data and constrained-network caps. Integrated into `MangaReader` prefetch (fast flippers widen look-ahead to 4 pages / next spreads; slow readers settle to tight budget; meta look-ahead bounded; scroll velocity sampled from rAF controller).
- Server inline preview token: transformed pages now carry a 28-byte base64url 7x8 grayscale preview token (`X-Mochi-Preview`), cached and returned with `/api/image-meta`; client decodes to a tiny data URL and paints a blurred `.page-preview` placeholder instead of an empty skeleton.
- Server upstream transport: Node/local `undici.Agent` pool with keep-alive + per-host connection reuse attached to image fetches; Worker/edge runtime keeps raw fetch fallback.
- Added `preview-token.ts` client decoder, unit tests for prefetch planner & token decoding, and server transform/meta preview assertions.

Verification:
- `npm run typecheck` ✅
- `npm test` ✅ 200 passed / 7 skipped
- `npm run build` ✅
- Targeted desktop+mobile Playwright (manga/offline, GPU zoom, streaming CBZ) ✅ 6 passed
- Realistic benchmark spot-check with samples=1 ✅ gate PASS (paged turn p95 202.6 ms, 17 requests)

## Phase 6 — Standalone @mochi/reader-core package, live demo, head-to-head benchmark and final release evidence

- Moved the framework-free engine implementation into `packages/reader-core/` as the publishable `@mochi/reader-core` package (`package.json` exports, README, 15-line embed example); `src/reader-core/index.ts` remains the app-facing re-export shim so Mochi bundles it unchanged.
- Added an interactive 25,000-page virtual-timeline playground (`packages/reader-core/demo`) using the real `HeightIndex`/spring helpers: constant ~5–9 DOM nodes, O(log N) lookup readout, analytical height-update scroll anchoring, runnable with `npm run reader:core:demo` (browser-smoke verified: jumped to page 12,501 with 9 DOM nodes).
- Added `scripts/benchmark-sota.mjs` head-to-head engine gate (`npm run benchmark:sota`), writing `docs/audits/sota-benchmark.{json,md}` and wired into `gate:reader`:
  - Fenwick height lookup: **83.1× faster** than O(N) linear offset scan on 25,000 pages / 4,000 probes.
  - Streaming ZIP open: **0.85 ms** vs **6.02 ms** full unpack on a 16.8 MB / 64-page CBZ, reading only **786 KB (4.7% of unpacked bytes)** for the first three pages.
  - PrefetchBrain: 100,000 planning iterations in **3.6 ms**.
- Refreshed final realistic 240-page browser benchmark (2 samples, gate PASS): paged cold first page p50 1,126.7 ms, paged cold turn p95 178.9 ms, paged `clsAfterTurns = 0`, vertical scroll 51 fps, mounted pages 5, paged cold image requests 17; vertical image bytes ~6.35 MB.
- Updated `docs/testing.md` with `benchmark:sota`, `reader:core:demo` and reader-core test commands; all seven phases P0–P6 complete.

Final verification:
- `npm run typecheck` ✅
- `npm test` ✅ 200 passed / 7 skipped
- `npm run build` ✅
- `npm run gate:reader` ✅ PASS (virtual soak + reading/playback soaks + SOTA benchmark + realistic browser benchmark gate)
- Full targeted reader/format/security/OFFLINE Playwright suite desktop + mobile ✅ 34 passed
