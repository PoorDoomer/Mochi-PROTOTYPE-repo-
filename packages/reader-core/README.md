# @mochi/reader-core

Framework-free headless reading engine extracted from [Mochi](../../README.md). It powers Mochi's manga/webtoon, EPUB, PDF and local CBZ readers without importing React, the Mochi app store or any backend client.

## Why fork this?

- **O(log N) virtual timeline** (`HeightIndex`, Fenwick tree): page offsets, page-at-scroll lookup and exact height updates work for 100,000-page strips without O(N) DOM spacers or synchronous hit tests.
- **Smart spreads** (`planSpreads`): portrait two-up pairing, landscape solo pages and optional cover-page offset.
- **Deterministic reading session** (`ReaderSession`, `nextPagedStep`, `previousPagedStep`): edge-aware paged/webtoon navigation with an event-sourced snapshot.
- **Spring-physics gestures** (`stepSpring`, `rubberBand`, `swipeRelease`): critically-dampable spring stepper, rubber-band drag and velocity-aware page release.
- **DocumentSource contract** (`types.ts`): implement your own remote/local transport and reuse the same planning/measurement primitives.
- **Zero dependencies** and native TypeScript/ESM.

## Embed in 15 lines

```ts
import {
  HeightIndex,
  ReaderSession,
  estimatedPageSlotHeight,
  nextPagedStep,
} from "@mochi/reader-core";

const index = new HeightIndex(
  pages.map((page) => estimatedPageSlotHeight(900, page.width / page.height, 10)),
);
const session = new ReaderSession({
  pageCount: pages.length,
  mode: "paged",
  spread: true,
  direction: "rtl",
});
session.move(1, (i) => pages[i]?.width / pages[i]?.height);
const top = index.offsetOf(session.page); // virtual scroll coordinate
const visible = index.indexAt(window.scrollY); // O(log N) page lookup
```

You can also consume the standalone modules via `@mochi/reader-core/height-index`, `/session`, `/gesture-physics` and `/types`.

## Interactive demo

```sh
npm run reader:core:demo
# opens /packages/reader-core/demo/index.html through Vite
```

The demo simulates a 25,000-page webtoon using only a tiny recycled DOM window, displays live page lookup latency, validates height-update anchoring and lets you jump across the timeline.

## Verification

```sh
node --test tests/reader-core.test.mjs tests/reader-panels.test.mjs tests/reader-gate.test.mjs
npm run benchmark:sota
```

Part of the Mochi repository (MIT). See `docs/audits/reader-sota-journal.md` for the architecture decisions and measured results.
