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
    const url = IMAGE_HOST + "transform-test.png";
    const webp = await cachedMangaImage(url, { width: 800, format: "webp" });
    assert.equal(webp.headers.get("content-type"), "image/webp");
    const webpBytes = new Uint8Array(await webp.arrayBuffer());
    assert.equal(webp.headers.get("content-length"), String(webpBytes.length));
    assert.equal(Buffer.from(webpBytes.subarray(0, 4)).toString("ascii"), "RIFF");
    assert.equal(Buffer.from(webpBytes.subarray(8, 12)).toString("ascii"), "WEBP");
    assert.equal(webp.headers.get("x-image-width"), "1");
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
