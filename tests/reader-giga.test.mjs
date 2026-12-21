import assert from "node:assert/strict";
import { test } from "node:test";
import {
  encodeChapterPack,
  packPageSlice,
  parseChapterPack,
} from "../src/core/reader/chapter-pack.ts";
import {
  encodeColorPreviewToken,
  cachedMangaImage,
  cachedMangaImageMeta,
  resetMangaCachesForTests,
} from "../server/manga.mjs";
import { decodeColorPreviewToken } from "../src/core/reader/preview-token.ts";
import {
  gpuToneUniforms,
  planStripSlices,
  visibleTileRects,
} from "../src/core/reader/tiled-canvas.ts";

test("chapter pack provides O(1) zero-copy page slices and rejects corruption", () => {
  const pages = [
    { type: "image/png", bytes: new Uint8Array([1, 2, 3, 4]) },
    { type: "image/webp", bytes: new Uint8Array([5, 6, 7]) },
  ];
  const packed = encodeChapterPack(
    { mediaId: "m1", title: "Test", source: "demo", chapter: "c1" },
    pages,
  );
  const parsed = parseChapterPack(packed);
  assert.equal(parsed.pages.length, 2);
  assert.equal(parsed.meta.title, "Test");
  assert.deepEqual([...packPageSlice(parsed, 0).bytes], [1, 2, 3, 4]);
  assert.deepEqual([...packPageSlice(parsed, 1).bytes], [5, 6, 7]);
  assert.equal(packPageSlice(parsed, 0).bytes.buffer, packed.buffer);
  assert.throws(() => parseChapterPack(new Uint8Array(4)), /Truncated/);
  const corrupt = packed.slice();
  corrupt[0] = 0;
  assert.throws(() => parseChapterPack(corrupt), /Not a Mochi/);
});

test("color preview tokens round-trip 7x8 RGB nibbles with 56 chars", () => {
  const rgb = new Uint8Array(168);
  for (let i = 0; i < 56; i++) {
    rgb[i * 3] = i % 2 ? 255 : 0;
    rgb[i * 3 + 1] = 170;
    rgb[i * 3 + 2] = 85;
  }
  const token = encodeColorPreviewToken(rgb);
  assert.match(token, /^[A-Za-z0-9_-]{56}$/);
  const decoded = decodeColorPreviewToken(token);
  assert.ok(decoded);
  for (let i = 0; i < 56; i++) {
    assert.equal(decoded.values[i * 3], rgb[i * 3]);
    assert.ok(Math.abs(decoded.values[i * 3 + 1] - 170) <= 1);
    assert.ok(Math.abs(decoded.values[i * 3 + 2] - 85) <= 1);
  }
  assert.equal(decodeColorPreviewToken("short"), null);
});

test("grayscale-aware transform emits color preview headers and pages hydrate previews", async () => {
  resetMangaCachesForTests();
  const sharp = (await import("sharp")).default;
  const width = 160;
  const height = 240;
  const ink = await sharp({
    create: { width, height, channels: 3, background: "#ffffff" },
  })
    .composite([
      {
        input: await sharp({
          create: { width: 110, height: 170, channels: 3, background: "#222222" },
        })
          .png()
          .toBuffer(),
        left: 25,
        top: 35,
      },
    ])
    .png()
    .toBuffer();
  const original = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(ink, { headers: { "Content-Type": "image/png" } });
  try {
    const url = "https://uploads.mangadex.org/data-saver/giga/ink.png";
    const response = await cachedMangaImage(url, {
      width: 320,
      format: "webp",
      priority: "high",
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), "image/webp");
    assert.match(response.headers.get("x-mochi-preview") || "", /^[A-Za-z0-9_-]{38}$/);
    const color = response.headers.get("x-mochi-preview-color") || "";
    assert.match(color, /^[A-Za-z0-9_-]{56}$/);
    const meta = await cachedMangaImageMeta(url);
    assert.equal(meta.preview, response.headers.get("x-mochi-preview"));
    assert.equal(meta.colorPreview, color);
  } finally {
    globalThis.fetch = original;
    resetMangaCachesForTests();
  }
});

test("tile visibility and tone uniforms stay deterministic", () => {
  const visible = visibleTileRects(
    { width: 512, height: 512 },
    { width: 2048, height: 2048 },
    { zoom: 4, x: -4096, y: -4096 },
    1024,
  );
  assert.equal(visible.length, 1);
  assert.deepEqual(visible[0], { x: 1024, y: 1024, width: 1024, height: 1024 });
  assert.deepEqual(gpuToneUniforms("invert", 0.9, true), {
    mode: 4,
    brightness: 0.9,
    sharpen: 1,
  });
  const slices = planStripSlices(5000, [1550, 3100, 4800], 1600);
  assert.deepEqual(
    slices.map((slice) => slice.top),
    [0, 1550, 3100, 4700],
  );
  assert.equal(
    slices.reduce((sum, slice) => sum + slice.height, 0),
    5000,
  );
  assert.ok(slices.every((slice) => slice.height <= 1600));
});
