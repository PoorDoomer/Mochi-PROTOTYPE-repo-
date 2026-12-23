import { test, expect, type Page } from "@playwright/test";

test.use({ serviceWorkers: "block" });

async function stubTwoChapters(page: Page, slowSecond: boolean) {
  await page.route("**/api/manga?**", async (route) => {
    const params = new URL(route.request().url()).searchParams;
    const action = params.get("action");
    if (action === "details")
      return route.fulfill({
        json: {
          media: {
            id: "mangadex:garden", sourceId: "garden", mangaSource: "mangadex",
            title: "Garden story", kind: "manga", creator: "QA",
            description: "Transition fixture", source: "MangaDex", cover: "",
            tags: [], total: 100, unit: "%",
          },
        },
      });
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
    const chapter = params.get("id") || "one";
    if (slowSecond && chapter === "two") await new Promise((resolve) => setTimeout(resolve, 550));
    return route.fulfill({
      json: {
        pages: Array.from({ length: 10 }, (_, index) => ({
          index,
          url: "https://uploads.mangadex.org/data/ux/" + chapter + "-" + index + ".png",
          width: 800,
          height: 1200,
        })),
      },
    });
  });
  await page.route("**/api/manga/image?**", async (route) => {
    const target = decodeURIComponent(route.request().url());
    if (slowSecond && target.includes("two-0.png")) await new Promise((resolve) => setTimeout(resolve, 650));
    await route.fulfill({ path: "tests/fixtures/page.png", contentType: "image/png" });
  });
}

test("warm chapter switch keeps the previous page, avoids full/route loaders and swaps in place", async ({ page }) => {
  await stubTwoChapters(page, true);
  await page.goto("/read/manga/mangadex/garden/one");
  const reader = page.locator(".manga-reader");
  await expect(page.getByAltText("Manga page 1", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Next page", exact: true }).click();
  await expect.poll(() => page.getByAltText("Manga page 2", { exact: true }).evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  await reader.evaluate((node) => {
    (window as any).__readerNode = node;
    (window as any).__probe = { genericLoader: false, routeLoader: false, pendingSeen: false };
    const probe = (window as any).__probe;
    new MutationObserver(() => {
      if (document.querySelector(".manga-reader-loading")) probe.genericLoader = true;
      if (document.querySelector(".reader-boot, .loading-garden, .manga-reader .media-loading-screen")) probe.routeLoader = true;
      if (document.querySelector(".manga-chapter-pending")) probe.pendingSeen = true;
    }).observe(document.body, { subtree: true, childList: true });
  });
  await page.getByRole("button", { name: "Next chapter", exact: true }).click();
  await expect(page.locator(".manga-chapter-pending")).toBeVisible();
  await expect(page.getByAltText("Manga page 2", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => (window as any).__probe)).toEqual({ genericLoader: false, routeLoader: false, pendingSeen: true });
  await expect.poll(() => page.getByAltText("Manga page 1", { exact: true }).evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  await expect(page).toHaveURL(/\/two$/);
  await expect(reader.locator(".reader-title span")).toContainText("Chapter 2");
  expect(await page.evaluate(() => (window as any).__readerNode === document.querySelector(".manga-reader"))).toBe(true);
  expect(await page.evaluate(() => (window as any).__probe)).toEqual({ genericLoader: false, routeLoader: false, pendingSeen: true });

  await page.getByLabel("Choose chapter", { exact: true }).selectOption("one");
  await expect(page).toHaveURL(/\/one$/);
  await expect(reader.locator(".reader-title span")).toContainText("Chapter 1");
  expect(await page.evaluate(() => (window as any).__readerNode === document.querySelector(".manga-reader"))).toBe(true);
});

test("in-place chapter switch keeps fullscreen, zoom and hidden chrome", async ({ page }) => {
  await page.goto("/read/manga/mochi/delivery/letter");
  const reader = page.locator(".manga-reader");
  await expect(page.getByAltText("Manga page 1", { exact: true })).toBeVisible();
  await expect(reader).toHaveText(/The Last Delivery/);
  await page.getByRole("button", { name: "Zoom in", exact: true }).click();
  await expect(page.locator(".zoom-layer")).toHaveAttribute("style", /scale\(1\.25\)/);
  await reader.evaluate((node) => ((window as any).__readerNode = node));
  await page.getByRole("button", { name: "Fullscreen reader", exact: true }).click();
  await expect(reader).toHaveClass(/chrome-hidden/);
  await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);
  await page.keyboard.press("n");
  await expect(page).toHaveURL(/\/train$/);
  await expect(reader.locator(".reader-title span")).toContainText("Chapter 2");
  await expect.poll(() => page.getByAltText("Manga page 1", { exact: true }).evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  expect(await page.evaluate(() => (window as any).__readerNode === document.querySelector(".manga-reader"))).toBe(true);
  expect(await page.evaluate(() => document.fullscreenElement === document.querySelector(".manga-reader"))).toBe(true);
  await expect(reader).toHaveClass(/chrome-hidden/);
  await expect(page.locator(".zoom-layer")).toHaveAttribute("style", /scale\(1\.25\)/);
});

test("cold reader route uses the full-bleed boot surface instead of the generic route loader", async ({ page }) => {
  await page.route("**/assets/MangaReader-*.js", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 700));
    await route.continue();
  });
  await page.goto("/read/manga/mochi/delivery/letter");
  const boot = page.locator(".reader-boot");
  await expect(boot).toBeVisible();
  await expect(boot).toHaveAttribute("role", "status");
  await expect(page.locator(".loading-garden")).toHaveCount(0);
  const box = await boot.boundingBox();
  expect(box?.width).toBeGreaterThanOrEqual(390);
  expect(box?.height).toBeGreaterThanOrEqual(800);
  await expect(page.locator(".manga-reader")).toBeVisible();
  await expect(boot).toHaveCount(0);
});
