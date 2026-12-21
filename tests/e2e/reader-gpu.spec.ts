import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";

test.use({ serviceWorkers: "block" });

test("zooming upgrades the page to the worker-decoded GPU canvas overlay", async ({
  page,
  context,
}) => {
  const png = await readFile("public/icon-192.png");
  await context.route("**/api/manga?**", (route) => {
    const params = new URL(route.request().url()).searchParams;
    const action = params.get("action");
    if (action === "details")
      return route.fulfill({
        json: {
          media: {
            id: "asura:gpu-qa",
            sourceId: "gpu-qa",
            mangaSource: "asura",
            title: "GPU QA",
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
        pages: [
          {
            url: "https://cdn.asurascans.com/asura-images/chapters/gpu-0.png",
            index: 0,
            width: 192,
            height: 192,
          },
          {
            url: "https://cdn.asurascans.com/asura-images/chapters/gpu-1.png",
            index: 1,
            width: 192,
            height: 192,
          },
        ],
      },
    });
  });
  await context.route("**/api/manga/image?**", (route) =>
    route.fulfill({
      path: "public/icon-192.png",
      contentType: "image/png",
    }),
  );
  await page.goto("/read/manga/asura/gpu-qa/one");
  await expect
    .poll(() =>
      page
        .getByAltText("Manga page 1", { exact: true })
        .evaluate((image: HTMLImageElement) => image.naturalWidth),
    )
    .toBeGreaterThan(0);
  const zoomIn = page.getByRole("button", { name: "Zoom in", exact: true });
  await zoomIn.click();
  await zoomIn.click();
  const overlay = page.locator(".manga-page-gpu").first();
  await expect(overlay).toHaveAttribute("data-decoded", /webgl2|2d/, {
    timeout: 15000,
  });
  await expect(overlay).toHaveClass(/is-ready/);
  expect(await overlay.evaluate((c: HTMLCanvasElement) => c.width)).toBe(192);
  await page.getByRole("button", { name: "Reset zoom" }).click();
  await expect(page.locator(".manga-page-gpu")).toHaveCount(0);
  // Silence unused variable notice in TS test harness.
  expect(png.length).toBeGreaterThan(0);
});
