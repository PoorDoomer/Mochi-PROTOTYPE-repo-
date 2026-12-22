import { test, expect, type Page } from "@playwright/test";
import { strToU8, zipSync } from "fflate";

test.use({ serviceWorkers: "block" });

async function seedBook(page: Page, media: Record<string, unknown>) {
  await page.addInitScript((entry) => {
    localStorage.setItem("mochi.library", JSON.stringify([entry]));
  }, {
    media,
    progress: 0,
    shelf: "Planned",
    favorite: false,
    addedAt: "2026-10-12T00:00:00Z",
  });
}

test("TXT reader is a bounded scroll container, resets on page turn and restores intra-page scroll", async ({
  page,
}) => {
  const text = Array.from(
    { length: 180 },
    (_, index) =>
      `Paragraph ${index + 1}: a quiet paragraph with enough words to fill the page and keep scrolling.\n\n`,
  ).join("");
  await seedBook(page, {
    id: "qa:long-scroll-text",
    title: "Long scroll book",
    kind: "book",
    creator: "QA",
    cover: "",
    description: "Original fixture",
    tags: [],
    source: "QA",
    textUrl: "https://books.mochi.test/long-scroll.txt",
    fileType: "txt",
    total: 3,
    unit: "pages",
  });
  await page.route("https://books.mochi.test/long-scroll.txt", (route) =>
    route.fulfill({
      body: text,
      contentType: "text/plain",
      headers: { "Access-Control-Allow-Origin": "*" },
    }),
  );
  await page.goto("/read/qa%3Along-scroll-text");
  const reader = page.locator(".text-reader");
  await expect(reader).toContainText("quiet paragraph");
  const metrics = await reader.evaluate((node) => ({
    clientHeight: node.clientHeight,
    scrollHeight: node.scrollHeight,
  }));
  expect(metrics.scrollHeight).toBeGreaterThan(metrics.clientHeight + 50);
  const firstPageText = await reader.textContent();
  await reader.evaluate((node) => {
    node.scrollTop = Math.min(180, node.scrollHeight - node.clientHeight - 10);
  });
  await expect.poll(() => reader.evaluate((node) => node.scrollTop)).toBeGreaterThan(0);
  const savedScroll = await reader.evaluate((node) => node.scrollTop);

  await page
    .locator(".reader-footer")
    .getByRole("button", { name: "Next", exact: true })
    .click();
  await expect.poll(() => reader.evaluate((node) => node.scrollTop)).toBe(0);
  await expect.poll(() => reader.textContent()).not.toBe(firstPageText);
  await expect(page.locator(".reader-page-count")).not.toContainText("1 of");

  await reader.evaluate((node, scroll) => {
    node.scrollTop = scroll;
  }, savedScroll);
  await expect.poll(() => reader.evaluate((node) => node.scrollTop)).toBe(savedScroll);
  await page.waitForTimeout(250);
  await page
    .getByRole("button", { name: "Back to library", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Open Long scroll book", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Read / open edition", exact: true })
    .click();
  await expect(page.locator(".text-reader")).toContainText("quiet paragraph");
  await expect
    .poll(() =>
      page.locator(".text-reader").evaluate((node) => node.scrollTop),
    )
    .toBeGreaterThan(0);
});

test("file reader surfaces server JSON errors and offers Find another edition for books", async ({
  page,
}) => {
  await seedBook(page, {
    id: "archive:restricted-demo",
    title: "Restricted archive book",
    kind: "book",
    creator: "Archive",
    cover: "",
    description: "Original fixture",
    tags: [],
    source: "Internet Archive",
    textUrl: "/api/books/file?source=archive&id=restricted-demo",
    fileType: "epub",
    total: 100,
    unit: "%",
  });
  await page.route("**/api/books/file?**", (route) =>
    route.fulfill({
      status: 400,
      json: {
        error:
          "This archive item requires lending access; choose a public edition.",
      },
    }),
  );
  await page.goto("/read/archive%3Arestricted-demo");
  const alert = page.getByRole("alert");
  await expect(alert).toContainText(
    "This archive item requires lending access; choose a public edition.",
  );
  await expect(alert).not.toContainText("The edition could not be loaded.");
  await alert
    .getByRole("button", { name: "Find another edition", exact: true })
    .click();
  await expect.poll(() => new URL(page.url()).pathname).toBe("/search");
  const params = new URL(page.url()).searchParams;
  expect(params.get("q")).toBe("Restricted archive book");
  expect(params.get("kind")).toBe("book");
});

test("remote PDF JSON errors show the actionable library message", async ({
  page,
}) => {
  await seedBook(page, {
    id: "paper:blocked-pdf",
    title: "Blocked paper",
    kind: "paper",
    creator: "Author",
    cover: "",
    description: "Original fixture",
    tags: [],
    source: "OpenAlex",
    textUrl:
      "/api/opds/file?url=" +
      encodeURIComponent("https://publisher.example/paper.pdf"),
    fileType: "pdf",
    total: 1,
    unit: "papers",
  });
  await page.route("**/api/opds/file?**", (route) =>
    route.fulfill({
      status: 400,
      json: { error: "The publisher PDF moved to an unsafe address." },
    }),
  );
  await page.goto("/read/paper%3Ablocked-pdf");
  await expect(page.getByRole("alert")).toContainText(
    "The publisher PDF moved to an unsafe address.",
  );
  await expect(
    page.getByRole("button", { name: "Find another edition", exact: true }),
  ).toBeVisible();
});

function longEpub() {
  const paragraphs = (prefix: string) =>
    Array.from(
      { length: 34 },
      (_, index) =>
        `<p>${prefix} paragraph ${index + 1}: the quiet garden keeps a lantern beside every window and the cat turns each page slowly.</p>`,
    ).join("");
  const chapter = (title: string, prefix: string) =>
    `<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>${title}</title></head><body><h1>${title}</h1>${paragraphs(prefix)}</body></html>`;
  return zipSync({
    mimetype: strToU8("application/epub+zip"),
    "META-INF/container.xml": strToU8(
      '<container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>',
    ),
    "OEBPS/content.opf": strToU8(
      '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">column-book</dc:identifier><dc:title>Column book</dc:title><dc:language>en</dc:language></metadata><manifest><item id="c1" href="one.xhtml" media-type="application/xhtml+xml"/><item id="c2" href="two.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c1"/><itemref idref="c2"/></spine></package>',
    ),
    "OEBPS/one.xhtml": strToU8(chapter("First lantern", "First chapter")),
    "OEBPS/two.xhtml": strToU8(chapter("Second lantern", "Second chapter")),
  });
}

test("EPUB paginated footer and keyboard step columns before chapters", async ({
  page,
}) => {
  await page.goto("/library");
  await page.getByLabel("Import media files").setInputFiles({
    name: "column-book.epub",
    mimeType: "application/epub+zip",
    buffer: Buffer.from(longEpub()),
  });
  await expect(page.getByRole("status")).toContainText("Ready for offline");
  await page
    .getByRole("button", { name: "Read now column-book", exact: true })
    .click();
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
  const chapterSelect = page.getByLabel("Choose book chapter");
  await expect(chapterSelect).toHaveValue("0");
  await expect(page.locator(".reader-page-count")).toContainText("Page");

  const footerNext = page
    .locator(".reader-footer")
    .getByRole("button", { name: "Next", exact: true });
  await footerNext.click();
  await expect.poll(async () => {
    const value = await pageBar.locator("span").textContent();
    return Number((value || "").split("/")[0].trim());
  }).toBeGreaterThan(1);
  await expect(chapterSelect).toHaveValue("0");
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
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem("mochi.library") || "[]")[0]
            ?.progress || 0,
      ),
    )
    .toBeGreaterThan(0);
  const beforeKey = Number(
    ((await pageBar.locator("span").textContent()) || "")
      .split("/")[0]
      .trim(),
  );
  // Keyboard navigation still works after clicking the footer button.
  await page.keyboard.press("ArrowRight");
  await expect.poll(async () => {
    const value = await pageBar.locator("span").textContent();
    return Number((value || "").split("/")[0].trim());
  }).toBe(beforeKey + 1);

  // Continue to the chapter edge: the next step moves to chapter 2.
  for (let index = 0; index < 20; index++) {
    if ((await chapterSelect.inputValue()) !== "0") break;
    await footerNext.click();
    await page.waitForTimeout(250);
  }
  await expect(chapterSelect).toHaveValue("1");
});
