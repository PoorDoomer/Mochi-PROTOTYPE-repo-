import { test, expect, type Page } from "@playwright/test";
import { strToU8, zipSync } from "fflate";
import { readFile } from "node:fs/promises";

test.use({ serviceWorkers: "block" });

async function readFixture(page: Page, file: string) {
  const title = file.replace(/\.[^.]+$/, "");
  await page.goto("/library");
  await page
    .getByLabel("Import media files")
    .setInputFiles("tests/fixtures/" + file);
  await expect(page.getByRole("status")).toContainText("Ready for offline");
  await page
    .getByRole("button", { name: "Read now " + title, exact: true })
    .click();
}

function longParagraphs(prefix: string, count = 34) {
  return Array.from(
    { length: count },
    (_, index) =>
      `<p>${prefix} paragraph ${index + 1}: the quiet garden keeps a lantern beside every window and the cat turns each page slowly.</p>`,
  ).join("");
}

function parityEpub() {
  const chapterOne = `<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>First lantern</title></head><body><h1>First lantern</h1>${longParagraphs("First chapter")}<p>A note waits here<a epub:type="noteref" href="#fn1" id="ref1">1</a>.</p><aside id="fn1" epub:type="footnote"><p>Footnote lantern secret.</p></aside></body></html>`;
  const chapterTwo = `<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Second chapter</title></head><body><h1>Second chapter</h1>${longParagraphs("Second chapter")}<p>Another lantern waits on the last shelf.</p></body></html>`;
  return zipSync({
    mimetype: strToU8("application/epub+zip"),
    "META-INF/container.xml": strToU8(
      '<container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>',
    ),
    "OEBPS/content.opf": strToU8(
      '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">parity-book</dc:identifier><dc:title>Parity book</dc:title><dc:language>en</dc:language></metadata><manifest><item id="c1" href="one.xhtml" media-type="application/xhtml+xml"/><item id="c2" href="two.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c1"/><itemref idref="c2"/></spine></package>',
    ),
    "OEBPS/one.xhtml": strToU8(chapterOne),
    "OEBPS/two.xhtml": strToU8(chapterTwo),
  });
}

test("PDF reader offers fit modes, deferred text layer, continuous scroll and search", async ({
  page,
}) => {
  await readFixture(page, "little.pdf");
  await expect(page.getByLabel("PDF page", { exact: true })).toBeVisible();
  const layer = page.locator(".pdf-text-layer").first();
  await expect
    .poll(async () => (await layer.textContent()) || "")
    .toContain("little");
  await expect(page.locator(".pdf-text-layer span").first()).toBeVisible();
  await page.getByRole("button", { name: "Crop PDF margins" }).click();
  await expect(page.getByRole("button", { name: "Crop PDF margins" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.locator("[data-pdf-page]").first()).toHaveAttribute(
    "data-cropped",
    "1",
  );
  await page.getByRole("button", { name: "PDF night mode" }).click();
  await expect(page.locator("[data-pdf-page]").first()).toHaveAttribute(
    "data-night",
    "1",
  );
  await page.getByRole("button", { name: "Crop PDF margins" }).click();
  await page.getByRole("button", { name: "PDF night mode" }).click();

  await page.getByLabel("PDF fit", { exact: true }).selectOption("width");
  await page.getByLabel("PDF fit", { exact: true }).selectOption("actual");
  await expect(page.locator(".pdf-zoom span").first()).toHaveText("100%");

  await page.getByLabel("Search PDF", { exact: true }).fill("paper");
  await page.getByRole("button", { name: "Find", exact: true }).click();
  await expect(page.locator(".pdf-search-status")).toContainText("match 1 of 2");
  await expect(page.getByLabel("PDF page", { exact: true })).toHaveValue("1");
  await page.getByRole("button", { name: "Next PDF match" }).click();
  await expect(page.getByLabel("PDF page", { exact: true })).toHaveValue("2");
  await expect(page.locator(".pdf-search-status")).toContainText("match 2 of 2");

  await page
    .getByLabel("PDF layout", { exact: true })
    .selectOption("continuous");
  await expect(
    page.getByRole("region", { name: "PDF continuous pages" }),
  ).toBeVisible();
  await expect(page.locator("[data-pdf-page]")).toHaveCount(2);
  await expect(page.getByLabel("PDF page 2", { exact: true })).toBeVisible();
  await page.getByLabel("PDF page", { exact: true }).fill("1");
  await expect(page.getByLabel("PDF page", { exact: true })).toHaveValue("1");
  await page
    .getByLabel("PDF layout", { exact: true })
    .selectOption("single");
  await expect(
    page.getByRole("region", { name: "PDF page view" }),
  ).toBeVisible();
});

test("PDF pages first rendered in night mode stay visible when night mode is turned off", async ({
  page,
}) => {
  await readFixture(page, "little.pdf");
  await expect(page.getByLabel("PDF page", { exact: true })).toBeVisible();
  // Turn night mode on before opening the second page in continuous mode so
  // that page's canvas goes through the night shader its first time.
  await page.getByRole("button", { name: "PDF night mode" }).click();
  await expect(
    page.getByRole("button", { name: "PDF night mode" }),
  ).toHaveAttribute("aria-pressed", "true");
  await page
    .getByLabel("PDF layout", { exact: true })
    .selectOption("continuous");
  const second = page.locator("[data-pdf-page]").nth(1);
  await expect(second).toBeVisible();
  await expect(second).toHaveClass(/is-ready/);
  await expect(second).toHaveAttribute("data-night", "1");
  const canvas = second.locator("canvas");
  // The page canvas must keep its 2D context even while night mode uses the
  // WebGL shader. Mixing contexts on one canvas locks out 2D and previously
  // left the page blank when night mode was switched back off.
  await expect
    .poll(() =>
      canvas.evaluate((node) => (node as HTMLCanvasElement).getContext("2d") !== null),
    )
    .toBe(true);

  await page.getByRole("button", { name: "PDF night mode" }).click();
  await expect(second).toHaveAttribute("data-night", "0");
  // After the redraw the normal page pixels (dark text with alpha) must return
  // instead of a blank canvas.
  await expect
    .poll(
      () =>
        canvas.evaluate((node) => {
          const target = node as HTMLCanvasElement;
          const context = target.getContext("2d");
          if (!context) return 0;
          const { data } = context.getImageData(
            0,
            0,
            target.width,
            target.height,
          );
          let ink = 0;
          for (let index = 0; index < data.length; index += 4) {
            if (
              data[index + 3] > 0 &&
              data[index] < 128 &&
              data[index + 1] < 128 &&
              data[index + 2] < 128
            )
              ink++;
          }
          return ink;
        }),
      { timeout: 15000 },
    )
    .toBeGreaterThan(20);
});

test("EPUB reader updates CSS variables live, preps next chapter, searches, shows footnotes and paginates columns", async ({
  page,
}) => {
  await page.goto("/library");
  await page.getByLabel("Import media files").setInputFiles({
    name: "parity-book.epub",
    mimeType: "application/epub+zip",
    buffer: Buffer.from(parityEpub()),
  });
  await expect(page.getByRole("status")).toContainText("Ready for offline");
  await page
    .getByRole("button", { name: "Read now parity-book", exact: true })
    .click();
  const frame = page.frameLocator(".epub-reader iframe");
  await expect(
    frame.getByRole("heading", { name: "First lantern" }),
  ).toBeVisible();
  await expect(page.locator(".epub-prep iframe")).toHaveCount(1);

  const marker = await frame.locator("body").evaluate((body) => {
    const win = body.ownerDocument.defaultView as any;
    win.__mochiLiveMarker = "kept";
    return win.__mochiLiveMarker;
  });
  expect(marker).toBe("kept");
  await page
    .getByRole("button", { name: "Reading settings", exact: true })
    .click();
  await page.getByLabel("Reading font", { exact: true }).selectOption("sans");
  await expect(frame.locator("body")).toHaveCSS(
    "font-family",
    "system-ui, sans-serif",
  );
  expect(
    await frame.locator("body").evaluate((body) => {
      return (body.ownerDocument.defaultView as any).__mochiLiveMarker;
    }),
  ).toBe("kept");
  await page
    .getByRole("button", { name: "Close reading settings", exact: true })
    .click();

  // Footnote popover.
  await frame.locator("a[data-footnote-id]").click();
  const footnote = page.getByRole("dialog", { name: "Footnote" });
  await expect(footnote).toBeVisible();
  await expect(footnote).toContainText("Footnote lantern secret.");
  await page.getByRole("button", { name: "Close footnote" }).click();
  await expect(footnote).toHaveCount(0);

  // In-book search follows matches across chapters and highlights them.
  await page.getByLabel("Search in EPUB", { exact: true }).fill("lantern");
  await page.getByRole("button", { name: "Find", exact: true }).click();
  await expect(page.locator(".epub-search-status")).toContainText(
    "match 1 of",
  );
  await expect(frame.locator("mark[data-search-hit]").first()).toBeVisible();
  await page.getByRole("button", { name: "Next EPUB match" }).click();
  await expect(page.locator(".epub-search-status")).toContainText(
    "match 2 of",
  );
  await page.getByLabel("Search in EPUB", { exact: true }).fill("last shelf");
  await page.getByRole("button", { name: "Find", exact: true }).click();
  await expect(page.locator(".epub-search-status")).toContainText(
    "match 1 of 1",
  );
  await expect(
    page.frameLocator(".epub-reader iframe").getByRole("heading", {
      name: "Second chapter",
    }),
  ).toBeVisible();
  await expect(
    page
      .frameLocator(".epub-reader iframe")
      .locator("mark[data-search-hit]")
      .first(),
  ).toBeVisible();

  // Return to the long first chapter for paginated columns.
  await page.getByLabel("Choose book chapter").selectOption("0");
  await expect(
    page.frameLocator(".epub-reader iframe").getByRole("heading", {
      name: "First lantern",
    }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Reading settings", exact: true })
    .click();
  await page
    .getByLabel("EPUB layout", { exact: true })
    .selectOption("pages");
  await page
    .getByRole("button", { name: "Close reading settings", exact: true })
    .click();
  const pageBar = page.locator(".epub-page-bar");
  await expect(pageBar).toBeVisible();
  await expect(pageBar.locator("span")).not.toHaveText("1 / 1");
  await page.getByRole("button", { name: "Next EPUB page" }).click();
  await expect(pageBar.locator("span")).toHaveText(/^2 \//);
  await expect
    .poll(() =>
      page
        .locator(".epub-reader iframe")
        .evaluate(
          (iframe: HTMLIFrameElement) =>
            iframe.contentWindow?.scrollX || 0,
        ),
    )
    .toBeGreaterThan(0);
});

test("EPUB fixed-layout pages and vertical CJK chapters keep their reading model", async ({
  page,
}) => {
  const zip = zipSync({
    mimetype: strToU8("application/epub+zip"),
    "META-INF/container.xml": strToU8(
      '<container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>',
    ),
    "OEBPS/content.opf": strToU8(
      '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">fxl-vertical</dc:identifier><dc:title>FXL and vertical</dc:title><dc:language>en</dc:language></metadata><manifest><item id="fixed" href="fixed.xhtml" media-type="application/xhtml+xml"/><item id="jp" href="jp.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="fixed"/><itemref idref="jp"/></spine></package>',
    ),
    "OEBPS/fixed.xhtml": strToU8(
      '<html xmlns="http://www.w3.org/1999/xhtml"><head><title>Fixed page</title><meta name="viewport" content="width=600,height=800"/></head><body><h1>Fixed canvas page</h1><p>This page has a fixed viewport.</p></body></html>',
    ),
    "OEBPS/jp.xhtml": strToU8(
      '<html xmlns="http://www.w3.org/1999/xhtml" lang="ja"><head><title>縦書き</title></head><body><h1>縦書きの章</h1><p>こんにちは<ruby>世界<rt>せかい</rt></ruby>を読む。</p></body></html>',
    ),
  });
  await page.goto("/library");
  await page.getByLabel("Import media files").setInputFiles({
    name: "fxl-vertical.epub",
    mimeType: "application/epub+zip",
    buffer: Buffer.from(zip),
  });
  await expect(page.getByRole("status")).toContainText("Ready for offline");
  await page
    .getByRole("button", { name: "Read now fxl-vertical", exact: true })
    .click();
  const iframe = page.locator(".epub-reader iframe");
  const frame = page.frameLocator(".epub-reader iframe");
  await expect(frame.getByRole("heading", { name: "Fixed canvas page" })).toBeVisible();
  await expect(iframe.contentFrame().locator("html")).toHaveClass(/epub-fixed/);
  await expect(iframe.contentFrame().locator("html")).toHaveCSS("width", "600px");
  await page.getByLabel("Choose book chapter").selectOption("1");
  await expect(frame.getByRole("heading", { name: "縦書きの章" })).toBeVisible();
  await expect(iframe.contentFrame().locator("html")).toHaveClass(/epub-vertical/);
  await expect(iframe.contentFrame().locator("body")).toHaveCSS(
    "writing-mode",
    "vertical-rl",
  );
  await expect(frame.locator("ruby rt")).toHaveText("せかい");
});

test("PDF citation portals preview the referenced page without leaving the current page", async ({
  page,
}) => {
  const pdf = (await readFile("tests/fixtures/little.pdf")).toString("latin1");
  const cited = pdf
    .replace("(A little research paper)", "(See [1] in this paper )")
    .replace("(Another paper page)", "([1] A cited paper!)");
  await page.goto("/library");
  await page.getByLabel("Import media files").setInputFiles({
    name: "cited-paper.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(cited, "latin1"),
  });
  await expect(page.getByRole("status")).toContainText("Ready for offline");
  await page
    .getByRole("button", { name: "Read now cited-paper", exact: true })
    .click();
  await expect(page.getByLabel("PDF page", { exact: true })).toBeVisible();
  const refButton = page.getByRole("button", {
    name: "Open reference [1]",
  });
  await expect(refButton).toBeVisible();
  await refButton.click();
  const portal = page.getByRole("dialog", { name: "Reference portal [1]" });
  await expect(portal).toBeVisible();
  await expect(portal).toContainText("page 2");
  await expect(portal.locator("canvas")).toBeVisible();
  await expect(page.getByLabel("PDF page", { exact: true })).toHaveValue("1");
  await page.getByRole("button", { name: "Close reference portal" }).click();
  await expect(portal).toHaveCount(0);
});

test("OPFS primary offline store deduplicates identical imports by content digest", async ({
  page,
}) => {
  await page.goto("/library");
  const text = Buffer.from("A repeated cozy story stored once on disk. ".repeat(40));
  for (const name of ["first-copy.txt", "second-copy.txt"]) {
    await page.getByLabel("Import media files").setInputFiles({
      name,
      mimeType: "text/plain",
      buffer: text,
    });
    await expect(page.getByRole("status")).toContainText("Ready for offline");
  }
  const stats = await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle("mochi-files-v1");
    const index = JSON.parse(
      await (await (await dir.getFileHandle("_index.json")).getFile()).text(),
    );
    const entries = Object.entries(index.entries).map(([id, value]: any) => ({
      id,
      digest: value.digest,
      type: value.type,
    }));
    let blobFiles = 0;
    for await (const name of (dir as any).keys()) {
      if (String(name).endsWith(".bin")) blobFiles++;
    }
    return {
      entries: entries.length,
      uniqueDigests: new Set(entries.map((entry) => entry.digest)).size,
      blobFiles,
      allText: entries.every((entry) => entry.type.startsWith("text/plain")),
    };
  });
  expect(stats.entries).toBe(2);
  expect(stats.uniqueDigests).toBe(1);
  expect(stats.blobFiles).toBe(1);
  expect(stats.allText).toBe(true);
});

test("local CBZ comics lazily materialize and evict page object URLs", async ({
  page,
}) => {
  const png = await readFile("tests/fixtures/page.png");
  const files: Record<string, Uint8Array> = {};
  for (let index = 0; index < 10; index++)
    files["page-" + String(index + 1).padStart(2, "0") + ".png"] =
      new Uint8Array(png);
  await page.addInitScript(() => {
    const create = URL.createObjectURL.bind(URL);
    const revoke = URL.revokeObjectURL.bind(URL);
    (window as any).__comicUrlStats = { created: 0, revoked: 0 };
    URL.createObjectURL = (value: Blob | MediaSource) => {
      (window as any).__comicUrlStats.created++;
      return create(value);
    };
    URL.revokeObjectURL = (value: string) => {
      (window as any).__comicUrlStats.revoked++;
      return revoke(value);
    };
  });
  await page.goto("/library");
  await page.getByLabel("Import media files").setInputFiles({
    name: "lazy-comic.cbz",
    mimeType: "application/zip",
    buffer: Buffer.from(zipSync(files)),
  });
  await expect(page.getByRole("status")).toContainText("Ready for offline");
  await page.evaluate(() => {
    (window as any).__comicUrlStats = { created: 0, revoked: 0 };
  });
  await page
    .getByRole("button", { name: "Read now lazy-comic", exact: true })
    .click();
  const reader = page.locator(".comic-reader");
  await expect(reader).toHaveAttribute("data-comic-total-pages", "10");
  await expect
    .poll(async () =>
      Number(await reader.getAttribute("data-comic-live-urls")),
    )
    .toBeGreaterThan(0);
  const initial = Number(await reader.getAttribute("data-comic-live-urls"));
  expect(initial).toBeLessThan(10);
  await expect
    .poll(() =>
      page
        .getByAltText("Comic page 1", { exact: true })
        .evaluate((image: HTMLImageElement) => image.naturalWidth),
    )
    .toBeGreaterThan(0);
  expect(
    await page.evaluate(() => (window as any).__comicUrlStats.created),
  ).toBeLessThan(10);

  // Moving beyond the URL window revokes old object URLs and creates new ones.
  for (let step = 0; step < 5; step++)
    await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByAltText("Comic page 6", { exact: true })).toBeVisible();
  const stats = await page.evaluate(() => (window as any).__comicUrlStats);
  expect(stats.revoked).toBeGreaterThan(0);
  expect(stats.created).toBeLessThan(10);
  expect(
    Number(await reader.getAttribute("data-comic-live-urls")),
  ).toBeLessThanOrEqual(5);

  await page.getByLabel("Comic layout", { exact: true }).selectOption("vertical");
  await expect(page.locator(".comic-strip")).toBeVisible();
  await expect(page.locator("figure[data-comic-page]")).toHaveCount(10);
  expect(
    Number(await reader.getAttribute("data-comic-live-urls")),
  ).toBeLessThanOrEqual(5);
});
