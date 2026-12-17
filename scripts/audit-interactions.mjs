import { chromium } from "playwright";
import AxeBuilder from "@axe-core/playwright";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
const reportPath =
  process.env.MOCHI_AUDIT_REPORT || "audit-reports/interactions.json";
await mkdir(path.dirname(reportPath), { recursive: true });

// Run against the QA Worker, not a production account. No cloud writes.
const origin = "http://127.0.0.1:8787";
const browser = await chromium.launch({ headless: true });
const results = [];
try {
  for (const width of [1440, 390])
    for (const theme of ["sakura", "matcha", "lavender", "midnight"]) {
      const context = await browser.newContext({
        viewport: { width, height: 1000 },
      });
      await context.addCookies([
        { name: "mochi-dev-user", value: "1", url: origin },
      ]);
      const page = await context.newPage();
      await page.addInitScript((theme) => {
        localStorage.setItem("mochi.preferences", JSON.stringify({ theme }));
        localStorage.setItem(
          "mochi.library",
          JSON.stringify([
            {
              media: {
                id: "audit",
                title: "An extremely long title " + "A".repeat(600),
                creator: "Author",
                kind: "book",
                cover: "",
                year: 2026,
                description: "",
                tags: [],
                source: "Local",
                total: 100,
                unit: "%",
              },
              progress: 0,
              shelf: "Planned",
              favorite: false,
              addedAt: "2026-10-11T00:00:00.000Z",
            },
          ]),
        );
      }, theme);
      await page.goto(origin + "/accounts");
      const remote = await page.evaluate(() => ({
        schemaVersion: 2,
        entries: JSON.parse(localStorage.getItem("mochi.library")).map((e) => ({
          ...e,
          progress: 25,
        })),
        preferences: JSON.parse(localStorage.getItem("mochi.preferences")),
        addons: JSON.parse(localStorage.getItem("mochi.addons") || "[]"),
        workspace: JSON.parse(localStorage.getItem("mochi.workspace")),
        exportedAt: new Date().toISOString(),
      }));
      await page.route("**/api/sync", (route) =>
        route.fulfill({ json: { version: 1, snapshot: remote } }),
      );
      await page
        .getByRole("button", { name: "Sync workspace", exact: true })
        .click();
      await page
        .getByText("Show conflicting titles (up to 20)", { exact: true })
        .click();
      await scan("sync-review", page, width, theme);
      await page.unroute("**/api/sync");
      await page.goto(origin + "/search");
      await page.route("**/api/**", async (route) => {
        if (
          ![
            "/api/search",
            "/api/manga",
            "/api/books/public",
            "/api/addons/resource",
          ].includes(new URL(route.request().url()).pathname)
        )
          return route.continue();
        // Keep requests outstanding until the tested Cancel action aborts them.
      });
      await page.getByLabel("Search all sources").fill("A journey");
      await page
        .getByRole("button", { name: "Search everywhere", exact: true })
        .click();
      await page
        .getByRole("button", { name: "Cancel search", exact: true })
        .waitFor();
      await scan("active-search", page, width, theme);
      await page
        .getByRole("button", { name: "Cancel search", exact: true })
        .click();
      await context.close();
    }
  await writeFile(reportPath, JSON.stringify(results, null, 2) + "\n");
  console.log(
    "Checked",
    results.length,
    "interaction/theme/viewport combinations",
  );
  if (results.some((r) => r.overflow || r.violations.length))
    process.exitCode = 1;
} finally {
  await browser.close();
}
async function scan(state, page, width, theme) {
  const scan = await new AxeBuilder({ page }).analyze();
  const row = {
    state,
    width,
    theme,
    overflow: await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth + 2,
    ),
    violations: scan.violations.map((v) => ({
      id: v.id,
      impact: v.impact,
      nodes: v.nodes.map((n) => ({
        target: n.target,
        summary: n.failureSummary,
      })),
    })),
  };
  results.push(row);
  if (row.overflow || row.violations.length) console.log(JSON.stringify(row));
  if (theme === "midnight")
    await page.screenshot({
      path: path.join(path.dirname(reportPath), `${state}-${width}.png`),
      fullPage: true,
    });
}
