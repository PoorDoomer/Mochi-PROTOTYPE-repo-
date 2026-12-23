import { test, expect, type Page } from "@playwright/test";
import { mockDesktopCapability } from "./native-fixture";
// These tests deliberately intercept provider/file responses. Separate existing
// offline stories exercise the real service worker and IndexedDB cache.
test.use({ serviceWorkers: "block" });
async function mangaFixture(page: Page) {
  const calls: string[] = [];
  await page.route("**/api/manga?**", async (route) => {
    const u = new URL(route.request().url()),
      action = u.searchParams.get("action");
    calls.push(
      action === "search" && !u.searchParams.get("q") ? "browse" : action || "",
    );
    const media = {
      id: "ux:garden",
      title: "Garden story",
      kind: "manga",
      creator: "QA",
      description: "Original deterministic fixture",
      source: "MangaDex",
      mangaSource: "mangadex",
      sourceId: "garden",
      tags: [],
      cover: "",
      total: 100,
      unit: "%",
    };
    await route.fulfill({
      json:
        action === "search"
          ? {
              items: Array.from({ length: 40 }, (_, i) => ({
                ...media,
                id: "ux:" + i,
                sourceId: "garden" + i,
                title: "Garden story " + i,
              })),
              next: null,
            }
          : action === "details"
            ? { media }
            : action === "chapters"
              ? {
                  chapters: [
                    {
                      id: "one",
                      number: "1",
                      title: "Hello",
                      language: "en",
                      group: "QA",
                    },
                    {
                      id: "two",
                      number: "2",
                      title: "Tomorrow",
                      language: "en",
                      group: "QA",
                    },
                  ],
                  next: null,
                }
              : {
                  pages: [
                    {
                      index: 0,
                      url:
                        "https://uploads.mangadex.org/data-saver/ux/" +
                        u.searchParams.get("id") +
                        ".png",
                    },
                  ],
                },
    });
  });
  await page.route("**/api/manga/image?**", (r) =>
    r.fulfill({ path: "tests/fixtures/page.png", contentType: "image/png" }),
  );
  return calls;
}
test("search → title → reader → chapters → results preserves URL, results and scroll", async ({
  page,
}) => {
  const calls = await mangaFixture(page);
  await page.goto("/manga");
  await page.getByLabel("Search manga to read").fill("garden");
  await page.getByRole("button", { name: "Search manga", exact: true }).click();
  await expect(page.locator(".manga-result")).toHaveCount(40);
  await page.locator(".manga-result").nth(25).scrollIntoViewIfNeeded();
  await page.evaluate(() => document.fonts.ready);
  const position = await page.evaluate(() => scrollY);
  await page.locator(".manga-result").nth(25).click();
  await page.locator(".chapter-row").first().click();
  await expect(
    page.getByAltText("Manga page 1", { exact: true }),
  ).toBeVisible();
  const readerUrl = page.url();
  await page
    .getByRole("link", { name: "Skip to content", exact: true })
    .focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#main-content")).toBeFocused();
  await expect(page).toHaveURL(readerUrl);
  await page
    .getByRole("button", { name: "Back to chapters", exact: true })
    .click();
  await expect(page.locator(".chapter-row")).toHaveCount(2);
  await page
    .getByRole("button", { name: "Manga sources", exact: true })
    .click();
  await expect(page.getByLabel("Search manga to read")).toHaveValue("garden");
  await expect(page.locator(".manga-result")).toHaveCount(40);
  await expect
    .poll(() => page.evaluate(() => scrollY))
    .toBeGreaterThan(position - 10);
  expect(calls.filter((x) => x === "search")).toHaveLength(1);
  await expect(page).toHaveURL(/q=garden/);
  await page.goForward();
  await expect(page.locator(".chapter-row")).toHaveCount(2);
  await page.goBack();
  await expect(page.locator(".manga-result")).toHaveCount(40);
  await page.reload();
  await expect(page.getByLabel("Search manga to read")).toHaveValue("garden");
  await expect(page.locator(".manga-result")).toHaveCount(40);
});
test("Escape closes reader settings from a focused control and restores its trigger", async ({
  page,
}) => {
  await mangaFixture(page);
  await page.goto("/read/manga/mangadex/garden/one");
  await page
    .getByRole("button", { name: "Reader settings", exact: true })
    .click();
  await page.getByLabel("Reading mode", { exact: true }).focus();
  await page.keyboard.press("Escape");
  await expect(page.locator(".manga-settings")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Reader settings", exact: true }),
  ).toBeFocused();
});

test("chapter failures and empty content recover without reload; obsolete requests never replace a new chapter", async ({
  page,
}) => {
  await mangaFixture(page);
  let attempts = 0,
    release: (() => void) | undefined;
  const delayed = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/manga?**", async (route) => {
    const u = new URL(route.request().url());
    if (u.searchParams.get("action") !== "pages") return route.fallback();
    const chapter = u.searchParams.get("id");
    if (chapter === "one") {
      attempts++;
      if (attempts === 1)
        return route.fulfill({
          status: 503,
          json: { error: "The source is temporarily unavailable." },
        });
      if (attempts === 2) return route.fulfill({ json: { pages: [] } });
      if (attempts === 4) await delayed;
    }
    await route
      .fulfill({
        json: {
          pages: Array.from({ length: 3 }, (_, index) => ({
            index,
            url:
              "https://uploads.mangadex.org/data-saver/ux/" +
              chapter +
              "-" +
              index +
              ".png",
          })),
        },
      })
      .catch(() => {});
  });
  await page.goto("/read/manga/mangadex/garden/one");
  await expect(page.getByRole("alert")).toContainText(
    "temporarily unavailable",
  );
  await page
    .getByRole("button", { name: "Retry chapter", exact: true })
    .click();
  await expect(page.getByRole("alert")).toContainText("no readable pages");
  await expect(page.locator(".manga-page img")).toHaveCount(0);
  await page
    .getByRole("button", { name: "Retry chapter", exact: true })
    .click();
  await expect(
    page.getByAltText("Manga page 1", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Next page", exact: true }).click();
  await expect(
    page.getByAltText("Manga page 2", { exact: true }),
  ).toBeVisible();
  await page.getByLabel("Choose chapter", { exact: true }).selectOption("two");
  await expect(
    page.getByAltText("Manga page 1", { exact: true }),
  ).toHaveAttribute("src", /two-0/);
  await page.getByLabel("Choose chapter", { exact: true }).selectOption("one");
  await expect.poll(() => attempts).toBe(4);
  await expect(
    page.getByRole("status").filter({ hasText: "Loading chapter 1…" }),
  ).toBeVisible();
  await expect(
    page.getByAltText("Manga page 1", { exact: true }),
  ).toHaveAttribute("src", /two-0/);
  await page.getByLabel("Choose chapter", { exact: true }).selectOption("two");
  await expect(
    page.getByAltText("Manga page 1", { exact: true }),
  ).toHaveAttribute("src", /two-0/);
  release!();
  await expect(page.locator(".reader-title")).toContainText("Chapter 2");
  await expect(
    page.getByAltText("Manga page 1", { exact: true }),
  ).toHaveAttribute("src", /two-0/);
  await page.reload();
  await expect(page.getByLabel("Choose chapter", { exact: true })).toHaveValue(
    "two",
  );
  await expect(
    page.getByAltText("Manga page 1", { exact: true }),
  ).toHaveAttribute("src", /two-0/);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("library URL owns filters, sort and pagination; closing a reader returns to that shelf", async ({
  page,
}, testInfo) => {
  test.skip(
    testInfo.project.name === "webkit",
    "Linux WebKit CI runner hangs during this long scroll-restore journey; covered by Chromium, Firefox and Windows WebKit runs.",
  );
  await page.addInitScript(() => {
    if (localStorage.getItem("mochi.library")) return;
    localStorage.setItem(
      "mochi.library",
      JSON.stringify(
        Array.from({ length: 80 }, (_, i) => ({
          media: {
            id: "ux:book:" + i,
            title: "Garden book " + String(i).padStart(2, "0"),
            kind: "book",
            creator: "QA",
            cover: "",
            description: "Original fixture",
            tags: ["Garden"],
            source: "QA",
            textUrl: location.origin + "/ux-text.txt",
            fileType: "txt",
            total: 100,
            unit: "%",
          },
          progress: 0,
          shelf: "Planned",
          favorite: false,
          addedAt: "2026-10-11T00:00:00Z",
        })),
      ),
    );
  });
  await page.route("**/ux-text.txt", (r) =>
    r.fulfill({ body: "Hello from your reading corner.\n".repeat(400) }),
  );
  await page.goto(
    "/library?q=Garden&kind=book&sort=title&shelf=Planned&page=1",
  );
  await expect(page.getByLabel("Search library", { exact: true })).toHaveValue(
    "Garden",
  );
  await expect(page.getByLabel("Sort library", { exact: true })).toHaveValue(
    "title",
  );
  await expect(
    page.getByLabel("Filter library media type", { exact: true }),
  ).toHaveValue("book");
  await expect(page.locator("#library-results .selectable-card")).toHaveCount(
    20,
  );
  const card = page.getByRole("button", {
    name: "Open Garden book 75",
    exact: true,
  });
  await card.evaluate((node) =>
    node.scrollIntoView({ block: "center", behavior: "auto" }),
  );
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0);
  await expect(card).toBeInViewport();
  const scroll = await page.evaluate(() => scrollY);
  await card.evaluate((node) => (node as HTMLElement).click());
  await page
    .getByRole("button", { name: "Read now", exact: true })
    .click();
  await expect(page.locator(".text-reader")).toContainText(
    "Hello from your reading corner",
  );
  await page
    .getByRole("button", { name: "Back to library", exact: true })
    .click();
  await expect(page.getByLabel("Search library", { exact: true })).toHaveValue(
    "Garden",
  );
  await expect(page.locator("#library-results .selectable-card")).toHaveCount(
    20,
  );
  await expect
    .poll(() => page.evaluate(() => scrollY))
    .toBeGreaterThan(scroll - 10);
  await expect(page).toHaveURL(/page=1/);
  await page.reload();
  await expect(page.locator("#library-results .selectable-card")).toHaveCount(
    20,
  );
  await page
    .getByLabel("Search library", { exact: true })
    .fill("Garden book 00");
  await expect(page.locator("#library-results .selectable-card")).toHaveCount(
    1,
  );
  await expect(page).not.toHaveURL(/page=1/);
});

test("file-reader network failure retries in place and an empty file is not marked loaded", async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem(
      "mochi.library",
      JSON.stringify([
        {
          media: {
            id: "ux:retry",
            title: "A returning book",
            kind: "book",
            creator: "QA",
            cover: "",
            description: "",
            tags: [],
            source: "QA",
            textUrl: location.origin + "/retry.txt",
            fileType: "txt",
            total: 100,
            unit: "%",
          },
          progress: 0,
          shelf: "Planned",
          favorite: false,
          addedAt: "2026-10-11T00:00:00Z",
        },
      ]),
    ),
  );
  let calls = 0;
  await page.route("**/retry.txt", (r) => {
    calls++;
    return r.fulfill(
      calls === 1
        ? { status: 503, body: "Temporary failure" }
        : calls === 2
          ? { body: "" }
          : { body: "A book can recover without refreshing." },
    );
  });
  await page.goto("/read/ux%3Aretry");
  await expect(page.getByRole("alert")).toContainText("unavailable");
  await page
    .getByRole("button", { name: "Retry loading", exact: true })
    .click();
  await expect(page.getByRole("alert")).toContainText("empty");
  await page
    .getByRole("button", { name: "Retry loading", exact: true })
    .click();
  await expect(page.locator(".text-reader")).toContainText(
    "recover without refreshing",
  );
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(calls).toBe(3);
});

test("discovery discards a delayed search after switching media type and keeps the new filters on refresh", async ({
  page,
}) => {
  await mockDesktopCapability(page);
  let release: (() => void) | undefined;
  const delay = new Promise<void>((resolve) => (release = resolve));
  let started = false;
  await page.route("**/api/search?**", async (r) => {
    const u = new URL(r.request().url()),
      kind = u.searchParams.get("kind");
    if (kind === "anime") {
      started = true;
      await delay;
    }
    await r
      .fulfill({
        json: {
          items: [
            {
              id: "ux:" + kind,
              title: kind === "anime" ? "Obsolete anime" : "Fresh movie",
              kind,
              creator: "QA",
              cover: "",
              description: "QA",
              tags: [],
              source: "QA",
              total: 100,
              unit: "%",
            },
          ],
        },
      })
      .catch(() => {});
  });
  await page.route("**/api/addons/resource", (r) =>
    r.fulfill({
      json: {
        metas: [
          { id: "ux:movie", name: "Fresh movie", type: "movie", genres: [] },
        ],
      },
    }),
  );
  await page.goto("/explore");
  await page.getByRole("tab", { name: "Anime", exact: true }).click();
  await page.getByLabel("Search discovery catalog").fill("garden");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect.poll(() => started).toBe(true);
  await page.getByRole("tab", { name: "Movies", exact: true }).click();
  release!();
  await expect(
    page.getByRole("button", { name: "Open Obsolete anime", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Open Fresh movie", exact: true }),
  ).toBeVisible();
  await expect(page).toHaveURL(/kind=movie/);
  await page.reload();
  await expect(
    page.getByRole("tab", { name: "Movies", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(
    page.getByRole("button", { name: "Open Fresh movie", exact: true }),
  ).toBeVisible();
});

test("mobile navigation, profile dismissal and modal focus follow keyboard conventions", async ({
  page,
}) => {
  await page.goto("/");
  const menu = page.getByRole("button", {
    name: "Open navigation",
    exact: true,
  });
  if (await menu.isVisible()) {
    await menu.click();
    await expect(
      page.getByRole("dialog", { name: "Primary navigation" }),
    ).toBeVisible();
    await page.keyboard.press("Shift+Tab");
    expect(
      await page.evaluate(
        () => document.activeElement?.closest("#primary-navigation") !== null,
      ),
    ).toBe(true);
    await page.keyboard.press("Escape");
    await expect(menu).toBeFocused();
    await menu.click();
    await page.getByRole("button", { name: "Read manga", exact: true }).click();
    // The source filter may be written after mount; it is legitimate URL
    // context. Assert the destination without racing that initialization.
    await expect.poll(() => new URL(page.url()).pathname).toBe("/manga");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }
  const profile = page.getByRole("button", {
    name: "Open profile menu",
    exact: true,
  });
  await profile.click();
  await expect(page.locator(".profile-menu")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(profile).toBeFocused();
  await profile.click();
  await page.locator(".page-footer").click();
  await expect(page.locator(".profile-menu")).toHaveCount(0);
  const updates = page.getByRole("button", { name: "What's new", exact: true });
  await updates.click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Shift+Tab");
  expect(
    await page.evaluate(
      () => document.activeElement?.closest(".modal") !== null,
    ),
  ).toBe(true);
  await page.keyboard.press("Escape");
  await expect(updates).toBeFocused();
  await updates.click();
  await expect(page.getByRole("dialog")).toBeVisible();
  const route = page.url();
  await page.goBack();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(page.url()).toBe(route);
});

test("malformed deep links and missing local files provide a navigable recovery screen", async ({
  page,
}) => {
  await page.goto("/manga/title/mangadex/%E0%A4%A");
  await expect(page.getByText("This little path is uncharted")).toBeVisible();
  await page.getByRole("button", { name: "Back to home", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: /Home sweet home/ }),
  ).toBeVisible();
  await page.goto("/read/not-on-this-device");
  await expect(
    page.getByRole("heading", { name: "This title isn’t on this device" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Back to library", exact: true })
    .click();
  await expect(page).toHaveURL(/\/library$/);
  await expect(page.getByRole("heading", { name: /My library/ })).toBeVisible();
});

test("completed federated search returns from a manga without refetching or losing the query", async ({
  page,
}) => {
  await mangaFixture(page);
  let queries = 0;
  await page.route("**/api/search?**", (r) =>
    r.fulfill({ json: { items: [] } }),
  );
  await page.route("**/api/books/public?**", (r) =>
    r.fulfill({ json: { items: [] } }),
  );
  await page.route("**/api/catalogs?**", (r) =>
    r.fulfill({ json: { items: [] } }),
  );
  await page.route("**/api/addons/resource", (r) =>
    r.fulfill({ json: { metas: [] } }),
  );
  await page.route("**/api/manga?**", async (r) => {
    const u = new URL(r.request().url());
    if (u.searchParams.get("action") !== "search") return r.fallback();
    queries++;
    return r.fulfill({
      json: {
        items:
          u.searchParams.get("source") === "mangadex"
            ? [
                {
                  id: "ux:garden",
                  title: "Garden story",
                  kind: "manga",
                  creator: "QA",
                  cover: "",
                  description: "Original fixture",
                  tags: [],
                  source: "MangaDex",
                  mangaSource: "mangadex",
                  sourceId: "garden",
                  total: 100,
                  unit: "%",
                },
              ]
            : [],
        next: null,
      },
    });
  });
  await page.goto("/search/garden");
  await expect(
    page.getByRole("button", { name: "View chapters", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Cancel search", exact: true }),
  ).toHaveCount(0);
  const before = queries;
  await page
    .getByRole("button", { name: "View chapters", exact: true })
    .click();
  await expect(page.locator(".chapter-row")).toHaveCount(2);
  await page
    .getByRole("button", { name: "Back to search", exact: true })
    .click();
  await expect(page.getByLabel("Search all sources")).toHaveValue("garden");
  await expect(
    page.getByRole("button", { name: "View chapters", exact: true }),
  ).toBeVisible();
  expect(queries).toBe(before);
  await expect(page).toHaveURL(/\/search\?q=garden$/);
});

test("chapter list pagination and filter survive reading; an old language page cannot append to the new list", async ({
  page,
}) => {
  await mangaFixture(page);
  let release: (() => void) | undefined,
    started = false;
  const delay = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/manga?**", async (r) => {
    const u = new URL(r.request().url());
    if (u.searchParams.get("action") !== "chapters") return r.fallback();
    const offset = Number(u.searchParams.get("offset") || 0),
      language = u.searchParams.get("language") || "en";
    if (offset === 4) {
      started = true;
      await delay;
    }
    await r
      .fulfill({
        json: {
          chapters: [
            {
              id: language + offset,
              number: String(offset + 1),
              title: language === "ja" ? "Japanese edition" : "English edition",
              group: "QA",
              language,
            },
          ],
          next: language === "en" ? offset + 2 : null,
        },
      })
      .catch(() => {});
  });
  await page.route("**/api/manga?**", async (r) => {
    const u = new URL(r.request().url());
    if (u.searchParams.get("action") !== "details") return r.fallback();
    await r.fulfill({
      json: {
        media: {
          id: "ux:garden",
          title: "Garden story",
          kind: "manga",
          creator: "QA",
          cover: "",
          description: "QA",
          tags: [],
          source: "MangaDex",
          mangaSource: "mangadex",
          sourceId: "garden",
          languages: ["en", "ja"],
          total: 100,
          unit: "%",
        },
      },
    });
  });
  await page.goto("/manga/title/mangadex/garden");
  await expect(page.locator(".chapter-row")).toHaveCount(1);
  await page
    .getByRole("button", { name: "Load more chapters", exact: true })
    .click();
  await expect(page.locator(".chapter-row")).toHaveCount(2);
  await page.getByLabel("Find a chapter").fill("3");
  await page.locator(".chapter-row").click();
  await expect(
    page.getByAltText("Manga page 1", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Back to chapters", exact: true })
    .click();
  await expect(page.getByLabel("Find a chapter")).toHaveValue("3");
  await expect(page.locator(".chapter-row")).toContainText("Chapter 3");
  await page.getByLabel("Find a chapter").fill("");
  await page
    .getByRole("button", { name: "Load more chapters", exact: true })
    .click();
  await expect.poll(() => started).toBe(true);
  await page.getByLabel("Chapter language").selectOption("ja");
  await expect(page.locator(".chapter-row")).toHaveCount(1);
  await expect(page.locator(".chapter-row")).toContainText("Japanese edition");
  release!();
  await expect(page.locator(".chapter-row")).toHaveCount(1);
  await expect(page.locator(".chapter-row")).not.toContainText(
    "English edition",
  );
});

test("browser Back closes edition details and Forward reopens them without resetting the underlying view", async ({
  page,
}) => {
  await page.goto("/explore?kind=book");
  const card = page.locator(".cover-button").first();
  await card.click();
  const dialog = page.getByRole("region", { name: "Edition details" });
  await expect(dialog).toBeVisible();
  const title = await dialog.getByRole("heading", { level: 1 }).textContent();
  await page.goBack();
  await expect(dialog).toHaveCount(0);
  await expect(card).toBeFocused();
  await page.goForward();
  await expect(dialog.getByRole("heading", { level: 1 })).toHaveText(title!);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(
    page.getByRole("tab", { name: "Books", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
});

test("late page-image responses cannot hide the current page; failed images retry in place", async ({
  page,
}) => {
  await mangaFixture(page);
  let release: (() => void) | undefined,
    waiting = false,
    fail = true;
  const delay = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/manga?**", async (r) => {
    const u = new URL(r.request().url());
    if (u.searchParams.get("action") !== "pages") return r.fallback();
    await r.fulfill({
      json: {
        pages: [0, 1, 2].map((index) => ({
          index,
          url:
            "https://uploads.mangadex.org/data-saver/ux/page-" + index + ".png",
        })),
      },
    });
  });
  await page.route("**/api/manga/image?**", async (r) => {
    const u = new URL(r.request().url()),
      url = u.searchParams.get("url") || "";
    if (url.endsWith("page-0.png")) {
      waiting = true;
      await delay;
    }
    if (url.endsWith("page-2.png") && !u.searchParams.has("retry")) {
      return r.fulfill({ status: 503, body: "Temporary image outage" });
    }
    await r
      .fulfill({ path: "tests/fixtures/page.png", contentType: "image/png" })
      .catch(() => {});
  });
  await page.goto("/read/manga/mangadex/garden/one");
  await expect.poll(() => waiting).toBe(true);
  await expect(page.locator(".page-placeholder")).toContainText(
    "Preparing page 1",
  );
  await page.getByRole("button", { name: "Next page", exact: true }).click();
  await expect(
    page.getByAltText("Manga page 2", { exact: true }),
  ).toBeVisible();
  release!();
  await expect(page.getByAltText("Manga page 1", { exact: true })).toHaveCount(
    0,
  );
  await page.getByRole("button", { name: "Next page", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Retry page 3", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Retry page 3", exact: true }).click();
  await expect
    .poll(() =>
      page
        .getByAltText("Manga page 3", { exact: true })
        .evaluate((image: HTMLImageElement) => image.naturalWidth),
    )
    .toBeGreaterThan(0);
  await expect(page.locator(".page-placeholder")).toHaveCount(0);
});

test("a cached image load before passive effects stays ready", async ({
  page,
}) => {
  await mangaFixture(page);
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/manga/image?**", async (route) => {
    await pending;
    await route
      .fulfill({ path: "tests/fixtures/page.png", contentType: "image/png" })
      .catch(() => {});
  });
  // Model the early load notification observed with warm browser/SW caches.
  // Hold the network response so a later load cannot accidentally mask it.
  await page.addInitScript(() => {
    const observed = new WeakSet<HTMLImageElement>();
    new MutationObserver(() => {
      for (const image of document.querySelectorAll<HTMLImageElement>(
        ".manga-page img",
      )) {
        if (observed.has(image)) continue;
        observed.add(image);
        Object.defineProperties(image, {
          naturalWidth: { configurable: true, value: 640 },
          naturalHeight: { configurable: true, value: 900 },
        });
        image.dispatchEvent(new Event("load"));
      }
    }).observe(document, { subtree: true, childList: true });
  });
  try {
    await page.goto("/read/manga/mangadex/garden/one");
    await expect(
      page.getByAltText("Manga page 1", { exact: true }),
    ).toBeVisible();
    await expect(page.locator(".page-placeholder")).toHaveCount(0);
    await page.reload();
    await expect(
      page.getByAltText("Manga page 1", { exact: true }),
    ).toBeVisible();
    await expect(page.locator(".page-placeholder")).toHaveCount(0);
  } finally {
    release();
  }
});

test("theme changes preserve navigation text contrast throughout motion", async ({
  page,
}) => {
  await page.goto("/appearance");
  await expect(
    page.getByRole("button", { name: /Midnight manga/ }),
  ).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  for (const title of ["Midnight manga", "Sakura dreams"]) {
    const ratios = await page.evaluate(async (title) => {
      const luminance = (value: string) => {
        const channels = (value.match(/[\d.]+/g) || [])
          .slice(0, 3)
          .map(Number)
          .map((v) => {
            const c = v / 255;
            return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
          });
        return (
          0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2]
        );
      };
      const button = [
        ...document.querySelectorAll<HTMLButtonElement>(".theme-card"),
      ].find((button) => button.textContent?.includes(title))!;
      button.click();
      const ratios: number[] = [];
      for (let frame = 0; frame < 24; frame++) {
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => resolve()),
        );
        const nav = document.querySelector<HTMLElement>(".nav-item.active")!;
        const text = nav.querySelector("span")!;
        const a = luminance(getComputedStyle(text).color),
          b = luminance(getComputedStyle(nav).backgroundColor);
        ratios.push((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05));
      }
      return ratios;
    }, title);
    expect(Math.min(...ratios)).toBeGreaterThanOrEqual(4.5);
  }
});

test("long reading sessions return to their original list and resumed deep links do not create a reader/back loop", async ({
  page,
}) => {
  await mangaFixture(page);
  await page.goto("/manga?q=garden&source=mangadex");
  await page.locator(".manga-result").first().click();
  await page.locator(".chapter-row").first().click();
  for (let n = 0; n < 34; n++) {
    const chapter = n % 2 === 0 ? "two" : "one";
    await page
      .getByLabel("Choose chapter", { exact: true })
      .selectOption(chapter);
    await expect(page).toHaveURL(new RegExp("/" + chapter + "$"));
  }
  await page
    .getByRole("button", { name: "Back to chapters", exact: true })
    .click();
  await expect(page.locator(".chapter-row")).toHaveCount(2);
  await page
    .getByRole("button", { name: "Manga sources", exact: true })
    .click();
  await expect(page.locator(".manga-result")).toHaveCount(40);
  await page.goto("/read/manga/mangadex/garden/one");
  await page
    .getByRole("button", { name: "Back to chapters", exact: true })
    .click();
  await expect(page.locator(".chapter-row")).toHaveCount(2);
  await page
    .getByRole("button", { name: "Manga sources", exact: true })
    .click();
  await expect(page).toHaveURL(/\/manga$/);
});

test("discussion filters stay in the URL and closing a slow thread cannot reopen it", async ({
  page,
}) => {
  const thread = {
    id: "ux-thread",
    title: "A garden discussion",
    body: "Original conversation fixture",
    category: "Manga",
    author: "QA",
    created_at: "2026-10-11T00:00:00Z",
    media_id: "ux:garden",
    media_title: "Garden",
    votes: 0,
    replies: 0,
  };
  await page.route("**/api/forum", (r) =>
    r.fulfill({ json: { threads: [thread] } }),
  );
  let release: (() => void) | undefined;
  const delay = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/forum/ux-thread", async (r) => {
    await delay;
    await r.fulfill({ json: { thread, replies: [] } }).catch(() => {});
  });
  await page.goto("/community?media=ux%3Agarden&title=Garden");
  await page
    .getByRole("button", { name: "Show all discussions", exact: true })
    .click();
  await expect(page).not.toHaveURL(/media=/);
  await page.getByLabel("Search discussions").fill("garden");
  await page.reload();
  await expect(page.getByLabel("Search discussions")).toHaveValue("garden");
  await page
    .getByRole("button", {
      name: "A garden discussion",
      exact: true,
    })
    .click();
  await expect(page.getByRole("status")).toContainText(
    "Loading this conversation",
  );
  await page.goBack();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  release!();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByLabel("Search discussions")).toHaveValue("garden");
});

test("included story opens without a provider and keeps the chapter on history navigation", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByRole("button", { name: "Read now The Last Delivery", exact: true })
    .click();
  await expect(page).toHaveURL(/\/read\/manga\/mochi\/delivery\/letter$/);
  const pageOne = page.getByAltText("Manga page 1", { exact: true });
  await expect(pageOne).toHaveAttribute("src", "/assets/delivery-1.svg");
  await expect
    .poll(() => pageOne.evaluate((el: HTMLImageElement) => el.naturalWidth))
    .toBeGreaterThan(0);
  await page.getByRole("button", { name: "Next page", exact: true }).click();
  await page.getByRole("button", { name: "Next page", exact: true }).click();
  await page.getByRole("button", { name: "Continue to chapter 2" }).click();
  await expect(pageOne).toHaveAttribute("src", "/assets/delivery-4.svg");
  // Chapter changes replace the reader entry, so browser Back returns to the
  // originating screen instead of walking every chapter.
  await page.goBack();
  await expect(page).toHaveURL(/\/$/);
  await expect(
    page.getByRole("button", { name: "Read now The Last Delivery", exact: true }),
  ).toBeVisible();
  await page.goForward();
  await expect(pageOne).toHaveAttribute("src", "/assets/delivery-4.svg");
  await page.reload();
  await expect(pageOne).toHaveAttribute("src", "/assets/delivery-4.svg");
});

test("illustrated shelf keeps the selected story through reading, history and a theme change", async ({
  page,
}) => {
  await mockDesktopCapability(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Switch to night theme" }).click();
  await expect(page.locator(".scene img")).toHaveAttribute(
    "src",
    "/assets/mochi-night.webp",
  );
  await page.getByRole("button", { name: "Next feature" }).click();
  await page
    .locator(".spotlight")
    .getByRole("button", { name: "Read now Alice in Wonderland" })
    .click();
  await expect(page.locator(".text-reader")).toBeVisible();
  await page.goBack();
  await expect(page.locator(".story-dots [aria-current]")).toHaveAccessibleName(
    "Show Alice in Wonderland",
  );
  await page.getByRole("button", { name: "Next feature" }).click();
  await page.getByRole("button", { name: "Browse films Movie night" }).click();
  await expect(page.getByLabel("Search source", { exact: true })).toHaveValue(
    "org.mochi.open-cinema",
  );
  await page.goBack();
  await expect(page.locator(".spotlight h2")).toHaveText("Movie night");
  await page.getByRole("button", { name: "Next feature" }).click();
  await page
    .getByRole("button", {
      name: "Save to library The Last Delivery",
      exact: true,
    })
    .click();
  await expect(
    page.getByRole("button", {
      name: "View saved title The Last Delivery",
      exact: true,
    }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Read now The Last Delivery", exact: true })
    .click();
  const modes = page.getByRole("group", { name: "Quick reading layout" });
  if (await modes.isVisible()) {
    await modes.getByText("Long strip").click();
    await expect(page.locator(".manga-reader")).toHaveClass(/mode-webtoon/);
    await modes.getByText("Pages").click();
    await expect(page.locator(".manga-reader")).toHaveClass(/mode-paged/);
  }
  await expect(
    page.getByAltText("Manga page 1", { exact: true }),
  ).toBeVisible();
});
