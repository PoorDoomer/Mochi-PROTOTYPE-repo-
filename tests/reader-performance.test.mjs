import { test } from "node:test";
import assert from "node:assert/strict";
import {
  detectReaderSignals,
  pagedPrefetchTargets,
  readerAdaptiveProfile,
  snapReaderWidth,
  spreadAwareImageWidth,
  stripWindow,
  verticalPrefetchTargets,
} from "../src/core/reader-performance.ts";
import { createBoundedCache, abortError } from "../src/core/cache.ts";
import {
  cachedImageRatio,
  flushImageRatios,
  rememberImageDimensions,
  rememberImageRatio,
  resetImageRatioCacheForTests,
} from "../src/core/image-ratios.ts";

const signals = (patch = {}) => ({
  saveData: false,
  effectiveType: "4g",
  deviceMemory: 8,
  reducedData: false,
  viewportWidth: 1280,
  devicePixelRatio: 1,
  ...patch,
});

test("virtual strip bounds stay clamped and the adaptive window shrinks on constrained links", () => {
  assert.deepEqual(stripWindow(0, 240, 4), { start: 0, end: 4 });
  assert.deepEqual(stripWindow(120, 240, 4), { start: 116, end: 124 });
  assert.deepEqual(stripWindow(239, 240, 4), { start: 235, end: 239 });
  assert.deepEqual(stripWindow(5, 0, 4), { start: 0, end: -1 });
  assert.deepEqual(stripWindow(5, 10, 0), { start: 5, end: 5 });

  const normal = readerAdaptiveProfile(signals(), {
    mode: "vertical",
    width: 900,
    quality: "saver",
  });
  const constrained = readerAdaptiveProfile(
    signals({ effectiveType: "3g" }),
    { mode: "vertical", width: 900, quality: "saver" },
  );
  const saver = readerAdaptiveProfile(
    signals({ saveData: true, viewportWidth: 390, devicePixelRatio: 3 }),
    { mode: "vertical", width: 900, quality: "saver" },
  );
  const original = readerAdaptiveProfile(signals(), {
    mode: "paged",
    width: 900,
    quality: "original",
  });
  assert.equal(normal.windowRadius, 4);
  assert.equal(constrained.windowRadius, 3);
  assert.equal(saver.windowRadius, 2);
  assert.equal(normal.activeRadius, 3);
  assert.equal(constrained.activeRadius, 1);
  assert.equal(saver.activeRadius, 1);
  assert.equal(normal.prefetchDistance, 2);
  assert.equal(constrained.prefetchDistance, 1);
  assert.equal(saver.prefetchDistance, 0);
  assert.equal(original.imageWidth, 0);
  assert.ok(saver.imageWidth > 0 && saver.imageWidth <= 560);
  assert.ok(constrained.imageWidth <= 800);
  assert.ok(normal.imageWidth >= saver.imageWidth);
  assert.equal(snapReaderWidth(20), 160);
  assert.equal(snapReaderWidth(4000), 1600);
  assert.equal(snapReaderWidth(0), 0);
  assert.equal(spreadAwareImageWidth(880, false), 880);
  assert.equal(spreadAwareImageWidth(880, true), 480);
  assert.equal(spreadAwareImageWidth(240, true), 160);
  assert.equal(spreadAwareImageWidth(0, true), 0);
});

test("paged/spread prefetch dedupes active pages and fetches next before previous", () => {
  assert.deepEqual(pagedPrefetchTargets(0, 1, 10, 2), [1]);
  assert.deepEqual(pagedPrefetchTargets(3, 1, 10, 2), [4, 2]);
  assert.deepEqual(pagedPrefetchTargets(3, 1, 10, 1), [4]);
  assert.deepEqual(pagedPrefetchTargets(3, 1, 10, 0), []);
  assert.deepEqual(pagedPrefetchTargets(4, 2, 12, 2), [6, 7, 2, 3]);
  assert.deepEqual(pagedPrefetchTargets(10, 2, 12, 2), [8, 9]);
  assert.deepEqual(pagedPrefetchTargets(0, 2, 12, 2), [2, 3]);
  assert.deepEqual(pagedPrefetchTargets(10, 2, 12, 1), []);
});

test("vertical/webtoon prefetch follows scroll direction and chapter bounds", () => {
  assert.deepEqual(verticalPrefetchTargets(2, 6, 10, 1, 2), [7, 8]);
  assert.deepEqual(verticalPrefetchTargets(2, 6, 10, -1, 2), [1, 0]);
  assert.deepEqual(verticalPrefetchTargets(0, 2, 4, 1, 2), [3]);
  assert.deepEqual(verticalPrefetchTargets(0, 2, 4, -1, 2), []);
  assert.deepEqual(verticalPrefetchTargets(8, 9, 10, 1, 2), []);
  assert.deepEqual(verticalPrefetchTargets(2, 6, 10, 1, 0), []);
  assert.equal(signals().saveData, false);
  assert.equal(typeof detectReaderSignals, "function");
});

test("bounded client cache dedupes, aborts only when every waiter leaves, and skips failures", async () => {
  let calls = 0;
  let aborted = false;
  let release;
  const gate = new Promise((resolve) => (release = resolve));
  const cache = createBoundedCache({ ttlMs: 60000, limit: 2 });
  const loader = (signal) => {
    calls++;
    signal.addEventListener("abort", () => (aborted = true));
    return gate.then(() => "shared");
  };
  const first = new AbortController();
  const p1 = cache.load("same", loader, first.signal);
  const p2 = cache.load("same", loader);
  assert.equal(calls, 1);
  first.abort();
  await assert.rejects(p1, (error) => error === abortError(first.signal) || error.name === "AbortError");
  release();
  assert.equal(await p2, "shared");
  assert.equal(aborted, false);
  assert.equal(calls, 1);
  assert.equal(await cache.load("same", loader), "shared");
  assert.equal(calls, 1);

  let lastSignal;
  const second = new AbortController();
  const pending = cache.load(
    "abort-last",
    (signal) => {
      lastSignal = signal;
      return new Promise((_, reject) =>
        signal.addEventListener("abort", () => reject(abortError(signal))),
      );
    },
    second.signal,
  );
  second.abort();
  await assert.rejects(pending);
  assert.equal(lastSignal.aborted, true);

  let failures = 0;
  await assert.rejects(
    cache.load("failure", async () => {
      failures++;
      throw new Error("nope");
    }),
    /nope/,
  );
  assert.equal(
    await cache.load("failure", async () => {
      failures++;
      return "recovered";
    }),
    "recovered",
  );
  assert.equal(failures, 2);
  await cache.load("a", async () => "a");
  await cache.load("b", async () => "b");
  await cache.load("c", async () => "c");
  assert.equal(cache.size(), 2);
  assert.equal(cache.get("a"), undefined);
});

test("image ratio persistence strips invalid entries and bounds storage", () => {
  resetImageRatioCacheForTests();
  const values = new Map();
  globalThis.localStorage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
  };
  try {
    values.set(
      "mochi.image-ratios.v1",
      JSON.stringify({
        bad: { ratio: 0, at: 1 },
        good: { ratio: 1.5, width: 300, height: 200, at: 2 },
      }),
    );
    resetImageRatioCacheForTests();
    assert.equal(cachedImageRatio("bad"), undefined);
    assert.deepEqual(cachedImageRatio("good"), {
      ratio: 1.5,
      width: 300,
      height: 200,
      at: 2,
    });
    rememberImageDimensions("cached-page", 800, 1200);
    assert.equal(cachedImageRatio("cached-page").ratio.toFixed(3), "0.667");
    rememberImageDimensions("tall-strip", 900, 16000);
    assert.equal(cachedImageRatio("tall-strip").ratio, 0.05625);
    rememberImageDimensions("ultra-tall-strip", 720, 32000);
    assert.equal(cachedImageRatio("ultra-tall-strip").ratio, 0.0225);
    rememberImageRatio("broken", Number.NaN);
    assert.equal(cachedImageRatio("broken"), undefined);
    flushImageRatios();
    assert.match(values.get("mochi.image-ratios.v1"), /cached-page/);
    rememberImageRatio("cached-page", 0.5);
    assert.deepEqual(cachedImageRatio("cached-page"), {
      ratio: 0.5,
      width: 800,
      height: 1200,
      at: cachedImageRatio("cached-page").at,
    });
    flushImageRatios();
    for (let i = 0; i < 1205; i++) rememberImageRatio("page-" + i, 1.25);
    flushImageRatios();
    const stored = JSON.parse(values.get("mochi.image-ratios.v1"));
    assert.equal(Object.keys(stored).length, 1200);
    assert.equal(stored["page-0"], undefined);
    assert.equal(stored["cached-page"], undefined);
    assert.ok(stored["page-1204"]);
  } finally {
    resetImageRatioCacheForTests();
    delete globalThis.localStorage;
  }
});
