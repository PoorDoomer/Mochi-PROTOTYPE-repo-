import { test, expect } from "@playwright/test";

test.use({ serviceWorkers: "block" });

test("web browser hides movies and anime while the community forum keeps its filters", async ({
  page,
}) => {
  const animeRequests: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (
      url.pathname === "/api/search" &&
      url.searchParams.get("kind") === "anime"
    )
      animeRequests.push(url.href);
  });
  await page.goto("/");
  const rail = page.getByRole("navigation", { name: "Browse by format" });
  await expect(rail.getByRole("button", { name: "Manga", exact: true })).toBeVisible();
  await expect(rail.getByRole("button", { name: "Books", exact: true })).toBeVisible();
  await expect(rail.getByRole("button", { name: "Papers", exact: true })).toBeVisible();
  for (const hidden of ["Movies", "Series", "Anime"])
    await expect(
      rail.getByRole("button", { name: hidden, exact: true }),
    ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Browse films Movie night" }),
  ).toHaveCount(0);

  await page.goto("/explore");
  await expect(page.getByRole("tab", { name: "For you", exact: true })).toBeVisible();
  for (const hidden of ["Movies", "Series", "Anime"])
    await expect(
      page.getByRole("tab", { name: hidden, exact: true }),
    ).toHaveCount(0);
  await expect(page.locator(".media-card").filter({ hasText: "Frieren" })).toHaveCount(0);

  await page.goto("/explore?kind=anime");
  await expect.poll(() => new URL(page.url()).pathname).toBe("/explore");
  await expect(page.getByRole("tab", { name: "Anime", exact: true })).toHaveCount(0);

  await page.goto("/search?q=Garden");
  await expect(page.getByRole("button", { name: "All", exact: true })).toBeVisible();
  for (const hidden of ["Movies", "Series", "Anime"])
    await expect(
      page.getByRole("button", { name: hidden, exact: true }),
    ).toHaveCount(0);

  await page.goto("/community");
  const animeCategory = page
    .locator(".library-tabs")
    .getByRole("button", { name: "Anime", exact: true });
  await expect(animeCategory).toBeVisible();
  await expect(
    page.locator(".library-tabs").getByRole("button", { name: "Movies", exact: true }),
  ).toBeVisible();
  await animeCategory.click();
  await expect(page).toHaveURL(/category=Anime/);
  await page.getByLabel("Search discussions").fill("rainy");
  await expect(page).toHaveURL(/q=rainy/);
  expect(animeRequests).toEqual([]);
});

test("federated search filters refine results by metadata", async ({ page }) => {
  const media = (value: Record<string, unknown>) => ({
    id: value.id,
    title: value.title,
    kind: value.kind || "manga",
    creator: value.creator || "Author",
    description: "",
    tags: value.tags || [],
    source: "Test",
    cover: "",
    year: value.year || 0,
    total: 1,
    unit: "%",
    mangaSource: value.kind === "book" ? undefined : "mangadex",
    sourceId: value.id,
    languages: value.languages || [],
  });
  await page.route("**/api/manga?**", (route) =>
    route.fulfill({
      json: {
        items: [
          media({
            id: "m1",
            title: "Garden Alpha",
            tags: ["Fantasy"],
            year: 2020,
            creator: "Alice",
            languages: ["en"],
          }),
          media({
            id: "m2",
            title: "Garden Beta",
            tags: ["Romance"],
            year: 1995,
            creator: "Bob",
            languages: ["ja"],
          }),
        ],
        next: null,
      },
    }),
  );
  await page.route("**/api/books/public**", (route) =>
    route.fulfill({
      json: {
        items: [
          media({
            id: "b1",
            kind: "book",
            title: "Garden Book",
            tags: ["Classics"],
            year: 2010,
            creator: "Carol",
            languages: ["en"],
          }),
        ],
      },
    }),
  );
  await page.route("**/api/search?**", (route) =>
    route.fulfill({ json: { items: [] } }),
  );
  await page.route("**/api/catalogs?**", (route) =>
    route.fulfill({ json: { items: [] } }),
  );
  await page.route("**/api/addons/resource**", (route) =>
    route.fulfill({ json: { items: [] } }),
  );
  await page.goto("/search?q=Garden");
  const titles = page.locator(".edition-result h3");
  await expect(titles).toHaveCount(3);
  await page.getByLabel("Filter by author").fill("Alice");
  await expect(titles).toHaveCount(1);
  await expect(titles).toHaveText("Garden Alpha");
  await page.getByLabel("Filter by author").fill("");
  await page.getByLabel("Filter by genre").selectOption("Romance");
  await expect(titles).toHaveText("Garden Beta");
  await page.getByLabel("Filter by genre").selectOption("");
  await page.getByLabel("Filter by decade").selectOption("2020");
  await expect(titles).toHaveText("Garden Alpha");
  await page.getByLabel("Filter by decade").selectOption("");
  await expect(page.getByLabel("Filter by language")).toContainText("English");
  await page.getByLabel("Filter by language").selectOption("ja");
  await expect(titles).toHaveText("Garden Beta");
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(titles).toHaveCount(3);
  await page.getByLabel("Sort search results").selectOption("oldest");
  await expect(titles.first()).toHaveText("Garden Beta");
});

test("single genre filters browse without a text query and use type-specific catalogs", async ({
  page,
}) => {
  const requests: URL[] = [];
  await page.route("**/api/manga?**", (route) => {
    requests.push(new URL(route.request().url()));
    return route.fulfill({
      json: {
        items: [
          {
            id: "m-seinen",
            title: "Seinen Story",
            kind: "manga",
            creator: "Author",
            description: "",
            tags: ["Seinen"],
            source: "MangaDex",
            cover: "",
            year: 2020,
            total: 1,
            unit: "%",
            mangaSource: "mangadex",
            sourceId: "m-seinen",
            languages: ["en"],
          },
        ],
        next: null,
      },
    });
  });
  await page.route("**/api/search?**", (route) =>
    route.fulfill({ json: { items: [] } }),
  );
  await page.route("**/api/books/public**", (route) =>
    route.fulfill({ json: { items: [] } }),
  );
  await page.route("**/api/catalogs?**", (route) =>
    route.fulfill({ json: { items: [] } }),
  );
  await page.route("**/api/addons/resource**", (route) =>
    route.fulfill({ json: { metas: [] } }),
  );
  await page.goto("/search");
  await page.getByRole("button", { name: "Manga", exact: true }).click();
  const genre = page.getByLabel("Filter by genre");
  await expect(genre).toContainText("Seinen");
  await expect(genre).toContainText("Manhwa");
  await expect(page.getByLabel("Filter by language")).toContainText("Japanese");
  requests.length = 0;
  await genre.selectOption("Seinen");
  await expect(page).toHaveURL(/genre=Seinen/);
  await expect(page.locator(".edition-result h3")).toHaveText("Seinen Story");
  await expect
    .poll(() =>
      requests.some(
        (url) =>
          url.searchParams.get("source") === "mangadex" &&
          url.searchParams.get("genre") === "Seinen",
      ),
    )
    .toBe(true);
  await expect(page.getByLabel("Sort search results")).toContainText(
    "MAL / Kitsu rating",
  );
});
