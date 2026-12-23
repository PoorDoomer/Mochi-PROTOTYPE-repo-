import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  readerAdaptiveProfile,
  snapReaderWidth,
  spreadAwareImageWidth,
} from "../src/core/reader-performance.ts";
import {
  cachedMangaImage,
  normalizeImageWidth,
  resetMangaCachesForTests,
  transformQualityForContent,
} from "../server/manga.mjs";

const signals = (patch = {}) => ({
  saveData: false,
  effectiveType: "4g",
  deviceMemory: 8,
  reducedData: false,
  viewportWidth: 1280,
  devicePixelRatio: 1,
  ...patch,
});

test("reader width snapping uses 16px steps and caps by quality", () => {
  assert.equal(snapReaderWidth(0), 0);
  assert.equal(snapReaderWidth(1), 160);
  assert.equal(snapReaderWidth(169), 176);
  assert.equal(snapReaderWidth(4000), 2560);
  assert.equal(spreadAwareImageWidth(881, false), 881);
  assert.equal(spreadAwareImageWidth(880, true), 448);
  assert.equal(normalizeImageWidth(1000), 1008);
  assert.equal(normalizeImageWidth(20), 160);
  assert.equal(normalizeImageWidth(99999), 2560);
  const auto = readerAdaptiveProfile(
    signals({ viewportWidth: 1600, devicePixelRatio: 3 }),
    { mode: "vertical", width: 1400, quality: "auto" },
  );
  assert.equal(auto.imageWidth, 2560);
  const high = readerAdaptiveProfile(signals(), {
    mode: "vertical",
    width: 900,
    quality: "high",
  });
  assert.equal(high.imageWidth, 896);
  const saver = readerAdaptiveProfile(signals(), {
    mode: "vertical",
    width: 1400,
    quality: "saver",
  });
  assert.ok(saver.imageWidth <= 560);
  const saved = readerAdaptiveProfile(signals({ saveData: true }), {
    mode: "vertical",
    width: 1400,
    quality: "auto",
  });
  assert.ok(saved.imageWidth <= 560);
  const constrained = readerAdaptiveProfile(
    signals({ effectiveType: "3g" }),
    { mode: "vertical", width: 1400, quality: "auto" },
  );
  assert.ok(constrained.imageWidth <= 800);
  const original = readerAdaptiveProfile(signals(), {
    mode: "vertical",
    width: 1400,
    quality: "original",
  });
  assert.equal(original.imageWidth, 0);
});

test("higher-fidelity transforms keep grayscale quality and efforts", () => {
  assert.deepEqual(transformQualityForContent("avif", true), {
    quality: 68,
    effort: 3,
  });
  assert.deepEqual(transformQualityForContent("avif", false), {
    quality: 60,
    effort: 3,
  });
  assert.deepEqual(transformQualityForContent("webp", true), {
    quality: 90,
    effort: 4,
  });
  assert.deepEqual(transformQualityForContent("webp", false), {
    quality: 86,
    effort: 4,
  });
});

test("original format bypasses transforms and returns raw upstream bytes", async () => {
  resetMangaCachesForTests();
  const originalFetch = globalThis.fetch;
  const png = await readFile("tests/fixtures/page.png");
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return new Response(png, {
      headers: {
        "Content-Type": "image/png",
        "Content-Length": String(png.length),
      },
    });
  };
  try {
    const url =
      "https://cdn.asurascans.com/asura-images/chapters/fidelity-raw.png";
    const response = await cachedMangaImage(url, {
      width: 800,
      format: "original",
      quality: "auto",
    });
    assert.equal(response.headers.get("content-type"), "image/png");
    assert.deepEqual(
      new Uint8Array(await response.arrayBuffer()),
      new Uint8Array(png),
    );
    assert.equal(calls, 1);
    const cached = await cachedMangaImage(url, {
      width: 1600,
      format: "original",
    });
    assert.equal(cached.headers.get("content-type"), "image/png");
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = originalFetch;
    resetMangaCachesForTests();
  }
});
