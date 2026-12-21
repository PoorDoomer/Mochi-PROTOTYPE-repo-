import { chromium } from "playwright";
import { existsSync } from "node:fs";
import { mkdtemp, mkdir, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { deflateSync } from "node:zlib";
import { startLocal } from "../server/local/index.mjs";

// Repeatable reader benchmark with two profiles:
//   realistic (default): 240-page chapter, 1-3 MB generated JPEG pages,
//     mobile viewport, 4x CPU slowdown and throttled LTE network. When a local
//     server is started by the benchmark, images flow through the real image
//     proxy and its cache/transcoder so server improvements are measured too.
//   synthetic: the original 120-page tiny-fixture run for renderer-only A/B.
const PROFILE_NAME =
  process.env.MOCHI_BENCH_PROFILE === "synthetic" ? "synthetic" : "realistic";
const BROWSER_ARGS = ["--disable-dev-shm-usage"];
const base = process.env.MOCHI_BENCH_URL || "";

const PROFILES = {
  synthetic: {
    pages: 120,
    turns: 30,
    samples: Number(process.env.MOCHI_BENCH_SAMPLES || 4),
    viewport: { width: 1280, height: 900 },
    deviceScaleFactor: 1,
    cpuThrottle: 1,
    network: null,
    scrollSteps: 0,
    jumpPage: 80,
    settle: 120,
    imageBytes: true,
    fixtureImages: true,
  },
  realistic: {
    pages: 240,
    turns: 12,
    samples: Number(process.env.MOCHI_BENCH_SAMPLES || 2),
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    cpuThrottle: 4,
    network: {
      latency: 50,
      downloadThroughput: 4_000_000,
      uploadThroughput: 1_000_000,
      connectionType: "cellular4g",
    },
    scrollSteps: 8,
    jumpPage: 200,
    settle: 400,
    imageBytes: false,
    fixtureImages: false,
  },
};
const profile = PROFILES[PROFILE_NAME];
const PAGES = profile.pages;
const TURNS = Math.min(profile.turns, PAGES - 1);
const SAMPLES = profile.samples;

let app, serverDir;
let origin = base;
if (!origin) {
  serverDir = await mkdtemp(path.join(os.tmpdir(), "mochi-reader-bench-"));
  app = await startLocal({ dataDir: serverDir, guardDns: false });
  origin = app.url;
}

// A realistic page: noisy enough to encode to 1-3 MB, with varying aspect
// ratios so spacer estimates and layout shift are exercised.
const VARIANT_SPECS = [
  { width: 1000, height: 1600, quality: 90 },
  { width: 1400, height: 2000, quality: 88 },
  { width: 1600, height: 2100, quality: 85 },
];

function seededBytes(width, height, seed) {
  const bytes = new Uint8Array(width * height * 3);
  let state = seed >>> 0 || 1;
  for (let i = 0; i < bytes.length; i++) {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    bytes[i] = (state >>> 24) & 255;
  }
  return bytes;
}

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) {
    crc ^= buffer[i];
    for (let bit = 0; bit < 8; bit++)
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "ascii");
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

function noisyPng(width, height, seed) {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  const noise = seededBytes(width, height, seed);
  for (let y = 0; y < height; y++) {
    noise.copy(raw, y * (width * 3 + 1) + 1, y * width * 3, (y + 1) * width * 3);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", header),
    pngChunk("IDAT", deflateSync(raw, { level: 1 })),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

async function makeVariants() {
  const variants = [];
  let sharp;
  if (!profile.fixtureImages) {
    try {
      sharp = (await import("sharp")).default;
    } catch {}
  }
  for (let i = 0; i < VARIANT_SPECS.length; i++) {
    const spec = VARIANT_SPECS[i];
    if (profile.fixtureImages) {
      variants.push({
        width: 800,
        height: [1200, 1000, 1400][i],
        type: "image/png",
        bytes: null,
      });
      continue;
    }
    if (sharp) {
      const raw = seededBytes(spec.width, spec.height, spec.width * spec.height + i);
      const bytes = await sharp(raw, {
        raw: { width: spec.width, height: spec.height, channels: 3 },
      })
        .jpeg({ quality: spec.quality })
        .toBuffer();
      variants.push({
        width: spec.width,
        height: spec.height,
        type: "image/jpeg",
        bytes,
      });
    } else {
      // Graceful fallback when sharp is unavailable: a ~2 MB noisy PNG.
      const width = 900;
      const height = 1350;
      variants.push({
        width,
        height,
        type: "image/png",
        bytes: noisyPng(width, height, 1234 + i),
      });
    }
  }
  return variants;
}
const IMAGE_VARIANTS = await makeVariants();

const CHAPTER_ID = app && !profile.fixtureImages ? "qa/1" : "one";
const READER_PATH =
  "/read/manga/asura/qa/" + encodeURIComponent(CHAPTER_ID);
const POSITION_KEY = "manga:asura:" + CHAPTER_ID + ":position";
let activeSample = 0;

function encodeAstro(value) {
  if (Array.isArray(value)) return [1, value.map(encodeAstro)];
  if (value && typeof value === "object")
    return [0, Object.fromEntries(Object.entries(value).map(([k, v]) => [k, encodeAstro(v)]))];
  return [0, value];
}
function astroDocument(props) {
  const encoded = Object.fromEntries(
    Object.entries(props).map(([k, v]) => [k, encodeAstro(v)]),
  );
  return (
    '<astro-island props="' +
    JSON.stringify(encoded).replaceAll('"', "&quot;") +
    '"></astro-island>'
  );
}
function asuraMetadata(url) {
  const parsed = new URL(url);
  if (parsed.hostname !== "asurascans.com") return null;
  if (parsed.pathname === "/comics/qa") {
    return new Response(
      astroDocument({
        description: {
          title: "QA",
          coverUrl: "",
          author: "QA",
          description: "Benchmark title",
          genres: ["Manhwa"],
        },
        chapters: [
          {
            number: 1,
            title: "",
            is_locked: false,
            is_premium: false,
            early_access_until: null,
          },
        ],
      }),
      { headers: { "Content-Type": "text/html; charset=utf-8" } },
    );
  }
  if (parsed.pathname === "/comics/qa/chapter/1") {
    return new Response(
      astroDocument({
        pages: Array.from({ length: PAGES }, (_, index) => ({
          url:
            "https://cdn.asurascans.com/asura-images/chapters/s" +
            activeSample +
            "-" +
            index +
            ".jpg",
        })),
      }),
      { headers: { "Content-Type": "text/html; charset=utf-8" } },
    );
  }
  return null;
}

function fakeUpstream(url) {
  if (!profile.fixtureImages) {
    const metadata = asuraMetadata(url);
    if (metadata) return metadata;
    const match = /\/asura-images\/chapters\/s\d+-(\d+)\.jpe?g$/.exec(
      new URL(url).pathname,
    );
    if (match) {
      const variant = IMAGE_VARIANTS[Number(match[1]) % IMAGE_VARIANTS.length];
      return new Response(variant.bytes, {
        headers: {
          "Content-Type": variant.type,
          "Content-Length": String(variant.bytes.byteLength),
          "Cache-Control": "public, max-age=300",
        },
      });
    }
  }
  return null;
}

// Intercept only the synthetic upstream source and image hosts inside this
// Node process so browser requests still exercise the real local API, image
// proxy, transcoder and browser HTTP cache end to end.
const realFetch = globalThis.fetch;
let upstreamFetches = 0;
let upstreamImageFetches = 0;
let upstreamMetadataFetches = 0;
if (app && !profile.fixtureImages) {
  globalThis.fetch = async (input, init) => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input?.url;
    const fake = url ? fakeUpstream(url) : null;
    if (fake) {
      upstreamFetches++;
      if (url.includes("cdn.asurascans.com/asura-images/"))
        upstreamImageFetches++;
      else upstreamMetadataFetches++;
      return fake;
    }
    return realFetch(input, init);
  };
}

// Fall back to an already-installed Chromium build when the Playwright
// package's pinned revision has not been downloaded on this machine.
async function launchBrowser() {
  try {
    return await chromium.launch({ headless: true, args: BROWSER_ARGS });
  } catch (error) {
    const roots = [
      process.env.PLAYWRIGHT_BROWSERS_PATH,
      process.env.LOCALAPPDATA &&
        path.join(process.env.LOCALAPPDATA, "ms-playwright"),
      path.join(os.homedir(), ".cache", "ms-playwright"),
    ].filter(Boolean);
    for (const root of roots) {
      let names = [];
      try {
        names = await readdir(root);
      } catch {
        continue;
      }
      const candidates = [
        ...names
          .filter((name) => name.startsWith("chromium_headless_shell-"))
          .sort()
          .reverse()
          .flatMap((name) => [
            path.join(
              root,
              name,
              "chrome-headless-shell-win64",
              "chrome-headless-shell.exe",
            ),
            path.join(
              root,
              name,
              "chrome-headless-shell-linux64",
              "chrome-headless-shell",
            ),
          ]),
        ...names
          .filter((name) => /^chromium-\d+$/.test(name))
          .sort()
          .reverse()
          .flatMap((name) => [
            path.join(root, name, "chrome-win64", "chrome.exe"),
            path.join(root, name, "chrome-linux", "chrome"),
          ]),
      ];
      const executablePath = candidates.find((candidate) =>
        existsSync(candidate),
      );
      if (executablePath)
        return await chromium.launch({
          headless: true,
          args: BROWSER_ARGS,
          executablePath,
        });
    }
    throw error;
  }
}

const browser = await launchBrowser();
const percentile = (sorted, p) =>
  sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
const round = (value, digits = 2) =>
  Number.isFinite(value) ? +value.toFixed(digits) : value;

async function newContext() {
  return browser.newContext({
    serviceWorkers: "block",
    viewport: profile.viewport,
    deviceScaleFactor: profile.deviceScaleFactor,
  });
}

async function newReaderPage(context, mode) {
  const page = await context.newPage();
  if (process.env.MOCHI_BENCH_DEBUG) {
    page.on("console", (message) =>
      console.error("[browser]", message.type(), message.text()),
    );
    page.on("pageerror", (error) => console.error("[pageerror]", error.message));
    page.on("requestfailed", (request) =>
      console.error("[requestfailed]", request.url(), request.failure()?.errorText),
    );
    page.on("response", (response) => {
      if (response.url().includes("/api/"))
        console.error("[response]", response.status(), response.url());
    });
  }
  if (app) {
    const cdp = await context.newCDPSession(page);
    if (profile.cpuThrottle > 1)
      await cdp.send("Emulation.setCPUThrottlingRate", {
        rate: profile.cpuThrottle,
      });
    if (profile.network) {
      await cdp.send("Network.enable");
      await cdp.send("Network.emulateNetworkConditions", {
        offline: false,
        ...profile.network,
      });
    }
  }
  await page.addInitScript((readerMode) => {
    localStorage.setItem(
      "mochi.manga.reader",
      JSON.stringify({ mode: readerMode, direction: "rtl", fit: "height" }),
    );
    window.__readerObservers = 0;
    window.__longTasks = [];
    window.__metrics = { cls: 0, lcpMs: 0, lcpElement: "" };
    const Original = window.IntersectionObserver;
    window.IntersectionObserver = class extends Original {
      constructor(callback, options) {
        super(callback, options);
        if (options?.rootMargin === "-15% 0px -60% 0px")
          window.__readerObservers++;
      }
    };
    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries())
          window.__longTasks.push(entry.duration);
      }).observe({ entryTypes: ["longtask"] });
    } catch {}
    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (entry.hadRecentInput) continue;
          window.__metrics.cls += entry.value;
        }
      }).observe({ type: "layout-shift", buffered: true });
    } catch {}
    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          window.__metrics.lcpMs = entry.startTime;
          const element = entry.element;
          window.__metrics.lcpElement = element
            ? element.tagName.toLowerCase() +
              (element.getAttribute("alt")
                ? '[alt="' + element.getAttribute("alt") + '"]'
                : "")
            : entry.url || "";
        }
      }).observe({ type: "largest-contentful-paint", buffered: true });
    } catch {}
  }, mode);
  // The realistic local-server profile avoids Playwright route interception
  // entirely (it disables the browser HTTP cache per page); metadata and
  // images come from the real worker with upstream fetches stubbed in Node.
  if (!app || profile.fixtureImages) {
    await page.route("**/api/manga?**", (route) => {
      const params = new URL(route.request().url()).searchParams;
      const action = params.get("action");
      if (action === "details")
        return route.fulfill({
          json: {
            media: {
              id: "asura:qa",
              sourceId: "qa",
              mangaSource: "asura",
              title: "QA",
              kind: "manga",
              creator: "QA",
              source: "Asura",
              cover: "",
              year: 2026,
              description: "",
              tags: [],
              total: 100,
              unit: "%",
            },
          },
        });
      if (action === "chapters")
        return route.fulfill({
          json: {
            chapters: [
              {
                id: "one",
                number: "1",
                title: "",
                language: "en",
                group: "QA",
              },
            ],
            next: null,
          },
        });
      const sample = page.__sample ?? 0;
      return route.fulfill({
        json: {
          pages: Array.from({ length: PAGES }, (_, index) => ({
            url: profile.fixtureImages
              ? "https://cdn.asurascans.com/asura-images/chapters/" +
                index +
                ".png"
              : "https://cdn.asurascans.com/asura-images/chapters/s" +
                sample +
                "-" +
                index +
                ".jpg",
            index,
            // Real sources usually omit dimensions; synthetic keeps them.
            ...(profile.fixtureImages
              ? {
                  width: 800,
                  height:
                    index % 3 === 0 ? 1200 : index % 3 === 1 ? 1000 : 1400,
                }
              : {}),
          })),
        },
      });
    });
    await page.route("**/api/manga/image?**", (route) =>
      route.fulfill({
        path: "tests/fixtures/page.png",
        contentType: "image/png",
      }),
    );
    await page.route("**/api/image-meta?**", (route) => {
      const url = new URL(route.request().url()).searchParams.get("url") || "";
      const match = /-(\d+)\.(?:jpe?g|png)$/.exec(url);
      const variant =
        IMAGE_VARIANTS[Number(match?.[1] || 0) % IMAGE_VARIANTS.length];
      return route.fulfill({
        json: {
          width: variant.width,
          height: variant.height,
          type: variant.type,
        },
      });
    });
  }
  return { page, cdp: null };
}

async function readyImage(page, label, timeout = 30000) {
  await page.waitForFunction(
    (alt) => {
      const image = document.querySelector('img[alt="' + alt + '"]');
      return image && image.complete && image.naturalWidth > 0;
    },
    label,
    { timeout },
  );
  return page.evaluate(async (alt) => {
    const image = document.querySelector('img[alt="' + alt + '"]');
    const started = performance.now();
    try {
      await image.decode();
    } catch {}
    return performance.now() - started;
  }, label);
}

async function byteMetrics(page) {
  return page.evaluate(() => {
    const images = performance
      .getEntriesByType("resource")
      .filter((entry) => entry.name.includes("/api/manga/image"));
    return {
      imageRequests: images.length,
      imageTransferBytes: images.reduce(
        (sum, entry) => sum + (entry.transferSize || 0),
        0,
      ),
      imageEncodedBytes: images.reduce(
        (sum, entry) => sum + (entry.encodedBodySize || 0),
        0,
      ),
    };
  });
}

async function snapshot(page) {
  return page.evaluate(() => {
    const longTasks = window.__longTasks || [];
    const position = window.scrollY;
    return {
      mountedPages: document.querySelectorAll("figure.manga-page").length,
      loadedImages: document.querySelectorAll(".manga-page img").length,
      spacers: document.querySelectorAll(".manga-spacer").length,
      readerObservers: window.__readerObservers,
      scrollHeight: document.documentElement.scrollHeight,
      scrollY: Math.round(position),
      cls: window.__metrics.cls,
      lcpMs: window.__metrics.lcpMs,
      lcpElement: window.__metrics.lcpElement,
      longTaskCount: longTasks.length,
      longTaskMs: longTasks.reduce((sum, value) => sum + value, 0),
    };
  });
}

async function startFrames(page) {
  await page.evaluate(() => {
    const state = {
      frames: [],
      start: performance.now(),
      last: performance.now(),
      longFrames: 0,
      stopped: false,
      raf: 0,
    };
    const tick = (now) => {
      const delta = now - state.last;
      state.last = now;
      if (delta > 0) state.frames.push(delta);
      if (delta > 50) state.longFrames++;
      if (!state.stopped) state.raf = requestAnimationFrame(tick);
    };
    state.raf = requestAnimationFrame(tick);
    window.__frameState = state;
  });
}

async function stopFrames(page) {
  return page.evaluate(() => {
    const state = window.__frameState;
    if (!state) return null;
    state.stopped = true;
    cancelAnimationFrame(state.raf);
    const durationMs = performance.now() - state.start;
    const frames = state.frames.slice();
    const sorted = frames.slice().sort((a, b) => a - b);
    const p95 =
      sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] ||
      0;
    return {
      frames: frames.length,
      durationMs,
      fps: durationMs > 0 ? (frames.length * 1000) / durationMs : 0,
      p95FrameMs: p95,
      maxFrameMs: sorted.at(-1) || 0,
      longFrames: state.longFrames,
    };
  });
}

const roundedFrames = (frames) =>
  frames && {
    frames: frames.frames,
    durationMs: round(frames.durationMs),
    fps: round(frames.fps),
    p95FrameMs: round(frames.p95FrameMs),
    maxFrameMs: round(frames.maxFrameMs),
    longFrames: frames.longFrames,
  };

async function scrollThrough(page, steps) {
  return page.evaluate(async (count) => {
    const started = performance.now();
    for (let i = 0; i < count; i++) {
      window.scrollBy(0, innerHeight * 0.85);
      await new Promise((resolve) => setTimeout(resolve, 260));
    }
    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(resolve)),
    );
    return {
      scrollMs: performance.now() - started,
      scrollY: Math.round(window.scrollY),
    };
  }, steps);
}

async function jumpTo(page, target) {
  return page.evaluate(async (pageIndex) => {
    const slider = document.querySelector(
      'input[aria-label="Go to manga page"]',
    );
    if (!slider) return { error: "page slider missing" };
    const titleExpected = " " + (pageIndex + 1) + " / ";
    const alt = "Manga page " + (pageIndex + 1);
    const started = performance.now();
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set;
    setter?.call(slider, String(pageIndex + 1));
    slider.dispatchEvent(new Event("input", { bubbles: true }));
    slider.dispatchEvent(new Event("change", { bubbles: true }));
    let decodeMs = 0;
    await new Promise((resolve, reject) => {
      const deadline = started + 30000;
      const check = () => {
        const title = document.querySelector(".reader-title");
        const image = document.querySelector('img[alt="' + alt + '"]');
        if (
          title?.textContent?.includes(titleExpected) &&
          image &&
          image.complete &&
          image.naturalWidth > 0
        ) {
          const decodeStart = performance.now();
          Promise.resolve(image.decode())
            .catch(() => {})
            .then(() => {
              decodeMs = performance.now() - decodeStart;
              resolve();
            });
        } else if (performance.now() > deadline)
          reject(new Error("jump timeout to page " + (pageIndex + 1)));
        else requestAnimationFrame(check);
      };
      check();
    });
    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(resolve)),
    );
    return {
      jumpMs: performance.now() - started,
      decodeMs,
      title: document.querySelector(".reader-title")?.textContent || "",
      mountedPages: document.querySelectorAll("figure.manga-page").length,
      loadedImages: document.querySelectorAll(".manga-page img").length,
      spacers: document.querySelectorAll(".manga-spacer").length,
      readerObservers: window.__readerObservers,
    };
  }, target);
}

async function verticalScenario(context, sample, warm = false) {
  const { page } = await newReaderPage(context, "vertical");
  page.__sample = sample;
  activeSample = sample;
  try {
    if (warm)
      await page.addInitScript((key) => {
        try {
          localStorage.removeItem(key);
        } catch {}
      }, POSITION_KEY);
    await page.goto(origin + READER_PATH);
    const firstDecodeMs = await readyImage(page, "Manga page 1");
    const firstPageMs = await page.evaluate(() => performance.now());
    await page.waitForTimeout(profile.settle);
    const initial = await snapshot(page);
    const bytesInitial = await byteMetrics(page);
    let afterScroll = null;
    let scroll = null;
    let frames = null;
    if (!warm && profile.scrollSteps > 0) {
      await startFrames(page);
      scroll = await scrollThrough(page, profile.scrollSteps);
      await page.waitForTimeout(profile.settle);
      frames = roundedFrames(await stopFrames(page));
      afterScroll = { ...(await snapshot(page)), ...(await byteMetrics(page)) };
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(150);
    }
    const jump = await jumpTo(page, profile.jumpPage);
    await page.waitForTimeout(profile.settle);
    const final = await snapshot(page);
    const bytes = await byteMetrics(page);
    return {
      firstPageMs: round(firstPageMs),
      firstDecodeMs: round(firstDecodeMs),
      cls: round(initial.cls, 4),
      lcpMs: round(initial.lcpMs),
      lcpElement: initial.lcpElement,
      longTaskCount: initial.longTaskCount,
      longTaskMs: round(initial.longTaskMs),
      mountedPages: initial.mountedPages,
      loadedImages: initial.loadedImages,
      spacers: initial.spacers,
      scrollHeight: initial.scrollHeight,
      imageRequestsInitial: bytesInitial.imageRequests,
      imageTransferBytesInitial: bytesInitial.imageTransferBytes,
      imageEncodedBytesInitial: bytesInitial.imageEncodedBytes,
      scroll: scroll
        ? {
            scrollMs: round(scroll.scrollMs),
            scrollY: scroll.scrollY,
            ...afterScroll,
          }
        : null,
      frames,
      jump: {
        ...jump,
        jumpMs: round(jump.jumpMs),
        decodeMs: round(jump.decodeMs),
      },
      finalCls: round(final.cls, 4),
      finalLcpMs: round(final.lcpMs),
      finalLongTaskCount: final.longTaskCount,
      finalLongTaskMs: round(final.longTaskMs),
      imageRequests: bytes.imageRequests,
      imageTransferBytes: bytes.imageTransferBytes,
      imageEncodedBytes: bytes.imageEncodedBytes,
    };
  } finally {
    await page.close();
  }
}

async function pagedScenario(context, sample, warm = false) {
  const { page } = await newReaderPage(context, "paged");
  page.__sample = sample;
  activeSample = sample;
  try {
    if (warm)
      await page.addInitScript((key) => {
        try {
          localStorage.removeItem(key);
        } catch {}
      }, POSITION_KEY);
    await page.goto(origin + READER_PATH);
    const firstDecodeMs = await readyImage(page, "Manga page 1");
    const firstPageMs = await page.evaluate(() => performance.now());
    await page.waitForTimeout(profile.settle);
    const initial = await snapshot(page);
    await startFrames(page);
    const turns = [];
    const decodes = [];
    for (let next = 2; next <= TURNS + 1; next++) {
      const turn = await page.evaluate(async (pageNumber) => {
        const started = performance.now();
        window.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "ArrowLeft",
            bubbles: true,
          }),
        );
        const alt = "Manga page " + pageNumber;
        let decodeMs = 0;
        await new Promise((resolve, reject) => {
          const deadline = started + 30000;
          const check = () => {
            const image = document.querySelector('img[alt="' + alt + '"]');
            if (image && image.complete && image.naturalWidth > 0) {
              const decodeStart = performance.now();
              Promise.resolve(image.decode())
                .catch(() => {})
                .then(() => {
                  decodeMs = performance.now() - decodeStart;
                  resolve();
                });
            } else if (performance.now() > deadline)
              reject(new Error("turn timeout at page " + pageNumber));
            else requestAnimationFrame(check);
          };
          check();
        });
        await new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        );
        return { ms: performance.now() - started, decodeMs };
      }, next);
      turns.push(round(turn.ms));
      decodes.push(round(turn.decodeMs));
    }
    const frames = roundedFrames(await stopFrames(page));
    await page.waitForTimeout(profile.settle);
    const final = await snapshot(page);
    const bytes = await byteMetrics(page);
    const sorted = [...turns].sort((a, b) => a - b);
    const sortedDecodes = [...decodes].sort((a, b) => a - b);
    return {
      firstPageMs: round(firstPageMs),
      firstDecodeMs: round(firstDecodeMs),
      cls: round(initial.cls, 4),
      lcpMs: round(initial.lcpMs),
      lcpElement: initial.lcpElement,
      longTaskCount: initial.longTaskCount,
      longTaskMs: round(initial.longTaskMs),
      mountedPages: initial.mountedPages,
      loadedImages: initial.loadedImages,
      turns: turns.length,
      turnP50Ms: round(percentile(sorted, 0.5)),
      turnP95Ms: round(percentile(sorted, 0.95)),
      turnMaxMs: round(sorted.at(-1)),
      turnDecodeP50Ms: round(percentile(sortedDecodes, 0.5)),
      frames,
      mountedAfterTurns: final.mountedPages,
      longTasksAfterTurns: final.longTaskCount,
      longTaskMsAfterTurns: round(final.longTaskMs),
      clsAfterTurns: round(final.cls, 4),
      lcpMsAfterTurns: round(final.lcpMs),
      imageRequests: bytes.imageRequests,
      imageTransferBytes: bytes.imageTransferBytes,
      imageEncodedBytes: bytes.imageEncodedBytes,
    };
  } finally {
    await page.close();
  }
}

const report = {
  profile: PROFILE_NAME,
  conditions:
    PROFILE_NAME === "synthetic"
      ? "Synthetic 120-page chapter; mocked metadata; tiny local fixture image; desktop headless Chromium; service workers blocked."
      : "Realistic 240-page chapter; 1-3 MB generated JPEG pages with varying aspect ratios; no source width/height metadata; mobile 390x844 @2x; 4x CPU slowdown; 4 MB/s, 50 ms latency network; metadata, image proxy, transcoder and browser HTTP cache run end to end against a local server with stubbed upstream fetches; service workers blocked.",
  pages: PAGES,
  turns: TURNS,
  samples: SAMPLES,
  environment: { node: process.version, platform: process.platform },
  imageFixtures: IMAGE_VARIANTS.map((variant, index) => ({
    index,
    width: variant.width,
    height: variant.height,
    type: variant.type,
    bytes: variant.bytes ? variant.bytes.byteLength : 68,
  })),
  upstreamFetches: 0,
  upstreamImageFetches: 0,
  upstreamMetadataFetches: 0,
  vertical: [],
  paged: [],
};

try {
  report.environment.chromium = browser.version();
  for (let sample = 0; sample < SAMPLES; sample++) {
    // Vertical / long-strip: cold load, scroll, spacer jump, then warm reload.
    {
      const context = await newContext();
      try {
        const cold = await verticalScenario(context, sample, false);
        const warm = await verticalScenario(context, sample, true);
        report.vertical.push({ sample, cold, warm });
      } finally {
        await context.close();
      }
    }
    // Paged mode: cold sequential turns, then warm sequential turns.
    {
      const context = await newContext();
      try {
        const cold = await pagedScenario(context, sample, false);
        const warm = await pagedScenario(context, sample, true);
        report.paged.push({ sample, cold, warm });
      } finally {
        await context.close();
      }
    }
  }
  const pathValue = (row, key) =>
    key.split(".").reduce((value, part) => value?.[part], row);
  const summarize = (rows, keys) =>
    Object.fromEntries(
      keys.map((key) => {
        const values = rows
          .map((row) => pathValue(row, key))
          .filter((value) => Number.isFinite(value))
          .sort((a, b) => a - b);
        return [
          key,
          {
            p50: values.length ? round(percentile(values, 0.5)) : null,
            p95: values.length ? round(percentile(values, 0.95)) : null,
          },
        ];
      }),
    );
  const verticalKeys = [
    "firstPageMs",
    "firstDecodeMs",
    "cls",
    "lcpMs",
    "mountedPages",
    "loadedImages",
    "spacers",
    "longTaskCount",
    "scroll.cls",
    "frames.fps",
    "frames.p95FrameMs",
    "frames.longFrames",
    "jump.jumpMs",
    "jump.decodeMs",
    "finalCls",
    "imageRequests",
    "imageTransferBytes",
  ];
  const pagedKeys = [
    "firstPageMs",
    "firstDecodeMs",
    "cls",
    "lcpMs",
    "turnP50Ms",
    "turnP95Ms",
    "turnDecodeP50Ms",
    "frames.fps",
    "frames.p95FrameMs",
    "frames.longFrames",
    "mountedPages",
    "longTasksAfterTurns",
    "clsAfterTurns",
    "imageRequests",
    "imageTransferBytes",
  ];
  report.upstreamFetches = upstreamFetches;
  report.upstreamImageFetches = upstreamImageFetches;
  report.upstreamMetadataFetches = upstreamMetadataFetches;
  report.summary = {
    vertical: {
      cold: summarize(
        report.vertical.map((row) => row.cold),
        verticalKeys,
      ),
      warm: summarize(
        report.vertical.map((row) => row.warm),
        verticalKeys,
      ),
    },
    paged: {
      cold: summarize(
        report.paged.map((row) => row.cold),
        pagedKeys,
      ),
      warm: summarize(
        report.paged.map((row) => row.warm),
        pagedKeys,
      ),
    },
  };
  // Permanent benchmark gate: generous ceilings catch regressions in window
  // bounds, prefetch explosion, layout drift or latency without flaking on
  // modest CI speed differences.
  const thresholds = {
    maxFirstPageMs: 12000,
    maxTurnP95Ms: 6000,
    maxJumpMs: 15000,
    maxVerticalMounted: 9,
    maxPagedMounted: 2,
    maxScrollCls: 0.35,
    maxFinalCls: 0.35,
    maxPagedClsAfterTurns: 0.02,
    minFps: 10,
    maxVerticalImageRequests: 90,
    maxPagedImageRequests: 70,
    maxLongTasksAfterTurns: 40,
  };
  const benchmarkViolations = [];
  const gateCheck = (condition, message) => {
    if (!condition) benchmarkViolations.push(message);
  };
  report.vertical.forEach((sampleRow, index) => {
    for (const phase of ["cold", "warm"]) {
      const row = sampleRow[phase];
      if (!row) continue;
      const label = `vertical[${index}].${phase}`;
      gateCheck(
        row.firstPageMs <= thresholds.maxFirstPageMs,
        `${label}: firstPageMs ${row.firstPageMs} > ${thresholds.maxFirstPageMs}`,
      );
      gateCheck(
        row.mountedPages <= thresholds.maxVerticalMounted,
        `${label}: mountedPages ${row.mountedPages} > ${thresholds.maxVerticalMounted}`,
      );
      gateCheck(
        row.loadedImages <= thresholds.maxVerticalMounted,
        `${label}: loadedImages ${row.loadedImages} > ${thresholds.maxVerticalMounted}`,
      );
      gateCheck(
        !(row.scroll?.cls > thresholds.maxScrollCls),
        `${label}: scroll cls ${row.scroll?.cls} > ${thresholds.maxScrollCls}`,
      );
      gateCheck(
        !(row.finalCls > thresholds.maxFinalCls),
        `${label}: finalCls ${row.finalCls} > ${thresholds.maxFinalCls}`,
      );
      gateCheck(
        !(row.jump?.jumpMs > thresholds.maxJumpMs),
        `${label}: jumpMs ${row.jump?.jumpMs} > ${thresholds.maxJumpMs}`,
      );
      gateCheck(
        !(row.frames && row.frames.fps < thresholds.minFps),
        `${label}: fps ${row.frames?.fps} < ${thresholds.minFps}`,
      );
      gateCheck(
        !(row.imageRequests > thresholds.maxVerticalImageRequests),
        `${label}: imageRequests ${row.imageRequests} > ${thresholds.maxVerticalImageRequests}`,
      );
    }
  });
  report.paged.forEach((sampleRow, index) => {
    for (const phase of ["cold", "warm"]) {
      const row = sampleRow[phase];
      if (!row) continue;
      const label = `paged[${index}].${phase}`;
      gateCheck(
        row.firstPageMs <= thresholds.maxFirstPageMs,
        `${label}: firstPageMs ${row.firstPageMs} > ${thresholds.maxFirstPageMs}`,
      );
      gateCheck(
        row.turnP95Ms <= thresholds.maxTurnP95Ms,
        `${label}: turnP95Ms ${row.turnP95Ms} > ${thresholds.maxTurnP95Ms}`,
      );
      gateCheck(
        row.mountedPages <= thresholds.maxPagedMounted,
        `${label}: mountedPages ${row.mountedPages} > ${thresholds.maxPagedMounted}`,
      );
      gateCheck(
        !(row.cls > thresholds.maxFinalCls),
        `${label}: cls ${row.cls} > ${thresholds.maxFinalCls}`,
      );
      gateCheck(
        !(row.clsAfterTurns > thresholds.maxPagedClsAfterTurns),
        `${label}: clsAfterTurns ${row.clsAfterTurns} > ${thresholds.maxPagedClsAfterTurns}`,
      );
      gateCheck(
        !(row.frames && row.frames.fps < thresholds.minFps),
        `${label}: fps ${row.frames?.fps} < ${thresholds.minFps}`,
      );
      gateCheck(
        !(row.longTasksAfterTurns > thresholds.maxLongTasksAfterTurns),
        `${label}: longTasksAfterTurns ${row.longTasksAfterTurns} > ${thresholds.maxLongTasksAfterTurns}`,
      );
      gateCheck(
        !(row.imageRequests > thresholds.maxPagedImageRequests),
        `${label}: imageRequests ${row.imageRequests} > ${thresholds.maxPagedImageRequests}`,
      );
    }
  });
  report.gate = {
    thresholds,
    passed: benchmarkViolations.length === 0,
    violations: benchmarkViolations.slice(0, 24),
  };
  console.log(JSON.stringify(report, null, 2));
  if (process.env.MOCHI_BENCH_WRITE === "1") {
    await mkdir("docs/audits", { recursive: true });
    const output =
      process.env.MOCHI_BENCH_OUT || "docs/audits/reader-benchmark.json";
    await writeFile(output, JSON.stringify(report, null, 2) + "\n");
  }
  if (process.env.MOCHI_BENCH_GATE === "1" && !report.gate.passed) {
    console.error(
      "Reader benchmark gate failed:\n" + report.gate.violations.join("\n"),
    );
    process.exitCode = 1;
  }
} finally {
  await browser.close();
  if (app) await app.close();
  if (serverDir) await rm(serverDir, { recursive: true, force: true });
  globalThis.fetch = realFetch;
}
