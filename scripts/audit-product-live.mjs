import { chromium } from "playwright";
import AxeBuilder from "@axe-core/playwright";
import { mkdir, writeFile } from "node:fs/promises";
const base = process.env.MOCHI_AUDIT_URL || "http://127.0.0.1:8791";
const browser = await chromium.launch(),
  checks = [];
await mkdir("audit-reports/product", { recursive: true });
try {
  for (const width of [390, 1440]) {
    const context = await browser.newContext({
        viewport: { width, height: 1000 },
        serviceWorkers: "block",
      }),
      page = await context.newPage();
    for (const [source, id, q] of [
      ["mangakatana", "yotsubato.2098", "Yotsubato"],
      ["mangak", "solo-leveling", "Solo Leveling"],
      ["asura", "emperor-of-solo-play-bd5bdaf8", "Emperor of Solo Play"],
    ]) {
      await page.goto(base + "/manga?" + new URLSearchParams({ source, q }));
      const result = page
        .locator(".manga-result")
        .filter({
          has: page.getByText(source === "mangakatana" ? "Yotsubato!" : q, {
            exact: true,
          }),
        })
        .first();
      await result.waitFor({ timeout: 30000 });
      await result.click();
      const chapter = page
        .locator(".chapter-row")
        .filter({
          has: page.locator("strong").filter({ hasText: /^Chapter 1(?: ·|$)/ }),
        })
        .first();
      await chapter.waitFor({ timeout: 30000 });
      await chapter.click();
      const image = page.getByAltText("Manga page 1", { exact: true });
      await image.waitFor({ timeout: 30000 });
      await image.evaluate((im) => im.decode());
      const dimensions = await image.evaluate((im) => ({
        width: im.naturalWidth,
        height: im.naturalHeight,
      }));
      if (dimensions.width < 100) throw Error("Invalid decoded page");
      const scan = await new AxeBuilder({ page }).analyze(),
        overflow = await page.evaluate(
          () => document.documentElement.scrollWidth > innerWidth + 2,
        );
      checks.push({
        width,
        source,
        flow: "search → title → chapter 1 → decoded page",
        dimensions,
        mode: await page.locator(".manga-reader").getAttribute("class"),
        overflow,
        violations: scan.violations.map((v) => ({
          id: v.id,
          nodes: v.nodes.map((n) => n.target),
        })),
      });
      await page.screenshot({
        path: "audit-reports/product/" + source + "-" + width + ".png",
      });
      await page.reload();
      await page
        .getByAltText("Manga page 1", { exact: true })
        .evaluate((im) => im.decode());
      await page
        .getByRole("button", { name: "Back to chapters", exact: true })
        .click();
      await chapter.waitFor();
      await page
        .getByRole("button", { name: "Manga sources", exact: true })
        .click();
      await result.waitFor();
      checks.at(-1).backAndRefresh = true;
    }
    await page.goto(base + "/explore?kind=book&source=standardebooks&q=alice");
    await page
      .getByRole("button", {
        name: "Open Alice’s Adventures in Wonderland",
        exact: true,
      })
      .waitFor({ timeout: 30000 });
    await page
      .getByRole("button", {
        name: "Open Alice’s Adventures in Wonderland",
        exact: true,
      })
      .click();
    await page
      .getByRole("button", { name: "Read / open edition", exact: true })
      .click();
    await page.locator(".epub-reader iframe").waitFor({ timeout: 60000 });
    const frame = page.frameLocator(".epub-reader iframe");
    await frame.locator("body").waitFor();
    await frame.locator("img").first().waitFor();
    await frame
      .locator("img")
      .first()
      .evaluate((im) => im.decode());
    const chapterNames = await page
      .getByLabel("Choose book chapter")
      .locator("option")
      .allTextContents();
    const readingChapter = chapterNames.findIndex((t) =>
      /Rabbit|Chapter I|I\./i.test(t),
    );
    if (readingChapter < 0)
      throw Error("No first reading chapter: " + JSON.stringify(chapterNames));
    await page
      .getByLabel("Choose book chapter")
      .selectOption(String(readingChapter));
    await frame
      .locator("body")
      .filter({ hasText: /Alice|Wonderland|Lewis/ })
      .waitFor();
    const epubText = await frame.locator("body").innerText();
    if (!epubText.trim()) throw Error("Empty EPUB");
    checks.push({
      width,
      source: "standardebooks",
      flow: "catalog → selected EPUB → script-free in-app reader",
      characters: epubText.length,
    });
    await page.screenshot({
      path: "audit-reports/product/standardebooks-" + width + ".png",
    });
    for (const source of ["archive", "arxiv", "europepmc", "openalex"]) {
      const r = await context.request.get(
        base +
          "/api/catalogs?" +
          new URLSearchParams({
            source,
            q: source === "archive" ? "alice" : "attention",
          }),
      );
      const d = await r.json();
      checks.push({
        width,
        source,
        flow: "live catalog API",
        status: r.status(),
        results: d.items?.length,
        error: d.error,
      });
      if (!r.ok()) throw Error(source + ": " + d.error);
    }
    await context.close();
  }
} finally {
  await browser.close();
  await writeFile(
    "docs/audits/product-live-checks.json",
    JSON.stringify({ at: new Date().toISOString(), base, checks }, null, 2),
  );
  console.log(JSON.stringify(checks));
}
