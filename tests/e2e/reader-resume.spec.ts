import { test, expect, type Page } from "@playwright/test";

test.use({ serviceWorkers: "block" });

const media = {
  id: "mangadex:garden",
  sourceId: "garden",
  mangaSource: "mangadex",
  title: "Garden story",
  kind: "manga",
  creator: "QA",
  description: "Resume fixture",
  source: "MangaDex",
  cover: "",
  tags: [],
  total: 100,
  unit: "%",
};

const entry = (reader: Record<string, unknown>) => ({
  media,
  progress: 40,
  shelf: "In progress",
  favorite: false,
  addedAt: "2026-01-01T00:00:00.000Z",
  reader,
});

async function stubManga(page: Page, pageCount = 4) {
  await page.route("**/api/manga?**", (route) => {
    const params = new URL(route.request().url()).searchParams;
    const action = params.get("action");
    if (action === "details") return route.fulfill({ json: { media } });
    if (action === "chapters")
      return route.fulfill({
        json: {
          chapters: [
            { id: "one", number: "1", title: "One", language: "en", group: "QA" },
            { id: "two", number: "2", title: "Two", language: "en", group: "QA" },
          ],
          next: null,
        },
      });
    return route.fulfill({
      json: {
        pages: Array.from({ length: pageCount }, (_, index) => ({
          index,
          url: "https://uploads.mangadex.org/data/ux/" + (params.get("id") || "one") + "-" + index + ".png",
          width: 800,
          height: 1200,
        })),
      },
    });
  });
  await page.route("**/api/manga/image?**", (route) =>
    route.fulfill({ path: "tests/fixtures/page.png", contentType: "image/png" }),
  );
}

test("unsaved title derives its CTA from history and resumes the exact chapter and page", async ({ page }) => {
  await page.goto("/manga/title/mochi/delivery");
  await expect(page.getByRole("button", { name: /Read chapter 1/ })).toBeVisible();
  await page.locator(".chapter-row").filter({ hasText: "Chapter 2" }).click();
  await expect(page).toHaveURL(/\/read\/manga\/mochi\/delivery\/train$/);
  await expect(page.getByAltText("Manga page 1", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Next page", exact: true }).click();
  await expect(page.getByAltText("Manga page 2", { exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(() => {
    const history = JSON.parse(localStorage.getItem("mochi.history") || "[]");
    return history.find((item: any) => item.mediaId === "mochi:delivery")?.reader?.page;
  })).toBe(1);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("mochi.library") || "[]").some((e: any) => e.media.id === "mochi:delivery"))).toBe(false);
  await page.getByRole("button", { name: "Back to chapters", exact: true }).click();
  const cta = page.getByRole("button", { name: /Resume chapter 2.*page 2/ });
  await expect(cta).toBeVisible();
  await cta.click();
  await expect(page).toHaveURL(/\/read\/manga\/mochi\/delivery\/train$/);
  await expect(page.getByAltText("Manga page 2", { exact: true })).toBeVisible();
});

test("synced entry.reader.page wins over the cleared local position and is written back", async ({ page }) => {
  await stubManga(page);
  await page.addInitScript((seed) => {
    localStorage.setItem("mochi.library", JSON.stringify([seed]));
    localStorage.setItem("manga:mangadex:one:position", "0");
  }, entry({ source: "mangadex", mangaId: "garden", chapterId: "one", page: 2 }));
  await page.goto("/read/manga/mangadex/garden/one");
  await expect(page.getByAltText("Manga page 3", { exact: true })).toBeVisible();
  await expect(page.locator(".reader-page-count-label")).toContainText("Page 3");
  await expect.poll(() => page.evaluate(() => localStorage.getItem("manga:mangadex:one:position"))).toBe("2");
});

test("durable comic anchor resolves the saved page by content fingerprint", async ({ page }) => {
  await stubManga(page, 3);
  const target = "a".repeat(64);
  const other = "c".repeat(64);
  await page.addInitScript(({ seed, target, other }) => {
    localStorage.setItem("mochi.library", JSON.stringify([seed]));
    localStorage.setItem("manga:mangadex:one:position", "0");
    localStorage.setItem("mochi.anchors.v1", JSON.stringify({
      "mangadex:garden": [{
        v: 1,
        id: "anchor-1",
        mediaId: "mangadex:garden",
        format: "comic",
        page: 2,
        fingerprint: target,
        createdAt: "2026-01-01T00:00:00.000Z",
      }],
    }));
  }, {
    seed: entry({ source: "mangadex", mangaId: "garden", chapterId: "one", page: 2, anchor: { id: "anchor-1", v: 1, format: "comic" } }),
    target,
    other,
  });
  await page.route("**/api/image-hash?**", (route) => {
    const targetUrl = new URL(route.request().url()).searchParams.get("url") || "";
    const fingerprint = targetUrl.includes("-0.png") ? target : targetUrl.includes("-2.png") ? other : "b".repeat(64);
    return route.fulfill({ json: { sha256: fingerprint } });
  });
  await page.goto("/read/manga/mangadex/garden/one");
  await expect(page.getByAltText("Manga page 1", { exact: true })).toBeVisible();
  await expect(page.locator(".reader-page-count-label")).toContainText("Page 1");
});

test("a stored chapter that is gone falls back to the first available chapter", async ({ page }) => {
  await stubManga(page);
  await page.addInitScript((seed) => {
    localStorage.setItem("mochi.library", JSON.stringify([seed]));
  }, entry({ source: "mangadex", mangaId: "garden", chapterId: "gone", page: 4 }));
  await page.goto("/manga/title/mangadex/garden");
  const cta = page.getByRole("button", { name: /Read chapter 1/ });
  await expect(cta).toBeVisible();
  await cta.click();
  await expect(page).toHaveURL(/\/read\/manga\/mangadex\/garden\/one$/);
  await expect(page.getByAltText("Manga page 1", { exact: true })).toBeVisible();
});
