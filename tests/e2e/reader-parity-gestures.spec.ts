import { test, expect, type Page } from "@playwright/test";
import { strToU8, zipSync } from "fflate";
import { readFile } from "node:fs/promises";

test.use({ serviceWorkers: "block" });

async function importAndOpen(page: Page, file: string) {
  const title = file.replace(/\.[^.]+$/, "");
  await page.goto("/library");
  await page.getByLabel("Import media files").setInputFiles("tests/fixtures/" + file);
  await expect(page.getByRole("status")).toContainText("Ready for offline");
  await page.getByRole("button", { name: "Read now " + title, exact: true }).click();
}

async function touchGesture(page: Page, selector: string, from: { x: number; y: number }, to: { x: number; y: number }) {
  await page.locator(selector).first().evaluate((node, points) => {
    const rect = node.getBoundingClientRect();
    const init = (x: number, y: number, buttons: number) => ({
      bubbles: true, cancelable: true, pointerId: 41, pointerType: "touch", isPrimary: true,
      clientX: rect.left + rect.width * x, clientY: rect.top + rect.height * y, buttons,
    });
    node.dispatchEvent(new PointerEvent("pointerdown", init(points.from.x, points.from.y, 1)));
    node.dispatchEvent(new PointerEvent("pointerup", init(points.to.x, points.to.y, 0)));
  }, { from, to });
}

function longParagraphs(prefix: string, count = 40) {
  return Array.from({ length: count }, (_, i) => `<p>${prefix} paragraph ${i + 1}: the quiet garden keeps a lantern beside every window and the cat turns each page slowly.</p>`).join("");
}

function longEpub() {
  const chapter = (title: string) => `<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>${title}</title></head><body><h1>${title}</h1>${longParagraphs(title)}</body></html>`;
  return zipSync({
    mimetype: strToU8("application/epub+zip"),
    "META-INF/container.xml": strToU8('<container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>'),
    "OEBPS/content.opf": strToU8('<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">parity-gestures</dc:identifier><dc:title>Gesture book</dc:title><dc:language>en</dc:language></metadata><manifest><item id="c1" href="one.xhtml" media-type="application/xhtml+xml"/><item id="c2" href="two.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c1"/><itemref idref="c2"/></spine></package>'),
    "OEBPS/one.xhtml": strToU8(chapter("First lantern")),
    "OEBPS/two.xhtml": strToU8(chapter("Second lantern")),
  });
}

test("PDF page turns work with swipe, taps and keyboard while settings controls remain available", async ({ page }) => {
  await importAndOpen(page, "little.pdf");
  const pageField = page.getByLabel("PDF page", { exact: true });
  await expect(pageField).toHaveValue("1");
  await expect(page.locator("[data-pdf-page=\"0\"]")).toHaveClass(/is-ready/, { timeout: 20000 });
  await touchGesture(page, ".pdf-canvas-scroll", { x: 0.85, y: 0.5 }, { x: 0.25, y: 0.5 });
  await expect(pageField).toHaveValue("2");
  await touchGesture(page, ".pdf-canvas-scroll", { x: 0.2, y: 0.5 }, { x: 0.8, y: 0.5 });
  await expect(pageField).toHaveValue("1");
  await page.keyboard.press("ArrowRight");
  await expect(pageField).toHaveValue("2");
  await page.keyboard.press("ArrowLeft");
  await expect(pageField).toHaveValue("1");
  await page.keyboard.press("End");
  await expect(pageField).toHaveValue("2");
  await page.keyboard.press("Home");
  await expect(pageField).toHaveValue("1");
  await page.getByLabel("PDF fit", { exact: true }).selectOption("width");
  await expect(page.getByLabel("PDF fit", { exact: true })).toHaveValue("width");
});

test("TXT reader keyboard paging works with arrows, Home and End", async ({ page }) => {
  const text = Array.from({ length: 180 }, (_, i) => `Paragraph ${i + 1}: a quiet paragraph with enough words to fill the page and keep scrolling.\n\n`).join("");
  await page.addInitScript(() => {
    localStorage.setItem("mochi.library", JSON.stringify([{
      media: {
        id: "qa:parity-text", title: "Gesture text", kind: "book", creator: "QA", cover: "",
        description: "Fixture", tags: [], source: "QA", textUrl: "https://books.mochi.test/gesture.txt",
        fileType: "txt", total: 4, unit: "pages",
      },
      progress: 0, shelf: "Planned", favorite: false, addedAt: "2026-01-01T00:00:00.000Z",
    }]));
  });
  await page.route("https://books.mochi.test/gesture.txt", (route) =>
    route.fulfill({ body: text, contentType: "text/plain", headers: { "Access-Control-Allow-Origin": "*" } }),
  );
  await page.goto("/read/qa%3Aparity-text");
  const reader = page.locator(".text-reader");
  await expect(reader).toContainText("quiet paragraph");
  const count = page.locator(".reader-page-count");
  await expect(count).toContainText("1 of");
  await page.keyboard.press("ArrowRight");
  await expect.poll(async () => (await count.textContent()) || "").not.toMatch(/^1 of/);
  const second = (await count.textContent()) || "";
  await page.keyboard.press("ArrowLeft");
  await expect(count).toContainText("1 of");
  await page.keyboard.press("ArrowRight");
  await expect(count).toHaveText(second);
  await page.keyboard.press("End");
  await expect(count).not.toHaveText(second);
  await page.keyboard.press("Home");
  await expect(count).toContainText("1 of");
});

test("EPUB paginated columns support tap, swipe and keyboard turns", async ({ page }) => {
  await page.goto("/library");
  await page.getByLabel("Import media files").setInputFiles({
    name: "gesture-book.epub", mimeType: "application/epub+zip", buffer: Buffer.from(longEpub()),
  });
  await expect(page.getByRole("status")).toContainText("Ready for offline");
  await page.getByRole("button", { name: "Read now gesture-book", exact: true }).click();
  await expect(page.frameLocator(".epub-reader iframe").getByRole("heading", { name: "First lantern" })).toBeVisible();
  await page.getByRole("button", { name: "Reading settings", exact: true }).click();
  await page.getByLabel("EPUB layout", { exact: true }).selectOption("pages");
  await page.getByRole("button", { name: "Close reading settings", exact: true }).click();
  const bar = page.locator(".epub-page-bar span");
  await expect(bar).not.toHaveText("1 / 1");
  const first = (await bar.textContent()) || "";
  const iframe = page.locator(".epub-reader iframe");
  const box = await iframe.boundingBox();
  await iframe.click({ position: { x: (box?.width || 300) - 20, y: 120 } });
  await expect(bar).not.toHaveText(first);
  const afterTap = (await bar.textContent()) || "";
  await page.keyboard.press("ArrowLeft");
  await expect(bar).toHaveText(first);
  await page.keyboard.press("ArrowRight");
  await expect(bar).toHaveText(afterTap);
  await iframe.evaluate((node) => {
    const win = (node as HTMLIFrameElement).contentWindow as any;
    win.ontouchstart({ touches: [{ clientX: win.innerWidth - 20, clientY: 120 }] });
    win.ontouchend({ changedTouches: [{ clientX: 30, clientY: 124 }], preventDefault() {} });
  });
  await expect.poll(async () => (await bar.textContent()) || "").not.toBe(afterTap);
});

test("CBZ supports paged swipes, keyboard turns and wide double-page spreads", async ({ page }) => {
  const png = await readFile("tests/fixtures/page.png");
  const files: Record<string, Uint8Array> = {};
  for (let index = 1; index <= 4; index++) files["page-" + index + ".png"] = new Uint8Array(png);
  await page.goto("/library");
  await page.getByLabel("Import media files").setInputFiles({
    name: "gesture-comic.cbz", mimeType: "application/zip", buffer: Buffer.from(zipSync(files)),
  });
  await expect(page.getByRole("status")).toContainText("Ready for offline");
  await page.getByRole("button", { name: "Read now gesture-comic", exact: true }).click();
  await expect(page.getByAltText("Comic page 1", { exact: true })).toBeVisible();
  await touchGesture(page, ".zoom-surface", { x: 0.8, y: 0.5 }, { x: 0.2, y: 0.5 });
  await expect(page.getByAltText("Comic page 2", { exact: true })).toBeVisible();
  await touchGesture(page, ".zoom-surface", { x: 0.2, y: 0.5 }, { x: 0.8, y: 0.5 });
  await expect(page.getByAltText("Comic page 1", { exact: true })).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByAltText("Comic page 2", { exact: true })).toBeVisible();
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByAltText("Comic page 1", { exact: true })).toBeVisible();
  if ((page.viewportSize()?.width || 0) >= 700) {
    await page.getByLabel("Double-page comic spreads on wide screens", { exact: true }).check();
    await expect(page.getByAltText("Comic page 2", { exact: true })).toBeVisible();
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press("ArrowRight");
    await expect(page.getByAltText("Comic page 3", { exact: true })).toBeVisible();
    await expect(page.getByAltText("Comic page 4", { exact: true })).toBeVisible();
  }
});

test("PDF fit, layout, night and crop settings persist when reopening", async ({ page }) => {
  await importAndOpen(page, "little.pdf");
  await expect(page.getByLabel("PDF page", { exact: true })).toHaveValue("1");
  await expect(page.locator('[data-pdf-page="0"]')).toHaveClass(/is-ready/, { timeout: 20000 });
  await page.getByLabel("PDF fit", { exact: true }).selectOption("actual");
  await page.getByLabel("PDF layout", { exact: true }).selectOption("continuous");
  await page.getByRole("button", { name: "PDF night mode", exact: true }).click();
  await page.getByRole("button", { name: "Crop PDF margins", exact: true }).click();
  const saved = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("mochi.pdf.settings") || "{}"),
  );
  expect(saved).toMatchObject({
    fit: "actual",
    layout: "continuous",
    night: true,
    autoCrop: true,
  });
  await page.reload();
  await expect(page.getByLabel("PDF fit", { exact: true })).toHaveValue("actual");
  await expect(page.getByLabel("PDF layout", { exact: true })).toHaveValue("continuous");
  await expect(
    page.getByRole("button", { name: "PDF night mode", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.getByRole("button", { name: "Crop PDF margins", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
});

test("CBZ RTL ordering and smart landscape-solo spreads", async ({ page }) => {
  await page.goto("/library");
  await page.getByLabel("Import media files").setInputFiles("tests/fixtures/little-comic.cbz");
  await expect(page.getByRole("status")).toContainText("Ready for offline");
  await page.getByRole("button", { name: "Read now little-comic", exact: true }).click();
  const reader = page.locator(".comic-reader");
  await expect(page.getByAltText("Comic page 1", { exact: true })).toBeVisible();
  await page.getByLabel("Comic reading direction", { exact: true }).selectOption("rtl");
  await expect(reader).toHaveAttribute("data-comic-direction", "rtl");
  await expect(
    page.getByLabel("Keep cover page solo in spreads", { exact: true }),
  ).toBeVisible();
  if ((page.viewportSize()?.width || 0) > 900) {
    await page.getByLabel("Double-page comic spreads on wide screens", { exact: true }).check();
    await expect(page.locator(".comic-spread").first()).toHaveClass(/rtl/);
    await expect
      .poll(() => page.locator(".comic-spread img").count())
      .toBeGreaterThan(0);
  }
});

