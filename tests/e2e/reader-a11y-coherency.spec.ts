import { test, expect, type Page } from "@playwright/test";

test.use({ serviceWorkers: "block" });

async function importAndOpen(page: Page, file: string) {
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

async function touchGesture(
  page: Page,
  selector: string,
  from: { x: number; y: number },
  to: { x: number; y: number },
) {
  await page.locator(selector).first().evaluate(
    (node, points) => {
      const rect = node.getBoundingClientRect();
      const x1 = rect.left + rect.width * points.from.x;
      const y1 = rect.top + rect.height * points.from.y;
      const x2 = rect.left + rect.width * points.to.x;
      const y2 = rect.top + rect.height * points.to.y;
      const init = (x: number, y: number, buttons: number) => ({
        bubbles: true,
        cancelable: true,
        pointerId: 41,
        pointerType: "touch",
        isPrimary: true,
        clientX: x,
        clientY: y,
        buttons,
      });
      node.dispatchEvent(new PointerEvent("pointerdown", init(x1, y1, 1)));
      node.dispatchEvent(new PointerEvent("pointerup", init(x2, y2, 0)));
    },
    { from, to },
  );
}

test("PDF text layer is exposed to assistive tech and keyboard/tap navigation works", async ({
  page,
}) => {
  test.setTimeout(120000);
  await importAndOpen(page, "little.pdf");
  const pageField = page.getByLabel("PDF page", { exact: true });
  await expect(pageField).toHaveValue("1");
  const layer = page.locator(".pdf-text-layer").first();
  await expect
    .poll(async () => (await layer.textContent()) || "", { timeout: 60000 })
    .toContain("little");
  // The visual text layer stays in the accessibility tree and selectable.
  await expect(layer).not.toHaveAttribute("aria-hidden", "true");
  await expect(layer).toHaveAttribute("role", "group");
  await expect(layer).toHaveAttribute("aria-label", "PDF page 1 text");
  await expect(
    page.getByRole("img", { name: "PDF page 1", exact: true }),
  ).toBeVisible();

  // Arrow/Home/End navigation keeps working while a toolbar button has focus.
  const zoomIn = page.getByRole("button", { name: "Zoom PDF in" });
  await zoomIn.focus();
  await page.keyboard.press("End");
  await expect(pageField).toHaveValue("2");
  await page.keyboard.press("Home");
  await expect(pageField).toHaveValue("1");

  // Touch tap zones turn pages in the single-page layout.
  await touchGesture(
    page,
    ".pdf-canvas-scroll",
    { x: 0.9, y: 0.5 },
    { x: 0.9, y: 0.5 },
  );
  await expect(pageField).toHaveValue("2");
  await touchGesture(
    page,
    ".pdf-canvas-scroll",
    { x: 0.1, y: 0.5 },
    { x: 0.1, y: 0.5 },
  );
  await expect(pageField).toHaveValue("1");

  // F toggles immersive controls.
  await page.keyboard.press("f");
  await expect(page.locator(".file-reader")).toHaveClass(/chrome-hidden/);
  await page.keyboard.press("f");
  await expect(page.locator(".file-reader")).not.toHaveClass(/chrome-hidden/);
});

test("Mark complete keeps the reader open and shows a completed state", async ({
  page,
}) => {
  await importAndOpen(page, "little.pdf");
  await expect(page.getByLabel("PDF page", { exact: true })).toBeVisible();
  await page
    .getByRole("button", { name: "Mark complete", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Completed", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".pdf-book")).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: /complete/i })).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem("mochi.library") || "[]")[0]
            ?.shelf,
      ),
    )
    .toBe("Completed");
});

test("Reading settings is a focus-trapped dialog that restores focus on Escape", async ({
  page,
}) => {
  await importAndOpen(page, "little-book.epub");
  await expect(
    page.frameLocator(".epub-reader iframe").getByText("A tiny EPUB adventure"),
  ).toBeVisible();
  const trigger = page.getByRole("button", {
    name: "Reading settings",
    exact: true,
  });
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "Reading settings" });
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute("aria-modal", "true");
  const close = dialog.getByRole("button", {
    name: "Close reading settings",
    exact: true,
  });
  await expect(close).toBeFocused();

  // Tabbing from the last control wraps inside the dialog.
  const last = dialog.getByLabel("Reading width", { exact: true });
  await last.focus();
  await page.keyboard.press("Tab");
  await expect(close).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(last).toBeFocused();

  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test("TXT touch taps and swipes turn pages but selections and vertical scrolling win", async ({
  page,
}) => {
  const text = Array.from(
    { length: 180 },
    (_, index) =>
      `Paragraph ${index + 1}: a quiet paragraph with enough words to fill the page and keep scrolling.\n\n`,
  ).join("");
  await page.addInitScript(() => {
    localStorage.setItem(
      "mochi.library",
      JSON.stringify([
        {
          media: {
            id: "qa:touch-text",
            title: "Touch book",
            kind: "book",
            creator: "QA",
            cover: "",
            description: "Original fixture",
            tags: [],
            source: "QA",
            textUrl: "https://books.mochi.test/touch.txt",
            fileType: "txt",
            total: 3,
            unit: "pages",
          },
          progress: 0,
          shelf: "Planned",
          favorite: false,
          addedAt: "2026-10-12T00:00:00Z",
        },
      ]),
    );
  });
  await page.route("https://books.mochi.test/touch.txt", (route) =>
    route.fulfill({
      body: text,
      contentType: "text/plain",
      headers: { "Access-Control-Allow-Origin": "*" },
    }),
  );
  await page.goto("/read/qa%3Atouch-text");
  const reader = page.locator(".text-reader");
  await expect(reader).toContainText("quiet paragraph");
  const pageCount = page.locator(".reader-page-count");
  await expect(pageCount).toContainText("1 of");
  const firstPageLabel = (await pageCount.textContent()) || "";
  const firstPageText = (await reader.textContent()) || "";

  // Horizontal swipe left advances a page.
  await touchGesture(
    page,
    ".text-reader",
    { x: 0.75, y: 0.5 },
    { x: 0.3, y: 0.5 },
  );
  await expect
    .poll(async () => (await pageCount.textContent()) || "")
    .not.toBe(firstPageLabel);
  await expect
    .poll(async () => (await reader.textContent()) || "")
    .not.toBe(firstPageText);
  // Edge tap on the left goes back.
  await touchGesture(
    page,
    ".text-reader",
    { x: 0.08, y: 0.5 },
    { x: 0.08, y: 0.5 },
  );
  await expect
    .poll(async () => (await pageCount.textContent()) || "")
    .toBe(firstPageLabel);

  // An active text selection prevents accidental page turns.
  await reader.evaluate((node) => {
    const range = document.createRange();
    range.selectNodeContents(node);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  });
  await touchGesture(
    page,
    ".text-reader",
    { x: 0.92, y: 0.5 },
    { x: 0.92, y: 0.5 },
  );
  await expect(pageCount).toHaveText(firstPageLabel);
  await page.evaluate(() => window.getSelection()?.removeAllRanges());

  // Vertical swipes never turn the page.
  await touchGesture(
    page,
    ".text-reader",
    { x: 0.5, y: 0.65 },
    { x: 0.52, y: 0.25 },
  );
  await expect(pageCount).toHaveText(firstPageLabel);
});

test("comic paged mode supports touch edge taps with labelled controls", async ({
  page,
}) => {
  await importAndOpen(page, "little-comic.cbz");
  await expect(
    page.getByAltText("Comic page 1", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("group", { name: "Comic controls", exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel("Comic layout", { exact: true })).toBeVisible();
  await touchGesture(
    page,
    ".zoom-surface",
    { x: 0.9, y: 0.5 },
    { x: 0.9, y: 0.5 },
  );
  await expect(
    page.getByAltText("Comic page 2", { exact: true }),
  ).toBeVisible();
  await touchGesture(
    page,
    ".zoom-surface",
    { x: 0.1, y: 0.5 },
    { x: 0.1, y: 0.5 },
  );
  await expect(
    page.getByAltText("Comic page 1", { exact: true }),
  ).toBeVisible();
});
