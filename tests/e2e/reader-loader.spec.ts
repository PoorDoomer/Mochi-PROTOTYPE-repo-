import { test, expect } from "@playwright/test";

test.use({ serviceWorkers: "block" });

test("slow paged turns keep the previous page visible and show a loading indicator", async ({
  page,
  context,
}) => {
  await context.route("**/api/manga?**", (route) => {
    const params = new URL(route.request().url()).searchParams;
    const action = params.get("action");
    if (action === "details")
      return route.fulfill({
        json: {
          media: {
            id: "asura:loader-qa",
            sourceId: "loader-qa",
            mangaSource: "asura",
            title: "Loader QA",
            kind: "manga",
            creator: "QA",
            source: "Asura",
            cover: "",
            year: 2026,
            description: "",
            tags: [],
            total: 100,
            unit: "%",
          },
        },
      });
    if (action === "chapters")
      return route.fulfill({
        json: {
          chapters: [
            { id: "one", number: "1", title: "", language: "en", group: "QA" },
          ],
          next: null,
        },
      });
    return route.fulfill({
      json: {
        pages: [0, 1, 2].map((index) => ({
          url:
            "https://cdn.asurascans.com/asura-images/chapters/loader-" +
            index +
            ".png",
          index,
          width: 192,
          height: 192,
        })),
      },
    });
  });
  await context.route("**/api/manga/image?**", async (route) => {
    const target = decodeURIComponent(route.request().url());
    if (target.includes("loader-1.png")) {
      await new Promise((resolve) => setTimeout(resolve, 1400));
    }
    await route.fulfill({
      path: "public/icon-192.png",
      contentType: "image/png",
    });
  });
  await page.goto("/read/manga/asura/loader-qa/one");
  await expect
    .poll(() =>
      page
        .getByAltText("Manga page 1", { exact: true })
        .evaluate((image: HTMLImageElement) => image.naturalWidth),
    )
    .toBeGreaterThan(0);
  await page.getByRole("button", { name: "Next page", exact: true }).click();
  await expect(page.locator(".paged-turn-loader")).toBeVisible({
    timeout: 3000,
  });
  await expect(page.locator(".paged-turn-loader")).toContainText(
    "Loading page 2",
  );
  // The old page remains readable instead of flashing a blank skeleton.
  await expect(page.getByAltText("Manga page 1", { exact: true })).toBeVisible();
  await expect
    .poll(
      () =>
        page
          .getByAltText("Manga page 2", { exact: true })
          .evaluate((image: HTMLImageElement) => image.naturalWidth),
      { timeout: 10000 },
    )
    .toBeGreaterThan(0);
  await expect(page.locator(".paged-turn-loader")).toHaveCount(0);
  // Going back to an already-loaded page is instant and shows no long loader.
  await page.getByRole("button", { name: "Previous page", exact: true }).click();
  await expect(page.getByAltText("Manga page 1", { exact: true })).toBeVisible();
  await page.waitForTimeout(250);
  await expect(page.locator(".paged-turn-loader")).toHaveCount(0);
});
