import { test } from "node:test";
import assert from "node:assert/strict";
import {
  fitBitmapToBudget,
  gpuToneUniforms,
  tileRects,
  visibleTileRects,
} from "../src/core/reader/tiled-canvas.ts";
import { DecodePool } from "../src/core/reader/decode-pool.ts";

function fakeBitmap(width = 400, height = 600) {
  let closed = false;
  return {
    width,
    height,
    get closed() {
      return closed;
    },
    close() {
      closed = true;
    },
  };
}

function fakeWorker() {
  const posted = [];
  const worker = {
    posted,
    onmessage: null,
    onerror: null,
    postMessage(message) {
      posted.push(message);
    },
  };
  const respond = (id, bitmap, analysis) =>
    worker.onmessage?.({ data: { id, bitmap, analysis } });
  const fail = (id, error) =>
    worker.onmessage?.({ data: { id, error } });
  return { worker, posted, respond, fail };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

test("bitmap budget and tiling helpers preserve aspect and cover the page", () => {
  assert.deepEqual(fitBitmapToBudget(1000, 2000), {
    width: 1000,
    height: 2000,
    scale: 1,
  });
  const huge = fitBitmapToBudget(10_000, 20_000);
  assert.ok(huge.width <= 8192 && huge.height <= 8192);
  assert.ok(Math.abs(huge.width / huge.height - 0.5) < 0.001);
  assert.ok(huge.scale < 1);
  const wide = fitBitmapToBudget(20_000, 1_000, 8192, 1_000_000);
  assert.ok(wide.width * wide.height <= 1_000_000);
  assert.ok(wide.width <= 8192 && wide.height >= 1);

  const tiles = tileRects(2500, 1500, 1024);
  assert.equal(tiles.length, 6);
  let area = 0;
  for (const tile of tiles) area += tile.width * tile.height;
  assert.equal(area, 2500 * 1500);
  assert.equal(tileRects(1, 1, 10).length, 1);

  const visible = visibleTileRects(
    { width: 800, height: 600 },
    { width: 3000, height: 3000 },
    { zoom: 2, x: -1200, y: -800 },
    1024,
  );
  assert.ok(visible.length > 0 && visible.length < tilesCovering(3000, 3000));
  assert.ok(
    visible.every(
      (tile) =>
        tile.x < 1000 &&
        tile.x + tile.width > 600 &&
        tile.y < 700 &&
        tile.y + tile.height > 400,
    ),
  );
  function tilesCovering(w, h) {
    return tileRects(w, h, 1024).length;
  }
});

test("GPU tone uniforms map reader filters and clamp brightness", () => {
  assert.deepEqual(gpuToneUniforms("none", 1, false), {
    mode: 0,
    brightness: 1,
    sharpen: 0,
  });
  assert.deepEqual(gpuToneUniforms("warm", 1.25, true), {
    mode: 1,
    brightness: 1.25,
    sharpen: 1,
  });
  assert.equal(gpuToneUniforms("gray", 1).mode, 2);
  assert.equal(gpuToneUniforms("contrast", 1).mode, 3);
  assert.equal(gpuToneUniforms("invert", 1).mode, 4);
  assert.equal(gpuToneUniforms("unknown", 0.01).mode, 0);
  assert.equal(gpuToneUniforms("warm", 0.01).brightness, 0.2);
  assert.equal(gpuToneUniforms("warm", 99).brightness, 2.5);
});

test("DecodePool dedupes concurrent requests, cancels when every waiter leaves and bounds its bitmap LRU", async () => {
  const { worker, posted, respond } = fakeWorker();
  const pool = new DecodePool({ worker, maxEntries: 2 });
  assert.equal(pool.stats().workerAvailable, true);

  const first = pool.request("https://img.test/a.png");
  const second = pool.request("https://img.test/a.png");
  assert.equal(posted.length, 1);
  const bitmapA = fakeBitmap();
  respond(posted[0].id, bitmapA);
  assert.equal(await first, bitmapA);
  assert.equal(await second, bitmapA);
  assert.equal(pool.peek("https://img.test/a.png"), bitmapA);
  assert.equal(pool.stats().workerDecoded, 1);
  assert.equal(pool.stats().cacheEntries, 1);

  // Cached path resolves synchronously without another worker job.
  assert.equal(await pool.request("https://img.test/a.png"), bitmapA);
  assert.equal(pool.stats().cacheHits, 1);
  assert.equal(posted.length, 1);

  // Evict the oldest when a third bitmap exceeds maxEntries=2.
  const jobB = pool.request("https://img.test/b.png");
  const bitmapB = fakeBitmap();
  const analysis = {
    panels: [{ x: 0, y: 0, width: 1, height: 1 }],
    contentBounds: { x: 0, y: 0, width: 1, height: 1 },
    cropped: false,
    averageLuma: 200,
  };
  respond(posted[1].id, bitmapB, analysis);
  await jobB;
  assert.equal(pool.analysisFor("https://img.test/b.png")?.panels.length, 1);
  const jobC = pool.request("https://img.test/c.png");
  const bitmapC = fakeBitmap();
  respond(posted[2].id, bitmapC);
  await jobC;
  assert.equal(pool.stats().cacheEntries, 2);
  assert.equal(pool.stats().evicted, 1);
  assert.equal(bitmapA.closed, true);
  assert.equal(bitmapB.closed, false);

  // Shared waiter abortion cancels the worker job only when none remain.
  const controllerA = new AbortController();
  const controllerB = new AbortController();
  const reqA = pool.request("https://img.test/shared.png", {
    signal: controllerA.signal,
  });
  const reqB = pool.request("https://img.test/shared.png", {
    signal: controllerB.signal,
  });
  const sharedId = posted.at(-1).id;
  controllerA.abort();
  await assert.rejects(reqA, (error) => error?.name === "AbortError");
  assert.equal(
    posted.some((message) => message.type === "cancel"),
    false,
  );
  const sharedBitmap = fakeBitmap();
  respond(sharedId, sharedBitmap);
  assert.equal(await reqB, sharedBitmap);

  const controllerC = new AbortController();
  const cancelled = pool.request("https://img.test/cancel.png", {
    signal: controllerC.signal,
  });
  controllerC.abort();
  await assert.rejects(cancelled, (error) => error?.name === "AbortError");
  assert.equal(
    posted.some((message) => message.type === "cancel"),
    true,
  );
  assert.equal(pool.stats().cancelled >= 1, true);

  pool.clear();
  await tick();
  assert.equal(pool.stats().cacheEntries, 0);
  assert.equal(bitmapB.closed || bitmapC.closed, true);
});
