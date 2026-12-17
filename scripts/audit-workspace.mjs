import { chromium } from "playwright";
import AxeBuilder from "@axe-core/playwright";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
const reportPath =
  process.env.MOCHI_AUDIT_REPORT || "audit-reports/workspace.json";
await mkdir(path.dirname(reportPath), { recursive: true });
const browser = await chromium.launch({ headless: true }),
  results = [];
try {
  for (const width of [1440, 390]) {
    const context = await browser.newContext({
        viewport: { width, height: 1000 },
      }),
      page = await context.newPage();
    for (const theme of ["sakura", "matcha", "lavender", "midnight"]) {
      await page.goto("http://127.0.0.1:8787/");
      await page.evaluate((theme) => {
        localStorage.setItem(
          "mochi.preferences",
          JSON.stringify({
            ...JSON.parse(localStorage.getItem("mochi.preferences") || "{}"),
            theme,
          }),
        );
      }, theme);
      for (const route of [
        "/",
        "/library",
        "/downloads",
        "/appearance",
        "/accounts",
        "/workbench",
        "/statistics",
        "/search",
      ]) {
        await page.goto("http://127.0.0.1:8787" + route);
        await page.locator("#main-content").waitFor();
        await page.waitForFunction(
          (theme) => document.documentElement.dataset.theme === theme,
          theme,
        );
        await page.evaluate(() => document.fonts.ready);
        await page.waitForFunction(
          () =>
            !document
              .getAnimations()
              .some(
                (animation) =>
                  animation.playState === "running" &&
                  animation.effect?.target?.closest?.(".nav-item"),
              ),
        );
        const scan = await new AxeBuilder({ page }).analyze(),
          overflow = await page.evaluate(
            () => document.documentElement.scrollWidth > innerWidth + 2,
          );
        results.push({
          width,
          theme,
          route,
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
        if (scan.violations.length || overflow)
          console.log(JSON.stringify(results.at(-1)));
      }
    }
    await context.close();
  }
  await writeFile(reportPath, JSON.stringify(results, null, 2));
  console.log("Checked", results.length, "screen/theme/viewport combinations");
  if (results.some((r) => r.overflow || r.violations.length))
    process.exitCode = 1;
} finally {
  await browser.close();
}
