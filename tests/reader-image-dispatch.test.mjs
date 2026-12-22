import { test } from "node:test";
import assert from "node:assert/strict";
import {
  cachedMangaImageMeta,
  resetMangaCachesForTests,
} from "../server/manga.mjs";

function png(width, height) {
  const bytes = new Uint8Array(24);
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10], 0);
  bytes.set([0, 0, 0, 13], 8);
  bytes.set(Buffer.from("IHDR", "ascii"), 12);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return bytes;
}

test("manga image fetches inherit the guarded ambient dispatcher instead of overriding it", async () => {
  const original = globalThis.fetch;
  const url = "https://cdn.asurascans.com/asura-images/chapters/001.png";
  let seen;
  globalThis.fetch = async (input, init) => {
    seen = { url: String(input), init };
    return new Response(png(640, 960), {
      status: 200,
      headers: { "Content-Type": "image/png" },
    });
  };
  resetMangaCachesForTests();
  try {
    const meta = await cachedMangaImageMeta(url);
    assert.equal(meta.width, 640);
    assert.equal(meta.height, 960);
    assert.equal(seen.url, url);
    assert.equal(seen.init.redirect, "manual");
    // Regression: a private undici Agent here bypassed the local runtime's
    // guardedLookup DNS pinning. The shared/global dispatcher carries the
    // guard (and the connection pool), so image requests must not supply one.
    assert.equal(seen.init.dispatcher, undefined);
  } finally {
    globalThis.fetch = original;
    resetMangaCachesForTests();
  }
});
