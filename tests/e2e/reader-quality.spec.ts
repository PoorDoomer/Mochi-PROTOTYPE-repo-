import { test, expect, type Page } from "@playwright/test";

test.use({ serviceWorkers: "block" });

type ImageRequest = { url: string; w: string | null; quality: string | null; format: string | null };

async function stubManga(page: Page, svg?: string) {
  const requests: ImageRequest[] = [];
  await page.route("**/api/manga?**", (route) => {
    const params = new URL(route.request().url()).searchParams;
    const action = params.get("action");
    if (action === "details")
      return route.fulfill({
        json: {
          media: {
            id: "mangadex:garden", sourceId: "garden", mangaSource: "mangadex",
            title: "Garden story", kind: "manga", creator: "QA",
            description: "Quality fixture", source: "MangaDex", cover: "",
            tags: [], total: 100, unit: "%",
          },
        },
      });
    if (action === "chapters")
      return route.fulfill({
        json: {
          chapters: [{ id: "one", number: "1", title: "One", language: "en", group: "QA" }],
          next: null,
        },
      });
    return route.fulfill({
      json: {
        pages: [0, 1, 2].map((index) => ({
          index,
          url: "https://uploads.mangadex.org/data/ux/" + (params.get("id") || "one") + "-" + index + ".png",
          width: 800,
          height: 1200,
        })),
      },
    });
  });
  await page.route("**/api/manga/image?**", (route) => {
    const target = new URL(route.request().url());
    requests.push({
      url: target.searchParams.get("url") || "",
      w: target.searchParams.get("w"),
      quality: target.searchParams.get("quality"),
      format: target.searchParams.get("format"),
    });
    if (svg) return route.fulfill({ body: svg, contentType: "image/svg+xml" });
    return route.fulfill({ path: "tests/fixtures/page.png", contentType: "image/png" });
  });
  return requests;
}

const prefs = (quality: string) =>
  JSON.stringify({ mode: "paged", autoLayout: false, direction: "rtl", fit: "height", width: 900, quality, qualityVersion: 2 });

const waitFirstPage = (page: Page) =>
  expect.poll(() => page.getByAltText("Manga page 1", { exact: true }).evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);

test.describe("high-DPI request sizing", () => {
  test.use({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2.625, isMobile: true, hasTouch: true });
  test("DPR 2.625 requests at least physical display width in 16px steps", async ({ page }) => {
    const requests = await stubManga(page);
    await page.goto("/read/manga/mangadex/garden/one");
    await waitFirstPage(page);
    const first = requests.find((item) => item.url.includes("one-0.png"));
    expect(first).toBeTruthy();
    expect(first!.quality).toBe("auto");
    expect(first!.format).toBeNull();
    const width = Number(first!.w);
    expect(width).toBeGreaterThanOrEqual(Math.floor(412 * 2.625));
    expect(width % 16).toBe(0);
  });
});

test.describe("DPR 3.5 request sizing", () => {
  test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3.5, isMobile: true, hasTouch: true });
  test("DPR 3.5 requests physical width rather than the old 2x cap", async ({ page }) => {
    const requests = await stubManga(page);
    await page.goto("/read/manga/mangadex/garden/one");
    await waitFirstPage(page);
    const first = requests.find((item) => item.url.includes("one-0.png"));
    expect(Number(first!.w)).toBeGreaterThanOrEqual(Math.floor(390 * 3.5) - 16);
    expect(Number(first!.w)).toBeGreaterThan(390 * 2 + 100);
    expect(Number(first!.w) % 16).toBe(0);
  });
});

test("Auto, High, Data saver and Original request the expected tier and format params", async ({ page }) => {
  const requests = await stubManga(page);
  await page.goto("/");
  await page.evaluate((v) => localStorage.setItem("mochi.manga.reader", v), prefs("auto"));
  await page.goto("/read/manga/mangadex/garden/one");
  await waitFirstPage(page);
  expect(requests.find((r) => r.url.includes("one-0.png"))).toMatchObject({ quality: "auto" });

  requests.length = 0;
  await page.evaluate((v) => localStorage.setItem("mochi.manga.reader", v), prefs("high"));
  await page.reload();
  await waitFirstPage(page);
  const high = requests.find((r) => r.url.includes("one-0.png"));
  expect(high).toMatchObject({ quality: "high" });
  expect(Number(high!.w)).toBeGreaterThan(0);

  requests.length = 0;
  await page.evaluate((v) => localStorage.setItem("mochi.manga.reader", v), prefs("saver"));
  await page.reload();
  await waitFirstPage(page);
  const saver = requests.find((r) => r.url.includes("one-0.png"));
  expect(saver).toMatchObject({ quality: "saver" });
  expect(Number(saver!.w)).toBeLessThanOrEqual(560);

  requests.length = 0;
  await page.evaluate((v) => localStorage.setItem("mochi.manga.reader", v), prefs("original"));
  await page.reload();
  await waitFirstPage(page);
  const original = requests.find((r) => r.url.includes("one-0.png"));
  expect(original).toMatchObject({ format: "original", quality: null, w: null });
});

test("zooming requests a bounded high-resolution replacement for the visible page", async ({ page }) => {
  const requests = await stubManga(page);
  await page.goto("/read/manga/mangadex/garden/one");
  await waitFirstPage(page);
  const initial = requests.find((r) => r.url.includes("one-0.png"));
  const initialWidth = Number(initial!.w);
  await page.getByRole("button", { name: "Zoom in", exact: true }).click();
  await expect.poll(() => Math.max(...requests.filter((r) => r.url.includes("one-0.png")).map((r) => Number(r.w) || 0))).toBeGreaterThan(initialWidth);
  const upgraded = Math.max(...requests.filter((r) => r.url.includes("one-0.png")).map((r) => Number(r.w) || 0));
  expect(upgraded).toBeGreaterThanOrEqual(Math.floor((initialWidth * 1.25) / 16) * 16 - 16);
  expect(upgraded).toBeLessThanOrEqual(2560);
});

test("default pages keep color with no filter, fade or placeholder left behind", async ({ page }) => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="600"><rect width="400" height="600" fill="#f4dbe7"/></svg>';
  await stubManga(page, svg);
  await page.goto("/read/manga/mangadex/garden/one");
  const image = page.getByAltText("Manga page 1", { exact: true });
  await waitFirstPage(page);
  await expect(page.locator(".page-placeholder")).toHaveCount(0);
  await expect(page.locator(".manga-reader")).not.toHaveClass(/has-tone/);
  const style = await image.evaluate((node) => {
    const s = getComputedStyle(node);
    const pageStyle = getComputedStyle(node.closest(".manga-page") as Element);
    return { filter: s.filter, opacity: s.opacity, transform: s.transform, duration: s.transitionDuration, animation: s.animationName, pageFilter: pageStyle.filter, pageTransform: pageStyle.transform };
  });
  expect(style.filter).toBe("none");
  expect(style.opacity).toBe("1");
  expect(style.transform).toBe("none");
  expect(style.duration.split(",").every((d) => parseFloat(d) === 0)).toBe(true);
  expect(style.animation).toBe("none");
  expect(style.pageFilter).toBe("none");
  expect(style.pageTransform).toBe("none");
  const pixel = await image.evaluate((node) => {
    const img = node as HTMLImageElement;
    const canvas = document.createElement("canvas");
    canvas.width = 20;
    canvas.height = 20;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(img, 0, 0, 20, 20);
    return Array.from(ctx.getImageData(10, 10, 1, 1).data);
  });
  expect(pixel[0]).toBeGreaterThan(pixel[1] + 15);
  expect(pixel[2]).toBeGreaterThan(pixel[1] + 5);
});

