import { mockDesktopCapability } from "./native-fixture";
import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { readFile } from "node:fs/promises";
import { zipSync, unzipSync, strFromU8, strToU8 } from "fflate";
test.use({ serviceWorkers: "block" });
const media = (source = "asura") => ({
  id: source + ":garden",
  title: "Shared Garden",
  kind: "manga",
  creator: "Mochi",
  source,
  mangaSource: source,
  sourceId: "garden",
  format: "manhwa",
  cover: "",
  year: 2026,
  description: "Original fixture",
  tags: ["Manhwa"],
  total: 100,
  unit: "%",
});
async function readerFixture(page: Page, source = "asura") {
  await page.route("**/api/manga?**", (r) => {
    const p = new URL(r.request().url()).searchParams;
    const m = media(p.get("source") || source);
    return r.fulfill({
      json:
        p.get("action") === "details"
          ? { media: m }
          : p.get("action") === "chapters"
            ? {
                chapters: [
                  {
                    id: "one",
                    number: "001.50",
                    title: "A beginning",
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
            : p.get("action") === "search"
              ? {
                  items: [
                    m,
                    {
                      ...m,
                      id: "unrelated",
                      sourceId: "unrelated",
                      title: "Other popular story",
                    },
                  ],
                  next: null,
                }
              : {
                  pages: [0, 1, 2].map((index) => ({
                    index,
                    url:
                      "https://cdn.asurascans.com/asura-images/chapters/" +
                      index +
                      ".png",
                    width: 400,
                    height: 1200,
                  })),
                },
    });
  });
  await page.route("**/api/manga/image?**", (r) =>
    r.fulfill({ path: "tests/fixtures/page.png", contentType: "image/png" }),
  );
}
test("discovery browses every category without a query; books open inside Mochi and return with context", async ({
  page,
}) => {
  await mockDesktopCapability(page);
  await page.route("**/api/search?**", (r) =>
    r.fulfill({
      json: {
        items: [
          { ...media(), id: "anime:qa", kind: "anime", title: "Fresh anime" },
        ],
      },
    }),
  );
  await page.route("**/api/books/public?**", (r) =>
    r.fulfill({
      json: {
        items: [
          {
            ...media(),
            id: "book:qa",
            kind: "book",
            title: "A readable book",
            source: "Gutenberg",
            fileType: "txt",
            textUrl: "/qa-book.txt",
          },
        ],
      },
    }),
  );
  await page.route("**/api/catalogs?**", (r) =>
    r.fulfill({
      json: {
        items: [
          {
            ...media(),
            id: "paper:qa",
            kind: "paper",
            title: "A readable paper",
            source: "Europe PMC",
            fileType: "txt",
            textUrl: "/qa-book.txt",
          },
        ],
      },
    }),
  );
  await page.route("**/api/addons/resource", (r) =>
    r.fulfill({
      json: {
        metas: [
          { id: "movie:qa", name: "Open movie", type: "movie", genres: [] },
        ],
      },
    }),
  );
  await page.route("**/qa-book.txt", (r) =>
    r.fulfill({ body: "An actual reading edition from this catalog." }),
  );
  await readerFixture(page);
  await page.goto("/explore");
  for (const tab of [
    "Anime",
    "Manga",
    "Manhwa",
    "Books",
    "Papers",
    "Movies",
    "Series",
  ]) {
    await page.getByRole("tab", { name: tab, exact: true }).click();
    await expect(page.locator(".media-card")).toHaveCount(
      1 + (tab === "Manga" || tab === "Manhwa" ? 1 : 0),
    );
  }
  await page.getByRole("tab", { name: "Books", exact: true }).click();
  await page
    .getByRole("button", { name: "Open A readable book", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Read now", exact: true })
    .click();
  await expect(page.locator(".text-reader")).toContainText(
    "An actual reading edition",
  );
  await page
    .getByRole("button", { name: "Back to discover", exact: true })
    .click();
  await expect(
    page.getByRole("tab", { name: "Books", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(
    page.getByRole("button", { name: "Open A readable book", exact: true }),
  ).toBeVisible();
});
test("metadata manga finds exact readable editions and never substitutes unrelated source results", async ({
  page,
}) => {
  await readerFixture(page);
  await page.goto("/manga/search/Shared%20Garden");
  await expect(page.locator(".manga-result")).toHaveCount(27);
  await expect(
    page.locator(".manga-result").filter({ hasText: "Other popular story" }),
  ).toHaveCount(0);
  await page.locator(".manga-result").first().click();
  await expect(page.locator(".chapter-row")).toHaveCount(2);
  await page.locator(".chapter-row").first().click();
  await expect(
    page.getByAltText("Manga page 1", { exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
test("clean immersive reading hides zoom and chrome, restores keyboard access and supports seamless manhwa", async ({
  page,
}) => {
  await readerFixture(page);
  await page.goto("/read/manga/asura/garden/one");
  await expect(page.locator(".manga-reader")).toHaveClass(/mode-webtoon/);
  await page
    .getByRole("button", { name: "Reader settings", exact: true })
    .click();
  await page.getByLabel("Reading mode", { exact: true }).selectOption("paged");
  await page.getByRole("button", { name: "Close reader settings" }).click();
  await expect(page.getByLabel("Zoom in", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Fullscreen reader" }).click();
  await expect(page.getByLabel("Zoom in", { exact: true })).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Next page", exact: true }),
  ).not.toBeVisible();
  await page.keyboard.press("ArrowRight");
  await expect(
    page.getByAltText("Manga page 2", { exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("button", { name: "Reader settings", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Reader settings", exact: true })
    .click();
  await page
    .getByLabel("Reading mode", { exact: true })
    .selectOption("webtoon");
  await page.getByRole("button", { name: "Close reader settings" }).click();
  await expect(page.locator(".manga-reader")).toHaveClass(/mode-webtoon/);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 2,
    ),
  ).toBe(true);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});
test("chapter comments persist through the real API, share sources, hide spoilers and reject guests", async ({
  page,
  context,
  request,
}) => {
  const title = "Shared Garden " + Date.now() + " " + test.info().project.name;
  await readerFixture(page);
  await page.route("**/api/manga?**", async (r) => {
    const p = new URL(r.request().url()).searchParams;
    if (p.get("action") === "details")
      return r.fulfill({
        json: { media: { ...media(p.get("source")!), title } },
      });
    return r.fallback();
  });
  const work =
    "title:manga:" + title.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  expect(
    (
      await request.post("/api/discussions", {
        data: {
          work,
          scope: "chapter:1.5",
          title,
          body: "Guest post must fail",
        },
      })
    ).status(),
  ).toBe(401);
  await context.addCookies([
    { name: "mochi-dev-user", value: "1", domain: "127.0.0.1", path: "/" },
  ]);
  await page.goto("/read/manga/asura/garden/one");
  await page.getByLabel("Go to manga page").fill("3");
  await page.getByRole("button", { name: /Chapter 1.5 comments/ }).click();
  await page
    .getByLabel("Your comment", { exact: true })
    .fill("A shared thought from one edition.");
  await page.getByRole("button", { name: "Post comment", exact: true }).click();
  await expect(page.locator(".media-comment")).toContainText(
    "A shared thought",
  );
  await page.goto("/read/manga/mangak/garden/one");
  await page.getByLabel("Go to manga page").fill("3");
  await page.getByRole("button", { name: /Chapter 1.5 comments/ }).click();
  await expect(page.locator(".media-comment")).toContainText(
    "A shared thought",
  );
  await page
    .getByLabel("Your comment", { exact: true })
    .fill("<img src=x onerror=alert(1)> This is a spoiler.");
  await page.getByLabel("Contains spoilers", { exact: true }).check();
  await page.getByRole("button", { name: "Post comment", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Reveal spoiler comment" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Reveal spoiler comment" }).click();
  await expect(page.locator(".media-comment").first()).toContainText(
    "<img src=x",
  );
  await expect(page.locator(".media-comment img")).toHaveCount(0);
  await page.getByRole("button", { name: /Open in community/ }).click();
  await expect(page).toHaveURL(/scope=chapter%3A1.5/);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 2,
    ),
  ).toBe(true);
});
test("EPUB and research comments use whole-work identity, and OPDS source setup browses navigation instead of failing", async ({
  page,
}) => {
  await page.goto("/library");
  await page
    .getByLabel("Import media files")
    .setInputFiles("tests/fixtures/little-book.epub");
  await page
    .getByRole("button", { name: "Read now little-book", exact: true })
    .click();
  await expect(
    page
      .frameLocator(".epub-reader iframe")
      .getByRole("heading", { name: "A tiny EPUB adventure" }),
  ).toBeVisible();
  await page.getByRole("button", { name: /Whole work comments/ }).click();
  await expect(
    page.getByRole("region", { name: "Whole work comments" }),
  ).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.goto(
    "/workbench?opds=" + encodeURIComponent("https://opds-fixture.mochi.test/"),
  );
  await page
    .getByRole("button", { name: "Garden collection", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Open edition", exact: true }),
  ).toBeVisible();
});

test("selected episode drives stream IDs, shares the correct episode room and survives refresh", async ({
  page,
}) => {
  await mockDesktopCapability(page);
  await page.addInitScript(() => {
    localStorage.setItem(
      "mochi.library",
      JSON.stringify([
        {
          media: {
            id: "imdb:tt-mochi-qa",
            sourceId: "tt-mochi-qa",
            sourceType: "series",
            title: "A QA series",
            kind: "series",
            creator: "Mochi",
            source: "Cinemeta",
            cover: "",
            year: 2026,
            description: "Original test series",
            tags: [],
            total: 2,
            unit: "episodes",
          },
          progress: 0,
          shelf: "Planned",
          favorite: false,
          addedAt: new Date().toISOString(),
        },
      ]),
    );
  });
  const ids: string[] = [];
  await page.route("**/api/addons/resource", async (r) => {
    const p = r.request().postDataJSON();
    if (p.resource === "meta")
      return r.fulfill({
        json: {
          meta: {
            videos: [
              { id: "tt-mochi-qa:1:1", season: 1, episode: 1, title: "Hello" },
              { id: "tt-mochi-qa:2:1", season: 2, episode: 1, title: "Again" },
            ],
          },
        },
      });
    if (p.resource === "stream") {
      ids.push(p.id);
      return r.fulfill({
        json: { streams: [{ name: "QA stream", url: "/qa-video.mp4" }] },
      });
    }
    return r.fulfill({ json: { subtitles: [] } });
  });
  await page.route("**/qa-video.mp4", (r) =>
    r.fulfill({
      path: "tests/fixtures/little-video.mp4",
      contentType: "video/mp4",
    }),
  );
  await page.goto("/read/imdb%3Att-mochi-qa");
  await page
    .getByLabel("Choose episode to watch")
    .selectOption("tt-mochi-qa:2:1");
  await expect.poll(() => ids.includes("tt-mochi-qa:2:1")).toBe(true);
  await expect(
    page.getByRole("button", { name: /Season 2 · Episode 1 comments/ }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Season 1 · Episode 1 comments/ }),
  ).toHaveCount(0);
  await page.reload();
  await expect(page.getByLabel("Choose episode to watch")).toHaveValue(
    "tt-mochi-qa:2:1",
  );
  await expect(
    page.getByRole("button", { name: /Season 2 · Episode 1 comments/ }),
  ).toBeVisible();
});
test("a failed comment post retains its draft and retries with the same request ID", async ({
  page,
  context,
}) => {
  await context.addCookies([
    { name: "mochi-dev-user", value: "1", domain: "127.0.0.1", path: "/" },
  ]);
  await page.goto("/library");
  await page
    .getByLabel("Import media files")
    .setInputFiles("tests/fixtures/little-book.epub");
  await page
    .getByRole("button", { name: "Read now little-book", exact: true })
    .click();
  await page.getByRole("button", { name: /Whole work comments/ }).click();
  let calls = 0;
  const ids: string[] = [];
  await page.route("**/api/discussions", (r) => {
    ids.push(r.request().postDataJSON().requestId);
    return calls++ === 0
      ? r.fulfill({ status: 503, json: { error: "Temporary comment outage" } })
      : r.fallback();
  });
  await page
    .getByLabel("Your comment", { exact: true })
    .fill("My draft survives a temporary outage.");
  await page.getByRole("button", { name: "Post comment", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Temporary comment outage",
  );
  await expect(page.getByLabel("Your comment", { exact: true })).toHaveValue(
    "My draft survives a temporary outage.",
  );
  await page.getByRole("button", { name: "Post comment", exact: true }).click();
  await expect(
    page
      .locator(".media-comment")
      .filter({ hasText: "My draft survives a temporary outage." }),
  ).toHaveCount(1);
  expect(ids[0]).toBe(ids[1]);
});

test("EPUB, PDF and comics offer clean immersive reading with an accessible exit", async ({
  page,
}) => {
  for (const [file, title] of [
    ["little-book.epub", "little-book"],
    ["little.pdf", "little"],
    ["little-comic.cbz", "little-comic"],
  ]) {
    await page.goto("/library");
    await page
      .getByLabel("Import media files")
      .setInputFiles("tests/fixtures/" + file);
    await page
      .getByRole("button", { name: "Read now " + title, exact: true })
      .click();
    await expect(page.locator(".file-reader .loading-garden")).toHaveCount(0);
    await page
      .getByRole("button", { name: "Fullscreen reader", exact: true })
      .click();
    await expect(page.locator(".file-reader")).toHaveClass(/chrome-hidden/);
    await expect(page.locator(".reader-toolbar")).not.toBeVisible();
    await expect(
      page.getByRole("button", { name: "Zoom in", exact: true }),
    ).toHaveCount(0);
    await page
      .getByRole("button", { name: "Show reader controls", exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: "Fullscreen reader", exact: true }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
  }
});

test("an SVG-wrapped EPUB cover stays readable without enabling SVG scripts, and chapter selection resumes", async ({
  page,
}) => {
  const files = unzipSync(await readFile("tests/fixtures/little-book.epub"));
  files["OEBPS/content.opf"] = strToU8(
    strFromU8(files["OEBPS/content.opf"])
      .replace(
        "<manifest>",
        '<manifest><item id="cover" href="cover.xhtml" media-type="application/xhtml+xml"/>',
      )
      .replace("<spine>", '<spine><itemref idref="cover"/>'),
  );
  files["OEBPS/cover.xhtml"] = strToU8(
    '<html><head><title>Cover</title></head><body><svg xmlns="http://www.w3.org/2000/svg" onload="parent.coverLeak=true"><title>Garden cover</title><image href="cover.png"/></svg></body></html>',
  );
  files["OEBPS/title.svg"] = strToU8(
    '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" onload="parent.coverLeak=true"><rect width="100" height="100" fill="pink"/><script>alert(1)</script><image href="https://leak.invalid/cover.png"/><foreignObject><div>Unsafe</div></foreignObject></svg>',
  );
  files["OEBPS/cover.xhtml"] = strToU8(
    strFromU8(files["OEBPS/cover.xhtml"]).replace(
      "</body>",
      '<img src="title.svg" alt="Vector title page"/></body>',
    ),
  );
  files["OEBPS/cover.png"] = new Uint8Array(
    await readFile("tests/fixtures/page.png"),
  );
  await page.goto("/library");
  await page.getByLabel("Import media files").setInputFiles({
    name: "safe-cover.epub",
    mimeType: "application/epub+zip",
    buffer: Buffer.from(zipSync(files)),
  });
  await page
    .getByRole("button", { name: "Read now safe-cover", exact: true })
    .click();
  const frame = page.frameLocator(".epub-reader iframe");
  await expect(frame.getByAltText("Garden cover")).toBeVisible();
  await expect
    .poll(() =>
      frame
        .getByAltText("Garden cover")
        .evaluate((im: HTMLImageElement) => im.naturalWidth),
    )
    .toBeGreaterThan(0);
  await expect(frame.locator("svg,script")).toHaveCount(0);
  await expect
    .poll(() =>
      frame
        .getByAltText("Vector title page")
        .evaluate((im: HTMLImageElement) => im.naturalWidth),
    )
    .toBeGreaterThan(0);
  const vectorUrl = await frame
    .getByAltText("Vector title page")
    .getAttribute("src");
  const sanitized = await page.evaluate(
    async (url) => await (await fetch(url!)).text(),
    vectorUrl,
  );
  expect(sanitized).not.toMatch(
    /script|onload|foreignObject|leak.invalid|href/,
  );
  expect(await page.evaluate(() => (window as any).coverLeak)).toBeUndefined();
  await page.getByLabel("Choose book chapter").selectOption("1");
  await expect(
    frame.getByRole("heading", { name: "A tiny EPUB adventure" }),
  ).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Choose book chapter")).toHaveValue("1");
  await expect(
    frame.getByRole("heading", { name: "A tiny EPUB adventure" }),
  ).toBeVisible();
});
