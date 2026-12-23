import { test, expect, type Page } from "@playwright/test";

test.use({ serviceWorkers: "block" });

const manhwaFixture = (lang = "en") => ({
  id: "mangadex:garden",
  sourceId: "garden",
  mangaSource: "mangadex",
  title: "Garden Story",
  kind: "manga",
  creator: "",
  description: "A cosy test fixture",
  source: "MangaDex",
  cover: "",
  tags: ["Manhwa"],
  format: "manhwa",
  languages: [lang],
  total: 100,
  unit: "%",
});

async function stubCatalogs(page: Page) {
  await page.route("**/api/manga?**", (route) => {
    const u = new URL(route.request().url());
    if (u.searchParams.get("action") === "search")
      return route.fulfill({
        json: { items: [manhwaFixture()], next: null },
      });
    return route.fulfill({ json: { items: [], chapters: [], pages: [] } });
  });
  await page.route("**/api/search?**", (route) =>
    route.fulfill({ json: { items: [] } }),
  );
  await page.route("**/api/books/public?**", (route) =>
    route.fulfill({ json: { items: [] } }),
  );
  await page.route("**/api/catalogs?**", (route) =>
    route.fulfill({ json: { items: [] } }),
  );
  await page.route("**/api/addons/resource", (route) =>
    route.fulfill({ json: { metas: [] } }),
  );
}

test("explore normalizes a manhwa kind and preserves the format into search all", async ({
  page,
}) => {
  const requests: URLSearchParams[] = [];
  await page.route("**/api/manga?**", (route) => {
    const u = new URL(route.request().url());
    requests.push(u.searchParams);
    return route.fulfill({
      json: {
        items: [
          manhwaFixture(),
          {
            ...manhwaFixture(),
            id: "mangadex:plain",
            sourceId: "plain",
            title: "Plain Manga",
            tags: ["Action"],
            format: "manga",
          },
        ],
        next: null,
      },
    });
  });
  await page.route("**/api/search?**", (route) =>
    route.fulfill({ json: { items: [] } }),
  );
  await page.route("**/api/books/public?**", (route) =>
    route.fulfill({ json: { items: [] } }),
  );
  await page.route("**/api/catalogs?**", (route) =>
    route.fulfill({ json: { items: [] } }),
  );
  await page.goto("/explore?kind=manhwa");
  await expect(page).toHaveURL(/kind=manga&format=manhwa/);
  await expect(
    page.locator(".media-card .card-title", { hasText: "Garden Story" }),
  ).toBeVisible();
  await expect(
    page.locator(".media-card .card-title", { hasText: "Plain Manga" }),
  ).toHaveCount(0);
  await expect
    .poll(() =>
      requests.some(
        (p) =>
          p.get("action") === "search" &&
          p.get("format") === "manhwa" &&
          p.get("source") === "asura",
      ),
    )
    .toBe(true);

  await page.getByRole("button", { name: /Search all manga sources/ }).click();
  await expect(page).toHaveURL(/\/search\?/);
  await expect(page).toHaveURL(/kind=manga/);
  await expect(page).toHaveURL(/format=manhwa/);
  await expect(
    page.getByRole("button", { name: "Manhwa", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
});

test("searching manhwa offers a one-action browse manhwa callout", async ({
  page,
}) => {
  await stubCatalogs(page);
  await page.goto("/search?q=manhwa");
  const browse = page.getByRole("button", { name: "Browse Manhwa", exact: true });
  await expect(browse).toBeVisible();
  await browse.click();
  await expect(page).toHaveURL(/\/explore\?/);
  await expect(page).toHaveURL(/kind=manga/);
  await expect(page).toHaveURL(/format=manhwa/);
  await expect(
    page.getByRole("button", { name: "Browse Manhwa", exact: true }),
  ).toHaveCount(0);
});

test("changing the reading language always refetches MangaDex and updates the URL", async ({
  page,
}) => {
  const languages: string[] = [];
  await page.route("**/api/manga?**", (route) => {
    const u = new URL(route.request().url());
    const lang = u.searchParams.get("lang") || "";
    if (u.searchParams.get("action") === "search") languages.push(lang);
    return route.fulfill({
      json: {
        items: [{ ...manhwaFixture(), title: "Story " + lang }],
        next: null,
      },
    });
  });
  await page.goto("/manga?source=mangadex&q=test&lang=en");
  await expect(page.locator(".manga-result strong")).toHaveText("Story en");
  const readingLanguage = page.getByLabel("Reading language");
  await readingLanguage.selectOption("ar");
  await expect(page).toHaveURL(/source=mangadex/);
  await expect(page).toHaveURL(/lang=ar/);
  await expect(page.locator(".manga-result strong")).toHaveText("Story ar");
  await readingLanguage.selectOption("en");
  await expect(page).toHaveURL(/lang=en/);
  await expect(page.locator(".manga-result strong")).toHaveText("Story en");
  expect(languages.filter((lang) => lang === "ar").length).toBeGreaterThan(0);
  expect(languages.filter((lang) => lang === "en").length).toBeGreaterThan(1);
});

test("title page strips residual HTML and falls back to a language with chapters", async ({
  page,
}) => {
  await page.route("**/api/manga?**", (route) => {
    const u = new URL(route.request().url());
    const action = u.searchParams.get("action");
    if (action === "details")
      return route.fulfill({
        json: {
          media: {
            ...manhwaFixture(),
            creator: "Manga source",
            description: "<p>Hello &amp; welcome</p><p>Second&nbsp;line</p>",
            languages: ["en", "ar"],
          },
        },
      });
    if (action === "chapters")
      return route.fulfill({
        json: {
          chapters:
            u.searchParams.get("language") === "ar"
              ? [
                  {
                    id: "ar-1",
                    number: "1",
                    title: "البداية",
                    language: "ar",
                    group: "MangaDex",
                  },
                ]
              : [],
          next: null,
        },
      });
    return route.fulfill({ json: { pages: [] } });
  });
  await page.goto("/manga/title/mangadex/garden");
  await expect(page.locator(".description")).toHaveText(
    "Hello & welcome Second line",
  );
  await expect(page.locator(".manga-title")).not.toContainText("<p>");
  await expect(page.locator(".manga-title")).not.toContainText("Manga source");
  await expect(page.locator(".chapter-row")).toHaveCount(1);
  await expect(page.getByLabel("Chapter language")).toHaveValue("ar");
  await expect(page.getByRole("status")).toContainText("showing Arabic instead");
});
