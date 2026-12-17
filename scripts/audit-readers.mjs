import { chromium } from "playwright";
import AxeBuilder from "@axe-core/playwright";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { startLocal } from "../server/local/index.mjs";
const reportPath =
  process.env.MOCHI_AUDIT_REPORT || "audit-reports/readers.json";
await mkdir(path.dirname(reportPath), { recursive: true });
const directory = await mkdtemp(path.join(os.tmpdir(), "mochi-reader-audit-")),
  results = [];
let server, browser;
try {
  server = await startLocal({ dataDir: directory, guardDns: false });
  console.log("Local reader audit ready");
  browser = await chromium.launch({ headless: true });
  for (const width of [1440, 390])
    for (const theme of ["sakura", "matcha", "lavender", "midnight"])
      for (const [file, title, ready] of [
        ["little-book.epub", "little-book", ".epub-reader iframe"],
        ["little.pdf", "little", ".pdf-book canvas"],
        ["little-comic.cbz", "little-comic", ".comic-reader img"],
        ["little-video.mp4", "little-video", "video"],
      ]) {
        if (
          process.env.MOCHI_AUDIT_FILE &&
          file !== process.env.MOCHI_AUDIT_FILE
        )
          continue;
        const context = await browser.newContext({
            viewport: { width, height: 1000 },
          }),
          page = await context.newPage();
        await page.addInitScript(
          (theme) =>
            localStorage.setItem(
              "mochi.preferences",
              JSON.stringify({ theme }),
            ),
          theme,
        );
        console.log("Checking", width, theme, file);
        page.setDefaultTimeout(15000);
        await page.goto(server.url + "/library");
        await page
          .getByLabel("Import media files")
          .setInputFiles("tests/fixtures/" + file);
        await page
          .getByRole("button", { name: "Continue " + title, exact: true })
          .click();
        await page.locator(ready).first().waitFor();
        if (file.endsWith(".epub"))
          await page
            .frameLocator(".epub-reader iframe")
            .getByText("A tiny EPUB adventure")
            .waitFor();
        if (file.endsWith(".pdf"))
          await page.getByLabel("PDF page", { exact: true }).waitFor();
        if (!file.endsWith(".mp4"))
          await page.getByRole("button", { name: /Notes & bookmarks/ }).click();
        if (file.endsWith(".epub"))
          await page
            .getByRole("button", { name: "Reading settings", exact: true })
            .click();
        console.log("Scanning reader", file);
        const builder = new AxeBuilder({ page });
        if (file.endsWith(".epub")) builder.exclude(".epub-reader iframe");
        const scan = await builder.analyze(),
          overflow = await page.evaluate(
            () => document.documentElement.scrollWidth > innerWidth + 2,
          );
        const row = {
          width,
          theme,
          file,
          overflow,
          violations: scan.violations.map((v) => ({
            id: v.id,
            impact: v.impact,
            nodes: v.nodes.map((n) => ({
              target: n.target,
              summary: n.failureSummary,
            })),
          })),
        };
        if (file.endsWith(".epub")) {
          const title = await page
            .locator(".epub-reader iframe")
            .getAttribute("title");
          if (!title) throw Error("Chapter frame needs a title.");
          const html = await page
              .frameLocator(".epub-reader iframe")
              .locator("html")
              .evaluate((el) => el.outerHTML),
            chapterPage = await context.newPage();
          await chapterPage.setContent(html);
          const chapterScan = await new AxeBuilder({
            page: chapterPage,
          }).analyze();
          row.chapterViolations = chapterScan.violations.map((v) => ({
            id: v.id,
            impact: v.impact,
            nodes: v.nodes.map((n) => ({
              target: n.target,
              summary: n.failureSummary,
            })),
          }));
          row.chapterAudit =
            "Exact rendered chapter HTML audited outside its script-free sandbox because asynchronous axe execution is blocked inside it";
          await chapterPage.close();
        }
        results.push(row);
        if (overflow || row.violations.length || row.chapterViolations?.length)
          console.log(JSON.stringify(row));
        if (theme === "sakura") {
          await page.evaluate(() => {
            document.activeElement instanceof HTMLElement &&
              document.activeElement.blur();
            window.scrollTo(0, 0);
          });
          await page.screenshot({
            path: path.join(
              path.dirname(reportPath),
              `reader-${file.split(".").pop()}-${width}.png`,
            ),
            fullPage: true,
          });
        }
        await context.close();
      }
  await writeFile(reportPath, JSON.stringify(results, null, 2));
  console.log("Checked", results.length, "reader/theme/viewport combinations");
  if (
    results.some(
      (r) => r.overflow || r.violations.length || r.chapterViolations?.length,
    )
  )
    process.exitCode = 1;
} finally {
  await browser?.close();
  await server?.close();
  await rm(directory, { recursive: true, force: true });
}
