import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { brotliDecompressSync, gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import {
  cachedMangaImage,
  cachedMangaImageHash,
  cachedMangaImageMeta,
  cachedMangaImageMetaBatch,
  cachedMangaResource,
  imageDimensions,
  imageTransformFormatForHeight,
  resetMangaCachesForTests,
  transformQualityForContent,
} from "../server/manga.mjs";
import {
  createConcurrencyLimiter,
  createSingleFlightCache,
  QueueFullError,
} from "../server/cache.mjs";
import { startLocal } from "../server/local/index.mjs";

const IMAGE_HOST =
  "https://cdn.asurascans.com/asura-images/chapters/";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function rawGet(base, pathname, headers = {}) {
  const url = new URL(pathname, base);
  return new Promise((resolve, reject) => {
    const request = http.request(
      {
        hostname: url.hostname,
        port: url.port,
        path: url.pathname + url.search,
        method: "GET",
        headers,
      },
      (response) => {
        const chunks = [];
        response.on("data", (chunk) => chunks.push(chunk));
        response.on("end", () =>
          resolve({
            status: response.statusCode,
            headers: response.headers,
            body: Buffer.concat(chunks),
          }),
        );
      },
    );
    request.on("error", reject);
    request.end();
  });
}

test("image dimension parser reads PNG, JPEG, WebP and GIF headers", () => {
  const png = new Uint8Array(24);
  png.set([137, 80, 78, 71, 13, 10, 26, 10]);
  png.set(Buffer.from("IHDR", "ascii"), 12);
  new DataView(png.buffer).setUint32(16, 640);
  new DataView(png.buffer).setUint32(20, 960);
  assert.deepEqual(imageDimensions(png), { width: 640, height: 960 });

  const jpeg = new Uint8Array([
    0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 0, 5, 0, 4, 3, 1, 0x22, 0, 2, 0x11,
    1, 3, 0x11, 1,
  ]);
  assert.deepEqual(imageDimensions(jpeg), { width: 4, height: 5 });

  const webp = new Uint8Array(30);
  webp.set(Buffer.from("RIFF", "ascii"), 0);
  webp.set(Buffer.from("WEBP", "ascii"), 8);
  webp.set(Buffer.from("VP8X", "ascii"), 12);
  webp[24] = 99;
  webp[27] = 199;
  assert.deepEqual(imageDimensions(webp), { width: 100, height: 200 });

  const gif = new Uint8Array(10);
  gif.set(Buffer.from("GIF89a", "ascii"), 0);
  gif[6] = 7;
  gif[8] = 9;
  assert.deepEqual(imageDimensions(gif), { width: 7, height: 9 });
  assert.equal(imageDimensions(new Uint8Array([1, 2, 3])), null);
  assert.equal(
    imageDimensions(new Uint8Array(24).fill(1)),
    null,
  );
});

test("image cache single-flights streams, then serves cached bytes with length", async () => {
  resetMangaCachesForTests();
  const original = globalThis.fetch;
  const prefix = new Uint8Array([
    255, 216, 255, 224, 0, 16, 0, 0, 0, 0, 0, 0,
  ]);
  const rest = new Uint8Array([1, 2, 3, 4]);
  let calls = 0;
  let upstreamController;
  globalThis.fetch = async () => {
    calls++;
    return new Response(
      new ReadableStream({
        start(controller) {
          upstreamController = controller;
          controller.enqueue(prefix);
        },
      }),
      { headers: { "Content-Type": "image/jpeg" } },
    );
  };
  try {
    const url = IMAGE_HOST + "stream-test.jpg";
    const [first, second] = await Promise.all([
      cachedMangaImage(url),
      cachedMangaImage(url),
    ]);
    assert.equal(calls, 1);
    const reader = first.body.getReader();
    const firstChunk = await reader.read();
    assert.deepEqual(Buffer.from(firstChunk.value), Buffer.from(prefix));
    assert.equal(firstChunk.done, false);
    upstreamController.enqueue(rest);
    upstreamController.close();
    const restOfFirst = [];
    while (true) {
      const step = await reader.read();
      if (step.done) break;
      restOfFirst.push(...step.value);
    }
    assert.deepEqual(restOfFirst, [...rest]);
    const allSecond = new Uint8Array(await second.arrayBuffer());
    assert.equal(allSecond.byteLength, prefix.length + rest.length);
    await sleep(0);
    const third = await cachedMangaImage(url);
    assert.equal(calls, 1);
    assert.equal(
      third.headers.get("content-length"),
      String(prefix.length + rest.length),
    );
    assert.equal((await third.arrayBuffer()).byteLength, prefix.length + rest.length);
  } finally {
    globalThis.fetch = original;
    resetMangaCachesForTests();
  }
});

test("raw image cache stays bounded by entry count and evicts the oldest URL", async () => {
  resetMangaCachesForTests();
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return new Response(new Uint8Array([255, 216, 255, 0, 1]), {
      headers: { "Content-Type": "image/jpeg" },
    });
  };
  try {
    for (let i = 0; i < 129; i++) {
      const response = await cachedMangaImage(IMAGE_HOST + "lru-" + i + ".jpg");
      await response.arrayBuffer();
    }
    assert.equal(calls, 129);
    await (await cachedMangaImage(IMAGE_HOST + "lru-128.jpg")).arrayBuffer();
    assert.equal(calls, 129);
    await (await cachedMangaImage(IMAGE_HOST + "lru-0.jpg")).arrayBuffer();
    assert.equal(calls, 130);
  } finally {
    globalThis.fetch = original;
    resetMangaCachesForTests();
  }
});

test("image metadata is parsed from a prefix, single-flighted and cached", async () => {
  resetMangaCachesForTests();
  const original = globalThis.fetch;
  const png = new Uint8Array(24);
  png.set([137, 80, 78, 71, 13, 10, 26, 10]);
  png.set(Buffer.from("IHDR", "ascii"), 12);
  new DataView(png.buffer).setUint32(16, 320);
  new DataView(png.buffer).setUint32(20, 480);
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(png);
        },
      }),
      { headers: { "Content-Type": "image/png" } },
    );
  };
  try {
    const url = IMAGE_HOST + "meta-test.png";
    const [first, second] = await Promise.all([
      cachedMangaImageMeta(url),
      cachedMangaImageMeta(url),
    ]);
    assert.deepEqual(first, { width: 320, height: 480, type: "image/png" });
    assert.deepEqual(second, first);
    assert.equal(calls, 1);
    assert.deepEqual(await cachedMangaImageMeta(url), first);
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = original;
    resetMangaCachesForTests();
  }
});

test("image transforms cache WebP/AVIF variants and fall back to raw bytes without an encoder", async () => {
  resetMangaCachesForTests();
  const original = globalThis.fetch;
  const png = await readFile("public/icon-192.png");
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
    const url = IMAGE_HOST + "transform-test.png";
    const webp = await cachedMangaImage(url, { width: 800, format: "webp" });
    assert.equal(webp.headers.get("content-type"), "image/webp");
    const webpBytes = new Uint8Array(await webp.arrayBuffer());
    assert.equal(webp.headers.get("content-length"), String(webpBytes.length));
    assert.ok(webpBytes.length < png.length);
    assert.equal(Buffer.from(webpBytes.subarray(0, 4)).toString("ascii"), "RIFF");
    assert.equal(Buffer.from(webpBytes.subarray(8, 12)).toString("ascii"), "WEBP");
    assert.equal(webp.headers.get("x-image-width"), "192");
    assert.equal(calls, 1);
    const cachedWebp = await cachedMangaImage(url, {
      width: 800,
      format: "webp",
    });
    assert.deepEqual(
      new Uint8Array(await cachedWebp.arrayBuffer()),
      webpBytes,
    );
    assert.equal(calls, 1);

    const avif = await cachedMangaImage(url, {
      width: 800,
      accept: "image/avif,image/webp,*/*",
    });
    assert.equal(avif.headers.get("content-type"), "image/avif");
    assert.equal(avif.headers.get("vary"), "Accept");
    assert.ok((await avif.arrayBuffer()).byteLength > 0);

    process.env.MOCHI_DISABLE_IMAGE_TRANSFORM = "1";
    resetMangaCachesForTests();
    const fallback = await cachedMangaImage(url, {
      width: 800,
      format: "webp",
    });
    assert.equal(fallback.headers.get("content-type"), "image/png");
    assert.equal(fallback.headers.get("content-length"), String(png.length));
    assert.deepEqual(new Uint8Array(await fallback.arrayBuffer()), new Uint8Array(png));
  } finally {
    delete process.env.MOCHI_DISABLE_IMAGE_TRANSFORM;
    globalThis.fetch = original;
    resetMangaCachesForTests();
  }
});

test("batch image metadata preserves order, single-flights and isolates item errors", async () => {
  resetMangaCachesForTests();
  const original = globalThis.fetch;
  const png = new Uint8Array(24);
  png.set([137, 80, 78, 71, 13, 10, 26, 10]);
  png.set(Buffer.from("IHDR", "ascii"), 12);
  new DataView(png.buffer).setUint32(16, 640);
  new DataView(png.buffer).setUint32(20, 960);
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    await sleep(5);
    return new Response(png, { headers: { "Content-Type": "image/png" } });
  };
  try {
    const first = IMAGE_HOST + "batch-a.png";
    const second = IMAGE_HOST + "batch-b.png";
    const results = await cachedMangaImageMetaBatch([first, second], 2);
    assert.deepEqual(
      results.map((item) => [item.url, item.width, item.height, item.type]),
      [
        [first, 640, 960, "image/png"],
        [second, 640, 960, "image/png"],
      ],
    );
    assert.equal(calls, 2);
    const mixed = await cachedMangaImageMetaBatch(
      ["https://evil.example/a.jpg", first, second],
      2,
    );
    assert.ok(mixed[0].error);
    assert.equal(mixed[0].width, undefined);
    assert.equal(mixed[1].width, 640);
    assert.equal(mixed[2].height, 960);
    assert.equal(calls, 2);
  } finally {
    globalThis.fetch = original;
    resetMangaCachesForTests();
  }
});

test("transform concurrency limiter bounds active work and rejects queue overflow", async () => {
  const limiter = createConcurrencyLimiter({ concurrency: 2, maxQueue: 1 });
  const gates = Array.from({ length: 3 }, () => {
    let resolve;
    const promise = new Promise((done) => (resolve = done));
    return { promise, resolve };
  });
  const first = limiter.run(() => gates[0].promise);
  const second = limiter.run(() => gates[1].promise);
  const third = limiter.run(() => gates[2].promise);
  await assert.rejects(
    limiter.run(() => Promise.resolve("overflow")),
    QueueFullError,
  );
  await sleep(5);
  assert.equal(limiter.stats().active, 2);
  assert.equal(limiter.stats().queued, 1);
  assert.equal(limiter.stats().maxActive, 2);
  assert.equal(limiter.stats().rejected, 1);
  gates[1].resolve("second");
  assert.equal(await second, "second");
  await sleep(5);
  assert.equal(limiter.stats().active, 2);
  gates[0].resolve("first");
  gates[2].resolve("third");
  assert.deepEqual(await Promise.all([first, third]), ["first", "third"]);
  await sleep(5);
  assert.equal(limiter.stats().active, 0);
  assert.equal(limiter.stats().queued, 0);
  assert.equal(limiter.stats().completed, 3);
});

test("transform limiter prioritizes urgent pages, cancels queued work and evicts low priority", async () => {
  const limiter = createConcurrencyLimiter({ concurrency: 1, maxQueue: 2 });
  const order = [];
  let release;
  const gate = new Promise((resolve) => (release = resolve));
  const first = limiter.run(async () => {
    await gate;
    order.push("first");
    return "first";
  });
  const low = limiter.run(
    () => {
      order.push("low");
      return "low";
    },
    undefined,
    { priority: -1 },
  );
  const high = limiter.run(
    () => {
      order.push("high");
      return "high";
    },
    undefined,
    { priority: 1 },
  );
  const lowCheck = assert.rejects(low, QueueFullError);
  const normal = limiter.run(
    () => {
      order.push("normal");
      return "normal";
    },
    undefined,
    { priority: 0 },
  );
  await lowCheck;
  release();
  assert.equal(await first, "first");
  assert.equal(await high, "high");
  assert.equal(await normal, "normal");
  assert.deepEqual(order, ["first", "high", "normal"]);
  assert.equal(limiter.stats().rejected, 1);

  const cancelLimiter = createConcurrencyLimiter({
    concurrency: 1,
    maxQueue: 2,
  });
  let releaseCancel;
  const cancelGate = new Promise((resolve) => (releaseCancel = resolve));
  const blocker = cancelLimiter.run(() => cancelGate);
  const controller = new AbortController();
  let cancelledRan = false;
  const cancelled = cancelLimiter.run(
    () => {
      cancelledRan = true;
      return "never";
    },
    controller.signal,
  );
  const next = cancelLimiter.run(() => "next");
  controller.abort();
  await assert.rejects(cancelled, (error) => error?.name === "AbortError");
  assert.equal(cancelLimiter.stats().cancelled, 1);
  await sleep(5);
  releaseCancel("blocked");
  assert.equal(await blocker, "blocked");
  assert.equal(await next, "next");
  assert.equal(cancelledRan, false);
  const preAborted = new AbortController();
  preAborted.abort();
  await assert.rejects(
    cancelLimiter.run(() => "never", preAborted.signal),
    (error) => error?.name === "AbortError",
  );
});

test("content-aware transforms never bloat, cache passthrough and answer conditional requests", async () => {
  resetMangaCachesForTests();
  const original = globalThis.fetch;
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
    assert.ok(
      transformQualityForContent("webp", true).quality >
        transformQualityForContent("webp", false).quality,
    );
    assert.ok(
      transformQualityForContent("avif", true).quality >
        transformQualityForContent("avif", false).quality,
    );
    const url = IMAGE_HOST + "etag-test.png";
    const first = await cachedMangaImage(url, {
      width: 800,
      format: "webp",
      priority: "low",
    });
    const etag = first.headers.get("etag");
    assert.match(etag || "", /^"[a-f0-9]{64}"$/);
    assert.equal(first.headers.get("content-type"), "image/webp");
    const preview = first.headers.get("x-mochi-preview");
    assert.match(preview || "", /^[A-Za-z0-9_-]{38}$/);
    const metaAfterTransform = await cachedMangaImageMeta(url);
    assert.equal(metaAfterTransform.preview, preview);
    const firstBytes = new Uint8Array(await first.arrayBuffer());
    const cached = await cachedMangaImage(url, {
      width: 800,
      format: "webp",
      ifNoneMatch: etag,
    });
    assert.equal(cached.status, 304);
    assert.equal(cached.headers.get("etag"), etag);
    assert.equal(cached.headers.get("content-type"), "image/webp");
    assert.equal((await cached.arrayBuffer()).byteLength, 0);
    const fresh = await cachedMangaImage(url, {
      width: 800,
      format: "webp",
      ifNoneMatch: '"stale"',
    });
    assert.equal(fresh.status, 200);
    assert.deepEqual(
      new Uint8Array(await fresh.arrayBuffer()),
      firstBytes,
    );
    assert.equal(calls, 1);
    const aborted = new AbortController();
    aborted.abort();
    await assert.rejects(
      cachedMangaImage(url, {
        width: 800,
        format: "webp",
        signal: aborted.signal,
      }),
      (error) => error?.name === "AbortError",
    );
  } finally {
    globalThis.fetch = original;
    resetMangaCachesForTests();
  }

  // A tiny already-WebP page would grow if re-encoded, so raw bytes pass
  // through and the passthrough decision is remembered.
  resetMangaCachesForTests();
  const rawWebp = Buffer.from(
    "UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoCAAIADMDOJaQAA3AA/uxnAAA=",
    "base64",
  );
  let rawCalls = 0;
  globalThis.fetch = async () => {
    rawCalls++;
    return new Response(rawWebp, {
      headers: { "Content-Type": "image/webp" },
    });
  };
  try {
    const url = IMAGE_HOST + "no-bloat.webp";
    const first = await cachedMangaImage(url, { format: "webp" });
    assert.equal(first.headers.get("content-type"), "image/webp");
    assert.equal(first.headers.get("x-image-width"), null);
    assert.equal(
      first.headers.get("etag"),
      '"' + createHash("sha256").update(rawWebp).digest("hex") + '"',
    );
    assert.deepEqual(
      new Uint8Array(await first.arrayBuffer()),
      new Uint8Array(rawWebp),
    );
    const second = await cachedMangaImage(url, {
      format: "webp",
      ifNoneMatch: first.headers.get("etag"),
    });
    assert.equal(second.status, 304);
    assert.equal(rawCalls, 1);
  } finally {
    globalThis.fetch = original;
    resetMangaCachesForTests();
  }

  // Raw fallback without an encoder still gets a reusable validator.
  process.env.MOCHI_DISABLE_IMAGE_TRANSFORM = "1";
  let fallbackCalls = 0;
  globalThis.fetch = async () => {
    fallbackCalls++;
    return new Response(png, { headers: { "Content-Type": "image/png" } });
  };
  try {
    resetMangaCachesForTests();
    const url = IMAGE_HOST + "fallback-etag.png";
    const first = await cachedMangaImage(url, {
      width: 800,
      format: "webp",
    });
    assert.equal(first.headers.get("content-type"), "image/png");
    const etag = first.headers.get("etag");
    assert.ok(etag);
    const second = await cachedMangaImage(url, {
      width: 800,
      format: "webp",
      ifNoneMatch: etag,
    });
    assert.equal(second.status, 304);
    assert.equal(fallbackCalls, 1);
  } finally {
    delete process.env.MOCHI_DISABLE_IMAGE_TRANSFORM;
    globalThis.fetch = original;
    resetMangaCachesForTests();
  }
});

test("image route honors conditional ETag, priority and abort cancellation", async () => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), "mochi-route-etag-"));
  const original = globalThis.fetch;
  const png = await readFile("tests/fixtures/page.png");
  let calls = 0;
  globalThis.fetch = async (input, init) => {
    const target = typeof input === "string" ? input : input.url || String(input);
    if (target.startsWith(IMAGE_HOST)) {
      calls++;
      return new Response(png, {
        headers: {
          "Content-Type": "image/png",
          "Content-Length": String(png.length),
        },
      });
    }
    return original(input, init);
  };
  let app;
  try {
    app = await startLocal({ dataDir, guardDns: false });
    const imageUrl = IMAGE_HOST + "route-etag.png";
    const firstParams = new URLSearchParams({
      url: imageUrl,
      w: "800",
      format: "webp",
      priority: "low",
    });
    const first = await fetch(app.url + "/api/manga/image?" + firstParams);
    assert.equal(first.status, 200);
    const etag = first.headers.get("etag");
    assert.ok(etag);
    assert.equal(first.headers.get("x-image-width"), "1");
    await first.arrayBuffer();
    const second = await fetch(
      app.url +
        "/api/manga/image?" +
        new URLSearchParams({ url: imageUrl, w: "800", format: "webp" }),
      { headers: { "If-None-Match": etag } },
    );
    assert.equal(second.status, 304);
    assert.equal((await second.arrayBuffer()).byteLength, 0);
    assert.equal(calls, 1);
    const raw = await fetch(
      app.url +
        "/api/manga/image?" +
        new URLSearchParams({
          url: IMAGE_HOST + "route-raw.png",
          width: "1200",
          raw: "1",
        }),
    );
    assert.equal(raw.status, 200);
    assert.equal(raw.headers.get("content-type"), "image/png");
    assert.equal(raw.headers.get("x-image-tier"), "original");
    assert.equal(raw.headers.get("x-image-format"), "original");
    assert.equal(raw.headers.get("x-mochi-encode"), "passthrough");
    assert.deepEqual(new Uint8Array(await raw.arrayBuffer()), new Uint8Array(png));
    const saver = await fetch(
      app.url +
        "/api/manga/image?" +
        new URLSearchParams({
          url: IMAGE_HOST + "route-saver.png",
          w: "1200",
          quality: "saver",
          format: "webp",
        }),
    );
    assert.equal(saver.status, 200);
    assert.equal(saver.headers.get("x-image-tier"), "saver");
    await saver.arrayBuffer();
    const high = await fetch(
      app.url +
        "/api/manga/image?" +
        new URLSearchParams({
          url: IMAGE_HOST + "route-high.png",
          w: "800",
          tier: "high",
          format: "webp",
        }),
    );
    assert.equal(high.status, 200);
    assert.equal(high.headers.get("x-image-tier"), "high");
    await high.arrayBuffer();
    const aborted = new AbortController();
    aborted.abort();
    await assert.rejects(
      fetch(
        app.url +
          "/api/manga/image?" +
          new URLSearchParams({
            url: IMAGE_HOST + "route-abort.png",
            w: "800",
            format: "webp",
          }),
        { signal: aborted.signal },
      ),
      (error) => error?.name === "AbortError",
    );
  } finally {
    globalThis.fetch = original;
    await app?.close();
    await rm(dataDir, { recursive: true, force: true });
    resetMangaCachesForTests();
  }
});

test("service worker bounds page images and revalidates with ETag 304", async () => {
  const source = await readFile("public/sw.js", "utf8");
  const store = new Map();
  const cacheApi = {
    match: async (key) => {
      const url = typeof key === "string" ? key : key.url;
      const hit = store.get(url);
      return hit ? hit.clone() : undefined;
    },
    put: async (key, response) => {
      const url = typeof key === "string" ? key : key.url;
      store.delete(url);
      store.set(url, response.clone());
    },
    delete: async (key) => {
      const url = typeof key === "string" ? key : key.url;
      return store.delete(url);
    },
    keys: async () => [...store.keys()].map((url) => new Request(url)),
    addAll: async () => {},
  };
  const stores = new Map();
  const caches = {
    open: async (name) => {
      if (!stores.has(name)) stores.set(name, cacheApi);
      return stores.get(name);
    },
    keys: async () => [...stores.keys()],
    delete: async (name) => stores.delete(name),
  };
  const listeners = {};
  const self = {
    addEventListener: (type, fn) => {
      listeners[type] = fn;
    },
    skipWaiting: async () => {},
    clients: { claim: async () => {} },
  };
  const base = "https://mochi.test";
  const requests = [];
  const imageBytes = new TextEncoder().encode("RIFF-fake-page-image");
  const fetchImpl = async (input, init) => {
    const request = input instanceof Request ? input : new Request(input, init);
    requests.push({
      url: request.url,
      ifNoneMatch: request.headers.get("if-none-match"),
    });
    if (request.url.includes("missing")) throw new Error("offline");
    if (request.headers.get("if-none-match") === '"page-v1"')
      return new Response(null, {
        status: 304,
        headers: { ETag: '"page-v1"' },
      });
    return new Response(imageBytes, {
      status: 200,
      headers: {
        "Content-Type": "image/webp",
        "Cache-Control": "public, max-age=86400",
        "Content-Length": String(imageBytes.length),
        ETag: '"page-v1"',
      },
    });
  };
  const run = new Function("self", "caches", "location", "fetch", source);
  run(self, caches, { origin: base }, fetchImpl);
  async function dispatch(url, options) {
    const request = new Request(url, options);
    let response;
    const waits = [];
    const event = {
      request,
      respondWith(value) {
        response = Promise.resolve(value);
      },
      waitUntil(value) {
        waits.push(Promise.resolve(value));
      },
    };
    listeners.fetch(event);
    const result = response ? await response : null;
    await Promise.allSettled(waits);
    return result;
  }
  const firstUrl = base + "/api/manga/image?url=page-1&w=800";
  const first = await dispatch(firstUrl);
  assert.equal(first.status, 200);
  assert.deepEqual(
    new Uint8Array(await first.arrayBuffer()),
    imageBytes,
  );
  assert.equal(store.size, 1);
  const before = requests.length;
  const second = await dispatch(firstUrl);
  assert.equal(second.status, 200);
  assert.deepEqual(
    new Uint8Array(await second.arrayBuffer()),
    imageBytes,
  );
  const revalidated = requests.slice(before);
  assert.equal(revalidated.length, 1);
  assert.equal(revalidated[0].ifNoneMatch, '"page-v1"');
  assert.equal(store.size, 1);

  const missing = await dispatch(base + "/api/manga/image?url=missing");
  assert.equal(missing.status, 503);
  for (let i = 0; i < 121; i++)
    await dispatch(base + "/api/manga/image?url=bulk-" + i);
  assert.equal(store.size, 120);
  assert.equal(store.has(firstUrl), false);
  assert.equal(
    store.has(base + "/api/manga/image?url=bulk-0"),
    false,
  );
  assert.equal(
    store.has(base + "/api/manga/image?url=bulk-120"),
    true,
  );
  const rangeResponse = await dispatch(firstUrl, {
    headers: { Range: "bytes=0-1" },
  });
  assert.equal(rangeResponse, null);
  const noStoreResponse = await dispatch(firstUrl, { cache: "no-store" });
  assert.equal(noStoreResponse, null);
});

test("page fingerprints reuse cached raw bytes without another upstream fetch", async () => {
  resetMangaCachesForTests();
  const original = globalThis.fetch;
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
    const url = IMAGE_HOST + "hash-test.png";
    const transformed = await cachedMangaImage(url, {
      width: 800,
      format: "webp",
    });
    await transformed.arrayBuffer();
    const expected = createHash("sha256").update(png).digest("hex");
    const first = await cachedMangaImageHash(url);
    assert.equal(first.sha256, expected);
    const second = await cachedMangaImageHash(url);
    assert.equal(second.sha256, expected);
    assert.equal(calls, 1);
    assert.equal(
      imageTransformFormatForHeight("avif", 8192),
      "avif",
    );
    assert.equal(
      imageTransformFormatForHeight("avif", 8193),
      "webp",
    );
    assert.equal(
      imageTransformFormatForHeight("webp", 16000),
      "webp",
    );
  } finally {
    globalThis.fetch = original;
    resetMangaCachesForTests();
  }
});

test("chapter metadata cache de-duplicates concurrent calls, normalizes keys and skips errors", async () => {
  resetMangaCachesForTests();
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    await sleep(5);
    return new Response(
      '<div class="manga_search_item"><h3><a href="/Manga/Cache_Test">Cache Test</a></h3></div>',
    );
  };
  try {
    const [first, second] = await Promise.all([
      cachedMangaResource("mangafreak", "search", { q: "cache" }),
      cachedMangaResource("mangafreak", "search", { q: "cache" }),
    ]);
    assert.equal(calls, 1);
    assert.deepEqual(first, second);
    await cachedMangaResource("mangafreak", "search", { q: "cache" });
    assert.equal(calls, 1);
    await cachedMangaResource("mangafreak", "search", {
      q: "ordered",
      extra: "a",
    });
    await cachedMangaResource("mangafreak", "search", {
      extra: "a",
      q: "ordered",
    });
    assert.equal(calls, 2);

    globalThis.fetch = async () => {
      calls++;
      throw new Error("upstream unavailable");
    };
    const before = calls;
    await assert.rejects(
      cachedMangaResource("mangafreak", "search", { q: "error" }),
    );
    await assert.rejects(
      cachedMangaResource("mangafreak", "search", { q: "error" }),
    );
    assert.equal(calls - before, 2);
  } finally {
    globalThis.fetch = original;
    resetMangaCachesForTests();
  }
});

test("chapter pages responses embed cached image dimensions when known", async () => {
  resetMangaCachesForTests();
  const original = globalThis.fetch;
  const imageUrl =
    "https://images.mangafreak.me/mangas/garden/garden_1_5_1.jpg";
  const png = new Uint8Array(24);
  png.set([137, 80, 78, 71, 13, 10, 26, 10]);
  png.set(Buffer.from("IHDR", "ascii"), 12);
  new DataView(png.buffer).setUint32(16, 640);
  new DataView(png.buffer).setUint32(20, 960);
  globalThis.fetch = async (url) => {
    if (String(url).includes("images.mangafreak.me"))
      return new Response(png, { headers: { "Content-Type": "image/png" } });
    return new Response(`<img id="gohere" src="${imageUrl}">`, {
      headers: { "Content-Type": "text/html" },
    });
  };
  try {
    const meta = await cachedMangaImageMeta(imageUrl);
    assert.equal(meta.width, 640);
    const pages = await cachedMangaResource("mangafreak", "pages", {
      id: "Read1_Garden_1.5",
    });
    assert.equal(pages.pages.length, 1);
    assert.equal(pages.pages[0].width, 640);
    assert.equal(pages.pages[0].height, 960);
    const cached = await cachedMangaResource("mangafreak", "pages", {
      id: "Read1_Garden_1.5",
    });
    assert.equal(cached.pages[0].width, 640);
  } finally {
    globalThis.fetch = original;
    resetMangaCachesForTests();
  }
});

test("server single-flight search cache dedupes, bounds, expires and skips failures", async () => {
  const cache = createSingleFlightCache({ ttlMs: 20, limit: 2 });
  let calls = 0;
  let release;
  const gate = new Promise((resolve) => (release = resolve));
  const first = cache.get("same", async () => {
    calls++;
    await gate;
    return { value: 1 };
  });
  const second = cache.get("same", async () => {
    calls++;
    return { value: 2 };
  });
  release();
  assert.deepEqual(await first, { value: 1 });
  assert.deepEqual(await second, { value: 1 });
  assert.equal(calls, 1);
  assert.deepEqual(
    await cache.get("same", async () => {
      calls++;
      return { value: 3 };
    }),
    { value: 1 },
  );
  await sleep(30);
  assert.deepEqual(
    await cache.get("same", async () => {
      calls++;
      return { value: 4 };
    }),
    { value: 4 },
  );
  let failures = 0;
  await assert.rejects(
    cache.get("failure", async () => {
      failures++;
      throw new Error("upstream down");
    }),
  );
  await assert.rejects(
    cache.get("failure", async () => {
      failures++;
      throw new Error("upstream down");
    }),
  );
  assert.equal(failures, 2);
  await cache.get("a", async () => "a");
  await cache.get("b", async () => "b");
  await cache.get("c", async () => "c");
  let reloaded = 0;
  await cache.get("a", async () => {
    reloaded++;
    return "again";
  });
  assert.equal(reloaded, 1);
});

test("image-meta route supports repeated-url batches and caps batch size", async () => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), "mochi-meta-route-"));
  let app;
  try {
    app = await startLocal({ dataDir, guardDns: false });
    const params = new URLSearchParams();
    params.append("url", "https://evil.example/one.jpg");
    params.append("url", "https://evil.example/two.jpg");
    const batch = await fetch(app.url + "/api/image-meta?" + params);
    assert.equal(batch.status, 200);
    const body = await batch.json();
    assert.equal(body.items.length, 2);
    assert.ok(body.items.every((item) => item.error && !item.width));
    const many = new URLSearchParams();
    for (let i = 0; i < 17; i++)
      many.append("url", "https://evil.example/" + i + ".jpg");
    const tooMany = await fetch(app.url + "/api/image-meta?" + many);
    assert.equal(tooMany.status, 400);
    assert.match((await tooMany.json()).error, /at most 16/i);
  } finally {
    await app?.close();
    await rm(dataDir, { recursive: true, force: true });
  }
});

test("local static compression, immutable headers and worker header parity", async () => {
  const assetsDir = await mkdtemp(path.join(os.tmpdir(), "mochi-assets-"));
  const dataDir = await mkdtemp(path.join(os.tmpdir(), "mochi-data-"));
  const html =
    "<!doctype html><html><head><title>Mochi</title></head><body>" +
    "Mochi reader shell ".repeat(140) +
    "</body></html>";
  const sw = "self.addEventListener('fetch', () => {});\n".repeat(40);
  const js = "export const value = 'mochi';\n".repeat(120);
  const css = ".manga-page { display: block; }\n".repeat(120);
  const webp = Buffer.from(Array.from({ length: 2048 }, (_, i) => i % 251));
  const files = {
    "/index.html": { text: html, type: "text/html; charset=utf-8" },
    "/sw.js": { text: sw, type: "text/javascript; charset=utf-8" },
    "/assets/app-abcdef12.js": {
      text: js,
      type: "text/javascript; charset=utf-8",
    },
    "/assets/style-abcdef12.css": {
      text: css,
      type: "text/css; charset=utf-8",
    },
    "/assets/cover-abcdef12.webp": { buffer: webp, type: "image/webp" },
  };
  for (const [file, entry] of Object.entries(files)) {
    const target = path.join(assetsDir, file);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, entry.buffer || entry.text);
  }
  let app;
  try {
    app = await startLocal({ dataDir, assetsDir, guardDns: false });
    const br = await rawGet(app.url, "/assets/app-abcdef12.js", {
      "Accept-Encoding": "br",
    });
    assert.equal(br.status, 200);
    assert.equal(br.headers["cache-control"], "public, max-age=31536000, immutable");
    assert.equal(br.headers["content-encoding"], "br");
    assert.equal(br.headers.vary, "Accept-Encoding");
    assert.equal(br.headers["content-length"], String(br.body.length));
    assert.equal(br.headers["content-type"], "text/javascript; charset=utf-8");
    assert.equal(brotliDecompressSync(br.body).toString("utf8"), js);
    assert.match(br.headers["content-security-policy"], /frame-ancestors 'self'/);

    const gz = await rawGet(app.url, "/assets/app-abcdef12.js", {
      "Accept-Encoding": "gzip",
    });
    assert.equal(gz.headers["content-encoding"], "gzip");
    assert.equal(gunzipSync(gz.body).toString("utf8"), js);

    const htmlResponse = await rawGet(app.url, "/");
    assert.equal(htmlResponse.headers["cache-control"], "no-cache");
    assert.equal(htmlResponse.headers["content-type"], "text/html; charset=utf-8");
    const swResponse = await rawGet(app.url, "/sw.js");
    assert.equal(swResponse.headers["cache-control"], "no-cache");
    const webpResponse = await rawGet(app.url, "/assets/cover-abcdef12.webp");
    assert.equal(
      webpResponse.headers["cache-control"],
      "public, max-age=31536000, immutable",
    );
    assert.equal(webpResponse.headers["content-type"], "image/webp");
    assert.equal(webpResponse.headers["content-encoding"], undefined);

    globalThis.__ASSETS__ = Object.fromEntries(
      Object.entries(files).map(([file, entry]) => [
        file,
        {
          body: (entry.buffer || Buffer.from(entry.text)).toString("base64"),
          type: entry.type,
        },
      ]),
    );
    const worker = (
      await import(
        pathToFileURL(path.resolve("server/index.mjs")).href +
          "?parity=" +
          Date.now()
      )
    ).default;
    const compared = [
      "content-type",
      "cache-control",
      "content-length",
      "x-content-type-options",
      "x-frame-options",
      "referrer-policy",
      "content-security-policy",
    ];
    for (const pathname of [
      "/index.html",
      "/sw.js",
      "/assets/app-abcdef12.js",
      "/assets/style-abcdef12.css",
      "/assets/cover-abcdef12.webp",
      "/read/manga/asura/qa/one",
    ]) {
      const local = await rawGet(app.url, pathname);
      const production = await worker.fetch(
        new Request("https://mochi.test" + pathname),
        {},
      );
      assert.equal(production.status, 200, pathname);
      for (const header of compared) {
        assert.equal(
          production.headers.get(header),
          local.headers[header] ?? null,
          pathname + " " + header,
        );
      }
    }
  } finally {
    delete globalThis.__ASSETS__;
    await app?.close();
    await rm(assetsDir, { recursive: true, force: true });
    await rm(dataDir, { recursive: true, force: true });
  }
});
