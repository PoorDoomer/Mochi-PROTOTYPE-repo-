import { test, expect, type Page } from "@playwright/test";

test.use({ serviceWorkers: "block" });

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
        pointerId: 52,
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

test("CBZ supports RTL direction, smart spreads and vertical strip zoom", async ({
  page,
}) => {
  await page.goto("/library");
  await page
    .getByLabel("Import media files")
    .setInputFiles("tests/fixtures/little-comic.cbz");
  await expect(page.getByRole("status")).toContainText("Ready for offline");
  await page
    .getByRole("button", { name: "Read now little-comic", exact: true })
    .click();
  const reader = page.locator(".comic-reader");
  await expect(reader).toHaveAttribute("data-comic-total-pages", /.+/);
  await expect(
    page.getByAltText("Comic page 1", { exact: true }),
  ).toBeVisible();
  await page
    .getByLabel("Comic reading direction", { exact: true })
    .selectOption("rtl");
  await expect(reader).toHaveAttribute("data-comic-direction", "rtl");
  // RTL: tapping the left edge advances to the next page.
  await touchGesture(
    page,
    ".zoom-surface",
    { x: 0.08, y: 0.5 },
    { x: 0.08, y: 0.5 },
  );
  await expect(
    page.getByAltText("Comic page 2", { exact: true }),
  ).toBeVisible();
  if ((page.viewportSize()?.width || 0) > 900) {
    await page
      .getByRole("checkbox", {
        name: "Double-page comic spreads on wide screens",
      })
      .check();
    await expect(page.locator(".comic-spread")).toHaveClass(/rtl/);
    await expect
      .poll(() => page.locator(".comic-spread img").count())
      .toBeGreaterThan(0);
  }
  await page
    .getByLabel("Comic layout", { exact: true })
    .selectOption("vertical");
  await expect(page.locator(".comic-strip")).toBeVisible();
  await expect(page.locator(".zoom-surface-strip")).toBeVisible();
  await page.getByRole("button", { name: "Zoom in", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Reset zoom", exact: true }),
  ).toHaveText("125%");
  await expect(page.locator(".comic-strip")).toBeVisible();
});

test("manga chapter end keeps the reader open with rating, favorite and continue", async ({
  page,
}) => {
  await page.goto("/read/manga/mochi/delivery/letter");
  const reader = page.locator(".manga-reader");
  await expect(reader.locator(".reader-title h1")).toHaveText(
    "The Last Delivery",
  );
  for (let i = 0; i < 2; i++)
    await page.getByRole("button", { name: "Next page", exact: true }).click();
  const end = page.locator(".chapter-end");
  await expect(end).toBeVisible();
  await expect(end).toContainText("A chapter well spent");
  const rated = end.getByRole("button", { name: /Rate The Last Delivery 4 of 5/i });
  await rated.click();
  // Unsaved titles can be saved right from the end card, then favorited.
  const save = end.getByRole("button", { name: "Save to library", exact: true });
  if (await save.count()) await save.click();
  const favorite = end.getByRole("button", { name: /Add favorite/i });
  await expect(favorite).toBeVisible();
  await favorite.click();
  await expect(end.getByRole("button", { name: /Remove favorite/i })).toBeVisible();
  await expect(
    end.getByRole("button", { name: "Continue to chapter 2", exact: true }),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/letter$/);
  await expect(page.locator(".manga-reader")).toBeVisible();
});

test("reader holds a screen wake lock and releases it on leave", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const stats = { requests: 0, releases: 0, type: "" };
    (window as any).__wakeStats = stats;
    Object.defineProperty(navigator, "wakeLock", {
      configurable: true,
      value: {
        request: async (type: string) => {
          stats.requests++;
          stats.type = type;
          return {
            addEventListener() {},
            release: async () => {
              stats.releases++;
            },
          };
        },
      },
    });
    localStorage.setItem(
      "mochi.library",
      JSON.stringify([
        {
          media: {
            id: "qa:wake-book",
            title: "Wake book",
            kind: "book",
            creator: "QA",
            cover: "",
            description: "fixture",
            tags: [],
            source: "QA",
            textUrl: "https://books.mochi.test/wake.txt",
            fileType: "txt",
            total: 1,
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
  await page.route("https://books.mochi.test/wake.txt", (route) =>
    route.fulfill({
      body: "A quiet lantern waits beside the window.",
      contentType: "text/plain",
      headers: { "Access-Control-Allow-Origin": "*" },
    }),
  );
  await page.goto("/read/qa%3Awake-book");
  await expect(page.locator(".text-reader")).toContainText("quiet lantern");
  await expect
    .poll(() =>
      page.evaluate(() => (window as any).__wakeStats),
    )
    .toMatchObject({ requests: 1, type: "screen" });
  await page
    .locator(".immersive-header")
    .getByRole("button", { name: "Back to library", exact: true })
    .click();
  await expect
    .poll(() => page.evaluate(() => (window as any).__wakeStats.releases))
    .toBeGreaterThan(0);
});
