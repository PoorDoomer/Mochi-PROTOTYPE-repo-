import { chromium } from "playwright";
import { mkdtemp, readFile, writeFile, readdir, rm } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import { DatabaseSync } from "node:sqlite";
import { execFileSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { startLocal } from "../server/local/index.mjs";
const dir = await mkdtemp(path.join(os.tmpdir(), "mochi-bench-")),
  clip = process.env.MOCHI_BENCH_CLIP || path.join(dir, "1080p.mp4");
if (!process.env.MOCHI_BENCH_CLIP)
  execFileSync("ffmpeg", [
    "-hide_banner",
    "-loglevel",
    "error",
    "-f",
    "lavfi",
    "-i",
    "testsrc2=size=1920x1080:rate=30",
    "-t",
    "18",
    "-c:v",
    "libx264",
    "-preset",
    "ultrafast",
    "-crf",
    "28",
    "-pix_fmt",
    "yuv420p",
    "-movflags",
    "+faststart",
    "-y",
    clip,
  ]);
const bytes = await readFile(clip);
let app, browser;
const report = {
  environment: {
    node: process.version,
    platform: os.platform(),
    cpu: os.cpus()[0].model,
    cores: os.cpus().length,
    clipBytes: bytes.length,
    resolution: "1920×1080 / H.264 / 30 fps / 18 seconds",
    samples: 5,
    hardwareAcceleration: "Headless Chromium; hardware decoding not asserted",
  },
  playback: { mochi: [], native: [] },
  page: [],
  bundles: [],
  database: {},
};
try {
  app = await startLocal({ dataDir: dir, guardDns: false });
  browser = await chromium.launch({ headless: true });
  report.environment.chromium = browser.version();
  for (let i = 0; i < 5; i++) {
    const context = await browser.newContext({
        serviceWorkers: "block",
        viewport: { width: 1440, height: 1000 },
      }),
      page = await context.newPage();
    await page.addInitScript(() => {
      window.__mochiLcp = 0;
      new PerformanceObserver((list) => {
        window.__mochiLcp = list.getEntries().at(-1)?.startTime || 0;
      }).observe({ type: "largest-contentful-paint", buffered: true });
    });
    await page.goto(app.url);
    await page.locator(".spotlight").waitFor();
    await page.waitForTimeout(350);
    report.page.push(
      await page.evaluate(() => {
        const navigation = performance.getEntriesByType("navigation")[0],
          paint = performance.getEntriesByName("first-contentful-paint")[0];
        return {
          domContentLoadedMs: navigation.domContentLoadedEventEnd,
          fcpMs: paint?.startTime,
          lcpMs: window.__mochiLcp,
        };
      }),
    );
    await page.goto(app.url + "/library");
    await page.getByLabel("Import media files").setInputFiles(clip);
    await page
      .getByRole("button", {
        name: "Open " + path.basename(clip, ".mp4"),
        exact: true,
      })
      .click();
    await page.getByRole("button", { name: "Watch / find streams" }).click();
    await page.locator("video").waitFor();
    const measure = async () =>
      page.locator("video").evaluate(async (v) => {
        if (v.readyState < 1)
          await new Promise((resolve) =>
            v.addEventListener("loadedmetadata", resolve, { once: true }),
          );
        v.muted = true;
        v.currentTime = 0;
        const start = performance.now();
        const firstFrame = new Promise((resolve) =>
          v.requestVideoFrameCallback(() => resolve(performance.now() - start)),
        );
        await v.play();
        const firstFrameMs = await firstFrame;
        await new Promise((r) => setTimeout(r, 2000));
        v.pause();
        const seeks = [];
        for (const target of [5, 12, 2]) {
          const t = performance.now();
          const done = new Promise((r) =>
            v.addEventListener("seeked", () => r(performance.now() - t), {
              once: true,
            }),
          );
          v.currentTime = target;
          seeks.push(await done);
        }
        const quality = v.getVideoPlaybackQuality();
        return {
          firstFrameMs,
          seekMs: seeks,
          droppedFrames: quality.droppedVideoFrames,
          totalFrames: quality.totalVideoFrames,
        };
      });
    report.playback.mochi.push(await measure());
    await page.setContent(
      '<video muted playsinline preload="metadata" controls style="width:100%"></video>',
    );
    await page.locator("video").evaluate((v, base64) => {
      const raw = atob(base64),
        data = Uint8Array.from(raw, (c) => c.charCodeAt(0));
      v.src = URL.createObjectURL(new Blob([data], { type: "video/mp4" }));
    }, bytes.toString("base64"));
    report.playback.native.push(await measure());
    await context.close();
  }
  for (const file of await readdir("dist/client/assets"))
    if (file.endsWith(".js")) {
      const data = await readFile("dist/client/assets/" + file);
      report.bundles.push({
        file,
        bytes: data.length,
        gzipBytes: gzipSync(data).length,
      });
    }
  const db = new DatabaseSync(path.join(dir, "mochi.sqlite")),
    insert = db.prepare(
      "INSERT INTO threads(id,title,body,author_id,author,category,created_at) VALUES(?,?,?,?,?,?,?)",
    );
  db.exec("BEGIN");
  for (let i = 0; i < 10000; i++)
    insert.run(
      String(i),
      "Benchmark title " + i,
      "A representative benchmark message.",
      "benchmark",
      "Benchmark",
      "General",
      new Date(1700000000000 + i * 1000).toISOString(),
    );
  db.exec("COMMIT");
  const sql =
    "SELECT t.*, (SELECT COUNT(*) FROM votes v WHERE v.thread_id=t.id) AS votes, (SELECT COUNT(*) FROM replies r WHERE r.thread_id=t.id) AS replies FROM threads t ORDER BY t.created_at DESC LIMIT 100";
  const timings = [];
  for (let i = 0; i < 100; i++) {
    const t = performance.now();
    db.prepare(sql).all();
    timings.push(performance.now() - t);
  }
  timings.sort((a, b) => a - b);
  report.database = {
    rows: 10000,
    iterations: 100,
    medianMs: timings[50],
    p95Ms: timings[95],
    plan: db.prepare("EXPLAIN QUERY PLAN " + sql).all(),
  };
  db.close();
  const median = (values) =>
    [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
  report.summary = {
    mochiFirstFrameMedianMs: median(
      report.playback.mochi.map((s) => s.firstFrameMs),
    ),
    nativeFirstFrameMedianMs: median(
      report.playback.native.map((s) => s.firstFrameMs),
    ),
    mochiSeekMedianMs: median(report.playback.mochi.flatMap((s) => s.seekMs)),
    nativeSeekMedianMs: median(report.playback.native.flatMap((s) => s.seekMs)),
    fcpMedianMs: median(report.page.map((p) => p.fcpMs)),
    lcpMedianMs: median(report.page.map((p) => p.lcpMs)),
  };
  await writeFile(
    process.env.MOCHI_BENCH_OUTPUT || "benchmark.json",
    JSON.stringify(report, null, 2),
  );
  console.log(JSON.stringify(report.summary, null, 2));
} finally {
  await browser?.close();
  await app?.close();
  await rm(dir, { recursive: true, force: true });
}
