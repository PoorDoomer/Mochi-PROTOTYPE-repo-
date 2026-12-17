import { chromium } from "playwright";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { spawn } from "node:child_process";
const baseline = process.argv[2];
if (!baseline)
  throw Error(
    "Usage: node scripts/benchmark-player-controls.mjs /path/to/baseline/dist/server/index.js",
  );
await mkdir(".player-bench/controls-baseline", { recursive: true });
await writeFile(
  ".player-bench/controls-baseline/index.js",
  await readFile(baseline),
);
const origins = ["http://127.0.0.1:8795", "http://127.0.0.1:8796"];
const workers = [
  ".player-bench/controls-baseline/index.js",
  "dist/server/index.js",
].map((file, i) =>
  spawn(process.execPath, ["scripts/dev-worker.mjs"], {
    env: {
      ...process.env,
      MOCHI_QA_WORKER: file,
      MOCHI_QA_PORT: String(8795 + i),
      MOCHI_QA_STORE: ".wrangler/control-bench-" + i,
      MOCHI_QA_OFFLINE: "1",
    },
    stdio: "ignore",
  }),
);
let browser;
try {
  for (const origin of origins) {
    let ready = false;
    for (let i = 0; i < 150; i++) {
      try {
        if ((await fetch(origin)).ok) {
          ready = true;
          break;
        }
      } catch {}
      await new Promise((r) => setTimeout(r, 200));
    }
    if (!ready) throw Error("QA worker did not start");
  }
  browser = await chromium.launch();
  const bytes = await readFile("tests/fixtures/player-generated/direct.mp4");
  const runs = [];
  for (let run = 0; run < 3; run++)
    for (const i of run % 2 ? [1, 0] : [0, 1]) {
      const context = await browser.newContext({
        serviceWorkers: "block",
        viewport: { width: 1440, height: 1000 },
      });
      await context.addInitScript(() => {
        localStorage.setItem("mochi.bundled.v2", "1");
        localStorage.setItem(
          "mochi.addons",
          JSON.stringify([
            {
              id: "qa.controls",
              name: "Controls fixture",
              version: "1",
              types: ["movie"],
              resources: ["stream"],
              catalogs: [],
              endpoint: "https://control.mochi.test/manifest.json",
              enabled: true,
            },
          ]),
        );
        localStorage.setItem(
          "mochi.library",
          JSON.stringify([
            {
              media: {
                id: "imdb:tt0000001",
                sourceId: "tt0000001",
                sourceType: "movie",
                title: "Control benchmark",
                kind: "movie",
                creator: "Mochi",
                cover: "",
                year: 2026,
                description: "Original fixture",
                tags: [],
                source: "Controls fixture",
                total: 100,
                unit: "%",
              },
              progress: 0,
              shelf: "Planned",
              favorite: false,
              addedAt: new Date().toISOString(),
            },
          ]),
        );
      });
      const page = await context.newPage();
      await page.route("**/api/addons/resource", (r) =>
        r.fulfill({
          json:
            r.request().postDataJSON().resource === "stream" && r.request().postDataJSON().endpoint === "https://control.mochi.test/manifest.json"
              ? {
                  streams: [
                    {
                      name: "Original fixture",
                      url: "https://control.mochi.test/direct.mp4",
                    },
                  ],
                }
              : { subtitles: [] },
        }),
      );
      await page.route("https://control.mochi.test/direct.mp4", (r) =>
        r.fulfill({ body: bytes, contentType: "video/mp4" }),
      );
      await page.goto(origins[i] + "/read/imdb%3Att0000001");
      await page.getByRole("button", { name: "Play", exact: true }).click();
      await page.waitForFunction(
        () => document.querySelector("video")?.readyState >= 2,
      );
      await page.locator("video").evaluate((v) => {
        const original = Object.getOwnPropertyDescriptor(
          HTMLMediaElement.prototype,
          "currentTime",
        );
        window.qaSeekRequests = 0;
        Object.defineProperty(v, "currentTime", {
          get() {
            return original.get.call(this);
          },
          set(value) {
            window.qaSeekRequests++;
            original.set.call(this, value);
          },
        });
      });
      const box = await page
        .getByLabel("Video position", { exact: true })
        .boundingBox();
      await page.mouse.move(box.x + box.width * 0.1, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width * 0.65, box.y + box.height / 2, {
        steps: 24,
      });
      await page.mouse.up();
      const seeks = await page.evaluate(() => window.qaSeekRequests);
      runs.push({
        run,
        version: i ? "after" : "before",
        requestedSeeks: seeks,
      });
      await context.close();
    }
  const result = {
    conditions:
      "Linux headless Chromium; 1440x1000; same original 40-second H.264 MP4; 24-step mouse drag from 10% to 65%; three paired runs alternating order; actual media currentTime setter calls, not HTTP requests or seek latency.",
    baselineWorker: baseline,
    runs,
  };
  console.log(JSON.stringify(result, null, 2));
  await writeFile(
    "player-controls-benchmark.json",
    JSON.stringify(result, null, 2) + "\n",
  );
} finally {
  await browser?.close();
  for (const w of workers) w.kill("SIGTERM");
}
