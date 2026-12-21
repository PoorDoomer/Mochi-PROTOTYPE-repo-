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
