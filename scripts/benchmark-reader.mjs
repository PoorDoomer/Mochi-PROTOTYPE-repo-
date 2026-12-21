import { chromium } from "playwright";
import { existsSync } from "node:fs";
import { mkdtemp, mkdir, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { startLocal } from "../server/local/index.mjs";

// Repeatable reader benchmark. Uses a synthetic 120-page chapter with mocked
// source responses and a tiny local image so timings reflect reader rendering,
// layout, decoding and navigation rather than upstream network latency.
const PAGES = 120;
const TURNS = 30;
const SAMPLES = Number(process.env.MOCHI_BENCH_SAMPLES || 4);
const base = process.env.MOCHI_BENCH_URL || "";
const BROWSER_ARGS = ["--disable-dev-shm-usage"];

let app, serverDir;
let origin = base;
if (!origin) {
  serverDir = await mkdtemp(path.join(os.tmpdir(), "mochi-reader-bench-"));
  app = await startLocal({ dataDir: serverDir, guardDns: false });
  origin = app.url;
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
const round = (value) => +value.toFixed(2);

async function newReaderPage(mode) {
  const context = await browser.newContext({
      serviceWorkers: "block",
      viewport: { width: 1280, height: 900 },
    }),
    page = await context.newPage();
  await page.addInitScript((readerMode) => {
    localStorage.setItem(
      "mochi.manga.reader",
      JSON.stringify({ mode: readerMode, direction: "rtl", fit: "height" }),
    );
    window.__readerObservers = 0;
    window.__longTasks = [];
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
  }, mode);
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
    return route.fulfill({
      json: {
        pages: Array.from({ length: PAGES }, (_, index) => ({
          url:
            "https://cdn.asurascans.com/asura-images/chapters/" +
            index +
            ".png",
          index,
          width: 800,
          height: index % 3 === 0 ? 1200 : index % 3 === 1 ? 1000 : 1400,
        })),
      },
    });
  });
  await page.route("**/api/manga/image?**", (route) =>
    route.fulfill({ path: "tests/fixtures/page.png", contentType: "image/png" }),
  );
  return { context, page };
}

async function readyImage(page, label) {
  await page.waitForFunction(
    (alt) => {
      const image = document.querySelector('img[alt="' + alt + '"]');
      return image && image.complete && image.naturalWidth > 0;
    },
    label,
    { timeout: 15000 },
  );
}

const report = {
  conditions:
    "Synthetic 120-page chapter; mocked metadata; tiny local fixture image; headless Chromium; service workers blocked. First-page time is performance.now() once page 1 is decoded. Turn time covers keyboard navigation through the new page's load and two animation frames.",
  pages: PAGES,
  samples: SAMPLES,
  environment: { node: process.version, platform: process.platform },
  vertical: [],
  paged: [],
};

try {
  report.environment.chromium = browser.version();
  for (let sample = 0; sample < SAMPLES; sample++) {
    // Vertical / long-strip window, proxy spacer jumps and scroll recovery.
    {
      const { context, page } = await newReaderPage("vertical");
      try {
        await page.goto(origin + "/read/manga/asura/qa/one");
        await readyImage(page, "Manga page 1");
        await page.waitForTimeout(120);
        const initial = await page.evaluate(() => ({
          firstPageMs: performance.now(),
          mountedPages: document.querySelectorAll("figure.manga-page").length,
          loadedImages: document.querySelectorAll(".manga-page img").length,
          spacers: document.querySelectorAll(".manga-spacer").length,
          longTasks: window.__longTasks.length,
          readerObservers: window.__readerObservers,
          scrollHeight: document.documentElement.scrollHeight,
        }));
        const jump = await page.evaluate(async () => {
          const target = document.querySelector('.manga-spacer[data-page="80"]');
          if (!target) return { error: "page 80 spacer missing" };
          const started = performance.now();
          target.scrollIntoView({ block: "start" });
          await new Promise((resolve, reject) => {
            const deadline = started + 4000;
            const check = () => {
              const title = document.querySelector(".reader-title");
              const image = document.querySelector('img[alt="Manga page 81"]');
              if (
                title?.textContent?.includes("81 / " + 120) &&
                image &&
                image.complete &&
                image.naturalWidth > 0
              )
                resolve();
              else if (performance.now() > deadline)
                reject(new Error("jump timeout"));
              else requestAnimationFrame(check);
            };
            check();
          });
          await new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(resolve)),
          );
          return {
            jumpMs: performance.now() - started,
            mountedPages: document.querySelectorAll("figure.manga-page").length,
            loadedImages: document.querySelectorAll(".manga-page img").length,
            spacers: document.querySelectorAll(".manga-spacer").length,
            readerObservers: window.__readerObservers,
          };
        });
        report.vertical.push({ sample, ...initial, jump });
      } finally {
        await context.close();
      }
    }
    // Paged mode: mounted page count and sequential turn latency.
    {
      const { context, page } = await newReaderPage("paged");
      try {
        await page.goto(origin + "/read/manga/asura/qa/one");
        await readyImage(page, "Manga page 1");
        await page.waitForTimeout(120);
        const initial = await page.evaluate(() => ({
          firstPageMs: performance.now(),
          mountedPages: document.querySelectorAll("figure.manga-page").length,
          loadedImages: document.querySelectorAll(".manga-page img").length,
          longTasks: window.__longTasks.length,
        }));
        const turns = [];
        for (let next = 2; next <= TURNS + 1; next++) {
          const ms = await page.evaluate(async (pageNumber) => {
            const started = performance.now();
            window.dispatchEvent(
              new KeyboardEvent("keydown", {
                key: "ArrowLeft",
                bubbles: true,
              }),
            );
            await new Promise((resolve, reject) => {
              const deadline = started + 5000;
              const check = () => {
                const image = document.querySelector(
                  'img[alt="Manga page ' + pageNumber + '"]',
                );
                if (image && image.complete && image.naturalWidth > 0)
                  resolve();
                else if (performance.now() > deadline)
                  reject(new Error("turn timeout at page " + pageNumber));
                else requestAnimationFrame(check);
              };
              check();
            });
            await new Promise((resolve) =>
              requestAnimationFrame(() => requestAnimationFrame(resolve)),
            );
            return performance.now() - started;
          }, next);
          turns.push(round(ms));
        }
        const sorted = [...turns].sort((a, b) => a - b);
        report.paged.push({
          sample,
          ...initial,
          turns: turns.length,
          turnP50Ms: round(percentile(sorted, 0.5)),
          turnP95Ms: round(percentile(sorted, 0.95)),
          turnMaxMs: round(sorted.at(-1)),
          mountedAfterTurns: await page.locator("figure.manga-page").count(),
          longTasksAfterTurns: await page.evaluate(
            () => window.__longTasks.length,
          ),
        });
      } finally {
        await context.close();
      }
    }
  }
  const summarize = (rows, keys) =>
    Object.fromEntries(
      keys.map((key) => {
        const values = rows
          .map((row) => row[key])
          .filter((value) => Number.isFinite(value))
          .sort((a, b) => a - b);
        return [
          key,
          {
            p50: round(percentile(values, 0.5)),
            p95: round(percentile(values, 0.95)),
          },
        ];
      }),
    );
  report.summary = {
    vertical: summarize(report.vertical, [
      "firstPageMs",
      "mountedPages",
      "loadedImages",
      "spacers",
      "longTasks",
    ]),
    verticalJump: summarize(
      report.vertical.map((row) => row.jump),
      ["jumpMs", "mountedPages", "loadedImages"],
    ),
    paged: summarize(report.paged, [
      "firstPageMs",
      "mountedPages",
      "loadedImages",
      "turnP50Ms",
      "turnP95Ms",
      "longTasksAfterTurns",
    ]),
  };
  console.log(JSON.stringify(report, null, 2));
  if (process.env.MOCHI_BENCH_WRITE === "1") {
    await mkdir("docs/audits", { recursive: true });
    await writeFile(
      "docs/audits/reader-benchmark.json",
      JSON.stringify(report, null, 2) + "\n",
    );
  }
} finally {
  await browser.close();
  if (app) await app.close();
  if (serverDir) await rm(serverDir, { recursive: true, force: true });
}
