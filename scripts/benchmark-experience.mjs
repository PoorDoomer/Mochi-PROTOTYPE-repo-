import { createServer } from "node:http";
import { readFile, stat, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { chromium, expect } from "@playwright/test";
const baseline = process.env.MOCHI_BASELINE_CLIENT;
if (!baseline)
  throw Error(
    "Build commit ce4ab3e separately, then set MOCHI_BASELINE_CLIENT to its dist/client directory.",
  );
const roots = {
  before: path.resolve(baseline),
  after: path.resolve("dist/client"),
};
// Separate origins preserve absolute asset/API paths without changing either build.
const servers = [];
async function serve(root) {
  const s = createServer(async (req, res) => {
    let file = path.resolve(
      root,
      "." + new URL(req.url, "http://localhost").pathname,
    );
    if (!file.startsWith(root + path.sep)) {
      res.writeHead(404).end();
      return;
    }
    try {
      if (!(await stat(file)).isFile()) file = path.join(root, "index.html");
    } catch {
      file = path.join(root, "index.html");
    }
    try {
      res.setHeader(
        "Content-Type",
        file.endsWith(".js")
          ? "text/javascript"
          : file.endsWith(".css")
            ? "text/css"
            : file.endsWith(".html")
              ? "text/html"
              : "application/octet-stream",
      );
      res.end(await readFile(file));
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((r) => s.listen(0, "127.0.0.1", r));
  servers.push(s);
  return "http://127.0.0.1:" + s.address().port;
}
const browser = await chromium.launch(),
  samples = [];
try {
  for (const [phase, root] of Object.entries(roots)) {
    const base = await serve(root);
    for (const width of [390, 1440])
      for (let sample = 0; sample < 7; sample++) {
        const context = await browser.newContext({
            viewport: { width, height: 1000 },
            serviceWorkers: "block",
          }),
          page = await context.newPage();
        let requests = 0;
        await page.route("**/api/**", async (r) => {
          const u = new URL(r.request().url()),
            action = u.searchParams.get("action");
          if (action === "search") requests++;
          const m = {
            id: "ux:garden",
            title: "Garden story",
            kind: "manga",
            creator: "QA",
            description: "Original fixture",
            source: "MangaDex",
            mangaSource: "mangadex",
            sourceId: "garden",
            tags: [],
            cover: "",
            total: 100,
            unit: "%",
          };
          await r.fulfill({
            json: u.pathname.endsWith("/session")
              ? { user: null, adminConfigured: false }
              : u.pathname.endsWith("/forum")
                ? { threads: [] }
                : action === "search"
                  ? {
                      items: Array.from({ length: 40 }, (_, i) => ({
                        ...m,
                        id: "ux:" + i,
                        sourceId: "garden" + i,
                        title: "Garden " + i,
                      })),
                      next: null,
                    }
                  : action === "details"
                    ? { media: m }
                    : {
                        chapters: [
                          {
                            id: "one",
                            number: "1",
                            title: "Hello",
                            language: "en",
                            group: "QA",
                          },
                        ],
                        next: null,
                      },
          });
        });
        await page.goto(base + "/manga/search/garden");
        await expect(page.locator(".manga-result")).toHaveCount(40);
        await page.locator(".manga-result").nth(25).scrollIntoViewIfNeeded();
        const beforeScroll = await page.evaluate(() => scrollY);
        await page.locator(".manga-result").nth(25).click();
        await expect(page.locator(".chapter-row")).toHaveCount(1);
        const start = performance.now();
        await page.goBack();
        await expect(page.locator(".manga-result")).toHaveCount(40);
        const elapsedMs = performance.now() - start;
        await page.evaluate(
          () =>
            new Promise((r) =>
              requestAnimationFrame(() => requestAnimationFrame(r)),
            ),
        );
        samples.push({
          phase,
          width,
          sample,
          searchRequests: requests,
          returnMs: elapsedMs,
          beforeScroll,
          afterScroll: await page.evaluate(() => scrollY),
        });
        await context.close();
      }
  }
  const bundles = {};
  for (const [phase, root] of Object.entries(roots)) {
    const html = await readFile(path.join(root, "index.html"), "utf8"),
      name = html.match(/src="(\/assets\/index-[^"]+\.js)"/)[1],
      bytes = await readFile(path.join(root, name));
    bundles[phase] = {
      entrypoint: name,
      sha256: createHash("sha256").update(bytes).digest("hex"),
      bytes: bytes.length,
      gzip: gzipSync(bytes).length,
    };
  }
  const summary = [];
  for (const phase of ["before", "after"])
    for (const width of [390, 1440]) {
      const group = samples.filter(
          (s) => s.phase === phase && s.width === width,
        ),
        times = group.map((s) => s.returnMs).sort((a, b) => a - b);
      summary.push({
        phase,
        width,
        p50: times[3],
        p95: times[6],
        requests: group.map((s) => s.searchRequests),
        scrollRestored: group.filter(
          (s) => Math.abs(s.afterScroll - s.beforeScroll) <= 10,
        ).length,
      });
    }
  const result = {
    baselineCommit: "ce4ab3e",
    browser: "Chromium " + browser.version(),
    conditions:
      "7 fresh contexts per phase/width; built static clients on equivalent ephemeral HTTP servers; identical browser fixtures; service workers blocked. Return timing includes browser automation overhead; not user TTI or source latency. No other verification should run concurrently.",
    bundles,
    summary,
    samples,
  };
  await mkdir("docs/audits", { recursive: true });
  await writeFile(
    "docs/audits/experience-benchmarks.json",
    JSON.stringify(result, null, 2) + "\n",
  );
  console.log(JSON.stringify({ bundles, summary }, null, 2));
} finally {
  await browser.close();
  for (const s of servers) {
    s.closeAllConnections();
    await new Promise((r) => s.close(r));
  }
}
