import { test, expect, type Page } from "@playwright/test";

test.setTimeout(90000);

async function stubChapter(page: Page, title: string, chapter: string) {
  await page.route("**/api/manga?**", (route) => {
    const params = new URL(route.request().url()).searchParams;
    const action = params.get("action");
    if (action === "details")
      return route.fulfill({
        json: {
          media: {
            id: "mangadex:garden", sourceId: "garden", mangaSource: "mangadex",
            title, kind: "manga", creator: "QA", description: "Offline fixture",
            source: "MangaDex", cover: "", tags: [], total: 100, unit: "%",
            languages: ["en"],
          },
        },
      });
    if (action === "chapters")
      return route.fulfill({
        json: {
          chapters: [{ id: chapter, number: "1", title: "One", language: "en", group: "QA" }],
          next: null,
        },
      });
    return route.fulfill({
      json: {
        pages: [0, 1].map((index) => ({
          index,
          url: "https://uploads.mangadex.org/data/ux/" + chapter + "-" + index + ".png",
          width: 800,
          height: 1200,
        })),
      },
    });
  });
  await page.route("**/api/manga/image?**", (route) =>
    route.fulfill({ path: "tests/fixtures/page.png", contentType: "image/png" }),
  );
  await page.route("**/api/image-meta?**", (route) => route.fulfill({ json: { items: [] } }));
}

test("a PDF saved for offline opens its first page offline with the precached worker", async ({ page, context }) => {
  await page.addInitScript(() => {
    localStorage.setItem("mochi.library", JSON.stringify([{
      media: {
        id: "paper:saved-pdf", title: "Saved paper", kind: "paper", creator: "QA",
        cover: "", year: 2026, description: "Offline PDF fixture", tags: [],
        source: "QA", total: 2, unit: "pages", fileType: "pdf",
        textUrl: "https://books.mochi.test/saved.pdf",
      },
      progress: 0, shelf: "Planned", favorite: false, addedAt: "2026-01-01T00:00:00.000Z",
    }]));
  });
  await page.route("https://books.mochi.test/saved.pdf", (route) =>
    route.fulfill({
      path: "tests/fixtures/little.pdf",
      contentType: "application/pdf",
      headers: { "Access-Control-Allow-Origin": "*" },
    }),
  );
  await page.goto("/title/paper%3Asaved-pdf");
  await page.getByRole("button", { name: "Save for offline", exact: true }).click();
  await expect(page.getByText("Available offline", { exact: true })).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  const cached = await page.evaluate(async () => {
    const names = await caches.keys();
    let worker = false;
    let themeBoot = false;
    for (const name of names) {
      const cache = await caches.open(name);
      for (const request of await cache.keys()) {
        const path = new URL(request.url).pathname;
        if (/\/assets\/pdf\.worker[^/]*\.mjs$/i.test(path)) worker = true;
        if (path === "/theme-boot.js") themeBoot = true;
      }
    }
    return { worker, themeBoot };
  });
  expect(cached.worker).toBe(true);
  expect(cached.themeBoot).toBe(true);
  await context.setOffline(true);
  await page.goto("/read/paper%3Asaved-pdf");
  await expect(page.getByLabel("PDF page", { exact: true })).toHaveValue("1");
  await expect(page.locator('[data-pdf-page="0"]')).toHaveClass(/is-ready/, { timeout: 20000 });
  const layer = page.locator(".pdf-text-layer").first();
  await expect.poll(async () => (await layer.textContent()) || "", { timeout: 20000 }).toContain("little");
  await expect(page.getByRole("alert")).toHaveCount(0);
  await context.setOffline(false);
});

test("a direct reader chapter save appears in Downloads and passes the offline check", async ({ page }) => {
  await stubChapter(page, "Garden story", "one");
  await page.goto("/read/manga/mangadex/garden/one");
  await expect(page.getByAltText("Manga page 1", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Reader settings", exact: true }).click();
  await page.getByRole("button", { name: "Download chapter", exact: true }).click();
  await expect(page.getByRole("button", { name: "Saved offline", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Close reader settings", exact: true }).click();
  await page.goto("/downloads");
  await expect(page.locator(".download-queue .pill").filter({ hasText: "complete" })).toHaveCount(1);
  await expect(page.locator("body")).toContainText("Garden story");
  await page.getByRole("button", { name: "Check offline files", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: /passed the file check/ })).toContainText("All 1");
});

test("a downloaded later-batch chapter stays visible on the title page offline", async ({ page, context }) => {
  const chapterId = (n: number) => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
  const row = (n: number) => ({
    id: chapterId(n), number: String(n), title: "Story " + n, language: "en", group: "Test",
  });
  await page.route("**/api/manga?**", (route) => {
    const params = new URL(route.request().url()).searchParams;
    const action = params.get("action");
    if (action === "details")
      return route.fulfill({
        json: {
          media: {
            id: "mangadex:long", sourceId: "long", mangaSource: "mangadex",
            title: "A long manga", kind: "manga", creator: "QA", description: "",
            source: "MangaDex", cover: "", tags: [], total: 100, unit: "%", languages: ["en"],
          },
        },
      });
    if (action === "chapters") {
      const offset = Number(params.get("offset") || 0);
      return route.fulfill({
        json: offset === 100
          ? { chapters: [row(101), row(102)], next: null }
          : { chapters: Array.from({ length: 100 }, (_, i) => row(i + 1)), next: 100 },
      });
    }
    return route.fulfill({
      json: { pages: [{ index: 0, url: "https://uploads.mangadex.org/data/ux/long.png", width: 800, height: 1200 }] },
    });
  });
  await page.route("**/api/manga/image?**", (route) =>
    route.fulfill({ path: "tests/fixtures/page.png", contentType: "image/png" }),
  );
  await page.goto("/manga/title/mangadex/long");
  await page.getByLabel("Find a chapter").fill("100");
  await page.locator(".chapter-row").click();
  await expect(page.locator(".immersive-header")).toContainText("Chapter 100");
  await page.getByRole("button", { name: "Next chapter", exact: true }).click();
  await expect(page.locator(".immersive-header")).toContainText("Chapter 101");
  await page.getByRole("button", { name: "Back to chapters", exact: true }).click();
  await page.getByRole("button", { name: "Load more chapters", exact: true }).click();
  await page.getByLabel("Find a chapter").fill("102");
  await page.locator(".chapter-row").click();
  await expect(page.locator(".immersive-header")).toContainText("Chapter 102");
  await page.getByRole("button", { name: "Reader settings", exact: true }).click();
  await page.getByRole("button", { name: "Download chapter", exact: true }).click();
  await expect(page.getByRole("button", { name: "Saved offline", exact: true })).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await context.setOffline(true);
  await page.getByRole("button", { name: "Close reader settings", exact: true }).click();
  await page.getByRole("button", { name: "Back to chapters", exact: true }).click();
  await expect(page.locator(".chapter-row")).toHaveCount(1);
  await expect(page.locator(".chapter-row")).toContainText("Chapter 102");
  await page.locator(".chapter-row").click();
  await expect.poll(() => page.getByAltText("Manga page 1", { exact: true }).evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  await context.setOffline(false);
});
