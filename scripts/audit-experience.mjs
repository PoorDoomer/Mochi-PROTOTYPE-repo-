import { chromium } from "playwright";
import AxeBuilder from "@axe-core/playwright";
import { mkdir, writeFile } from "node:fs/promises";
const base = process.env.MOCHI_AUDIT_URL || "http://127.0.0.1:8787";
await mkdir("audit-reports/experience", { recursive: true });
const browser = await chromium.launch(),
  results = [];
const routes = [
  "/",
  "/explore",
  "/manga",
  "/library",
  "/search",
  "/sources",
  "/community",
  "/downloads",
  "/statistics",
  "/appearance",
  "/accounts",
  "/workbench",
  "/admin",
  "/guide",
  "/developers",
  "/local-auth",
  "/read/missing",
  "/not-found",
];
try {
  for (const width of [320, 390, 768, 1440, 1920]) {
    const context = await browser.newContext({
        viewport: { width, height: 1000 },
        serviceWorkers: "block",
      }),
      page = await context.newPage();
    for (const route of routes) {
      await page.goto(base + route);
      await page.locator("#main-content").waitFor();
      await page.waitForFunction(
        () => !document.querySelector(".loading-garden"),
      );
      await page.evaluate(() => document.fonts.ready);
      const scan = await new AxeBuilder({ page }).analyze(),
        overflow = await page.evaluate(
          () => document.documentElement.scrollWidth > innerWidth + 2,
        );
      results.push({
        width,
        route,
        theme: "sakura",
        overflow,
        violations: scan.violations.map((v) => ({
          id: v.id,
          impact: v.impact,
          nodes: v.nodes.map((n) => ({
            target: n.target,
            summary: n.failureSummary,
          })),
        })),
      });
      if (overflow || scan.violations.length)
        console.log(JSON.stringify(results.at(-1)));
      if (
        [320, 1440].includes(width) &&
        ["/", "/manga", "/library", "/appearance", "/guide"].includes(route)
      )
        await page.screenshot({
          path:
            "audit-reports/experience/" +
            route.slice(1).replaceAll("/", "-") +
            "-" +
            width +
            ".png",
          fullPage: true,
        });
    }
    // The chapter and settings states use original deterministic image fixtures;
    // external availability is covered separately by @live source stories.
    await page.route("**/api/manga?**", async (r) => {
      const u = new URL(r.request().url()),
        action = u.searchParams.get("action");
      await r.fulfill({
        json:
          action === "details"
            ? {
                media: {
                  id: "ux:garden",
                  title:
                    "The little garden — a long title to test a quiet reading corner",
                  kind: "manga",
                  creator: "QA",
                  description: "Original test story",
                  source: "MangaDex",
                  mangaSource: "mangadex",
                  sourceId: "garden",
                  tags: [],
                  cover: "",
                  total: 100,
                  unit: "%",
                },
              }
            : action === "chapters"
              ? {
                  chapters: [
                    {
                      id: "one",
                      number: "1",
                      title: "A quiet beginning",
                      language: "en",
                      group: "Mochi QA",
                    },
                  ],
                  next: null,
                }
              : {
                  pages: [
                    {
                      index: 0,
                      url: "https://uploads.mangadex.org/data-saver/ux/page.png",
                    },
                  ],
                },
      });
    });
    await page.route("**/api/manga/image?**", (r) =>
      r.fulfill({ path: "tests/fixtures/page.png", contentType: "image/png" }),
    );
    for (const theme of ["sakura", "matcha", "lavender", "midnight"]) {
      await page.goto(base + "/");
      await page.evaluate(
        (theme) =>
          localStorage.setItem(
            "mochi.preferences",
            JSON.stringify({
              ...JSON.parse(localStorage.getItem("mochi.preferences") || "{}"),
              theme,
            }),
          ),
        theme,
      );
      for (const route of [
        "/manga/title/mangadex/garden",
        "/read/manga/mangadex/garden/one",
      ]) {
        await page.goto(base + route);
        await page.locator("#main-content").waitFor();
        await page.waitForFunction(
          (theme) => document.documentElement.dataset.theme === theme,
          theme,
        );
        await page.evaluate(() => document.fonts.ready);
        if (route.startsWith("/read/")) {
          await page.getByAltText("Manga page 1", { exact: true }).waitFor();
          await page
            .getByRole("button", { name: "Reader settings", exact: true })
            .click();
        }
        const scan = await new AxeBuilder({ page }).analyze(),
          overflow = await page.evaluate(
            () => document.documentElement.scrollWidth > innerWidth + 2,
          );
        results.push({
          width,
          route,
          theme,
          fixture: true,
          overflow,
          violations: scan.violations.map((v) => ({
            id: v.id,
            impact: v.impact,
            nodes: v.nodes.map((n) => ({
              target: n.target,
              summary: n.failureSummary,
            })),
          })),
        });
        if (overflow || scan.violations.length)
          console.log(JSON.stringify(results.at(-1)));
        if (theme === "midnight")
          await page.screenshot({
            path:
              "audit-reports/experience/" +
              (route.startsWith("/read/")
                ? "reader-settings"
                : "chapter-list") +
              "-" +
              width +
              ".png",
          });
      }
    }
    await writeFile(
      "audit-reports/experience/a11y.json",
      JSON.stringify(results, null, 2),
    );
    console.log("Completed width", width, "with", results.length, "states");
    await context.close();
  }
  await writeFile(
    "audit-reports/experience/a11y.json",
    JSON.stringify(results, null, 2),
  );
  console.log("Checked", results.length, "screen/viewport/theme states");
  if (results.some((r) => r.overflow || r.violations.length))
    process.exitCode = 1;
} finally {
  await browser.close();
}
