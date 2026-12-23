import { test, expect, type Page } from "@playwright/test";

test.use({ serviceWorkers: "block" });

const fixture = (patch: Record<string, unknown> = {}) => ({
  id: "mangadex:garden", sourceId: "garden", mangaSource: "mangadex",
  title: "Garden Story", kind: "manga", creator: "", description: "Fixture",
  source: "MangaDex", cover: "", tags: ["Manhwa"], format: "manhwa",
  languages: ["en"], total: 100, unit: "%", ...patch,
});

async function stubCatalogs(page: Page) {
  const requests: URLSearchParams[] = [];
  await page.route("**/api/manga?**", (route) => {
    const params = new URL(route.request().url()).searchParams;
    requests.push(params);
    if (params.get("action") === "search") {
      const lang = params.get("lang") || "en";
      const format = params.get("format") || "";
      const items = [
        fixture({ title: lang === "ar" ? "Story ar" : "Garden Story " + lang, format: format === "manhua" ? "manhua" : "manhwa" }),
        fixture({ id: "mangadex:plain", sourceId: "plain", title: "Plain Manga", tags: ["Action"], format: "manga" }),
      ];
      return route.fulfill({ json: { items, next: null } });
    }
    return route.fulfill({ json: { items: [], chapters: [], pages: [] } });
  });
  await page.route("**/api/search?**", (route) => route.fulfill({ json: { items: [] } }));
  await page.route("**/api/books/public?**", (route) => route.fulfill({ json: { items: [] } }));
  await page.route("**/api/catalogs?**", (route) => route.fulfill({ json: { items: [] } }));
  await page.route("**/api/addons/resource", (route) => route.fulfill({ json: { metas: [], streams: [], subtitles: [] } }));
  await page.route("**/api/forum?**", (route) => route.fulfill({ json: { threads: [] } }));
  return requests;
}

test("header search finds Manhwa in one action through the intent route", async ({ page }) => {
  const requests = await stubCatalogs(page);
  await page.goto("/");
  const field = page.locator('input[aria-label="Search all media"]');
  await field.fill("manhwa");
  await page.waitForTimeout(500);
  expect(new URL(page.url()).pathname).toBe("/");
  const intent = page.locator("#global-search-suggestions").getByRole("option", { name: "Browse Manhwa", exact: true });
  await expect(intent).toBeVisible();
  await intent.click();
  await expect.poll(() => new URL(page.url()).pathname).toBe("/explore");
  const url = new URL(page.url());
  expect(url.searchParams.get("kind")).toBe("manga");
  expect(url.searchParams.get("format")).toBe("manhwa");
  await expect(page.locator('.discovery-type-tabs [role="tab"][aria-selected="true"]')).toHaveText("Manhwa");
  await expect(page.locator(".media-card .card-title", { hasText: "Garden Story" })).toBeVisible();
  await expect(page.locator(".media-card .card-title", { hasText: "Plain Manga" })).toHaveCount(0);
  await expect.poll(() => requests.some((p) => p.get("action") === "search" && p.get("format") === "manhwa" && p.get("source") === "asura")).toBe(true);
});

test("header intent routing is submit-only and routes each intent correctly", async ({ page }) => {
  await stubCatalogs(page);
  await page.goto("/");
  const field = page.locator('input[aria-label="Search all media"]');
  await field.fill("manga");
  await page.waitForTimeout(500);
  expect(new URL(page.url()).pathname).toBe("/");
  const options = page.locator("#global-search-suggestions");
  await expect(options.getByRole("option", { name: "Browse Manga", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(options).toHaveCount(0);
  await page.goto("/");
  await field.fill("garden");
  await expect(options.getByRole("option", { name: /Search everywhere for/ })).toBeVisible();
  await field.press("Enter");
  await expect.poll(() => new URL(page.url()).pathname).toBe("/search");
  expect(new URL(page.url()).searchParams.get("q")).toBe("garden");
});

test("Explore normalizes legacy kind and preserves type plus format in the request", async ({ page }) => {
  const requests = await stubCatalogs(page);
  await page.goto("/explore?kind=manhwa");
  await expect(page).toHaveURL(/kind=manga&format=manhwa/);
  await expect(page.locator('.discovery-type-tabs [role="tab"][aria-selected="true"]')).toHaveText("Manhwa");
  await expect(page.locator(".media-card .card-title", { hasText: "Plain Manga" })).toHaveCount(0);
  await page.goto("/explore?kind=manga&format=manhua");
  await expect(page).toHaveURL(/kind=manga&format=manhua/);
  await expect.poll(() => requests.some((p) => p.get("action") === "search" && p.get("format") === "manhua")).toBe(true);
  await page.goto("/explore?kind=movie");
  await expect.poll(() => new URL(page.url()).searchParams.get("kind")).not.toBe("movie");
  await expect(page.locator('.discovery-type-tabs [role="tab"][aria-selected="true"]')).toHaveText("For you");
});

test("Manga browser keeps reading language in the URL and switches to a compatible source", async ({ page }) => {
  const requests = await stubCatalogs(page);
  await page.goto("/manga?source=asura&q=test&lang=en");
  await expect(page.getByRole("button", { name: "Asura", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".manga-result strong").first()).toContainText("Story");
  await expect(page.getByLabel("Reading language", { exact: true })).toHaveValue("en");
  await page.getByLabel("Reading language", { exact: true }).selectOption("ar");
  await expect(page).toHaveURL(/source=mangadex/);
  await expect(page).toHaveURL(/lang=ar/);
  await expect(page).toHaveURL(/q=test/);
  await expect(page.getByLabel("Reading language", { exact: true })).toHaveValue("ar");
  await expect.poll(() => requests.some((p) => p.get("action") === "search" && p.get("source") === "mangadex" && p.get("lang") === "ar" && p.get("q") === "test")).toBe(true);
  await expect(page.locator(".manga-result strong").first()).toContainText("Story ar");
});

test("navigation active states agree across desktop and mobile breakpoints", async ({ page }) => {
  await stubCatalogs(page);
  await page.setViewportSize({ width: 1440, height: 1000 });
  const drawerCurrent = page.locator('.sidebar .nav-item[aria-current="page"]');
  const topCurrent = page.locator('.station-nav .nav-item[aria-current="page"]');
  const dockCurrent = page.locator('.pocket-nav a[aria-current="page"]');
  await page.goto("/explore");
  await expect(drawerCurrent).toHaveText("Discover");
  await expect(topCurrent).toHaveText("Discover");
  await page.goto("/manga");
  await expect(drawerCurrent).toHaveText("Read manga");
  await expect(topCurrent).toHaveCount(0);
  await page.goto("/search");
  await expect(drawerCurrent).toHaveText("Discover");
  await expect(topCurrent).toHaveText("Discover");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/explore");
  await expect(dockCurrent).toHaveAttribute("href", "/explore");
  await page.goto("/manga");
  await expect(drawerCurrent).toHaveText("Read manga");
  await expect(dockCurrent).toHaveCount(0);
  await page.goto("/search");
  await expect(dockCurrent).toHaveAttribute("href", "/search");
  await expect(dockCurrent).toContainText("Search");
  await expect(drawerCurrent).toHaveText("Discover");
});

