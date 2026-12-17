import { chromium } from "playwright";
import AxeBuilder from "@axe-core/playwright";
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ serviceWorkers: "block" });
const page = await context.newPage();
let failures = 0;
for (const theme of process.argv[2]
  ? process.argv[2].split(",")
  : ["sakura", "matcha", "lavender", "midnight"])
  for (const path of [
    "/",
    "/sources",
    "/community",
    "/appearance",
    "/guide",
    "/developers",
  ]) {
    await page.goto("http://127.0.0.1:8787" + path, {
      waitUntil: "domcontentloaded",
    });
    await page.evaluate((theme) => {
      const preferences = JSON.parse(
        localStorage.getItem("mochi.preferences") || "{}",
      );
      preferences.theme = theme;
      localStorage.setItem("mochi.preferences", JSON.stringify(preferences));
    }, theme);
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.locator("main").waitFor();
    await page.waitForTimeout(300);
    const results = await new AxeBuilder({ page }).analyze();
    failures += results.violations.length;
    console.log(
      JSON.stringify({
        theme,
        path,
        violations: results.violations.map((v) => ({
          id: v.id,
          nodes: v.nodes.map((n) => ({
            target: n.target,
            summary: n.failureSummary,
          })),
        })),
      }),
    );
  }
await browser.close();
process.exitCode = failures ? 1 : 0;
