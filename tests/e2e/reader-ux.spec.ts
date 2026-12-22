import { test, expect, type Page } from "@playwright/test";

test.use({ serviceWorkers: "block" });

async function mangaFixture(page: Page, pageCount = 2) {
  await page.route("**/api/manga?**", (route) => {
    const params = new URL(route.request().url()).searchParams;
    const action = params.get("action");
    if (action === "details")
      return route.fulfill({
        json: {
          media: {
            id: "ux:garden",
            sourceId: "garden",
            mangaSource: "mangadex",
            title: "Garden story",
            kind: "manga",
            creator: "QA",
            description: "Deterministic manga fixture",
            source: "MangaDex",
            cover: "",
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
            { id: "one", number: "1", title: "Hello", language: "en", group: "QA" },
            { id: "two", number: "2", title: "Tomorrow", language: "en", group: "QA" },
          ],
          next: null,
        },
      });
    return route.fulfill({
      json: {
        pages: Array.from({ length: pageCount }, (_, index) => ({
          index,
          url:
            "https://uploads.mangadex.org/data-saver/ux/" +
            params.get("id") +
            "-" +
            index +
            ".png",
          width: 800,
          height: 2400,
        })),
      },
    });
  });
  const tallPage =
    '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="2400" viewBox="0 0 800 2400"><rect width="800" height="2400" fill="#f7f1ec"/><rect x="80" y="180" width="640" height="900" rx="24" fill="#e7d7e6"/><rect x="80" y="1220" width="640" height="900" rx="24" fill="#f4dbe7"/></svg>';
  await page.route("**/api/manga/image?**", (route) =>
    route.fulfill({
      body: tallPage,
      contentType: "image/svg+xml",
    }),
  );
}

async function commentsFixture(page: Page, text = "Lovely chapter thought.") {
  await page.route("**/api/discussions?**", (route) =>
    route.fulfill({
      json: {
        thread: { id: "thread-qa", locked: 0 },
        comments: [
          {
            id: "comment-1",
            author: "Mochi QA",
            body: text,
            spoiler: 0,
            created_at: new Date().toISOString(),
          },
        ],
        next: null,
      },
    }),
  );
}

test("manga chapter end comments never teleport and pull-to-continue is deliberate", async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      "mochi.manga.reader",
      JSON.stringify({
        mode: "webtoon",
        autoLayout: false,
        direction: "ltr",
        fit: "width",
        width: 900,
        chapterEdge: "pull",
      }),
    );
  });
  await mangaFixture(page);
  await commentsFixture(page);
  await page.goto("/read/manga/mangadex/garden/one");
  await expect(page.locator(".reader-title")).toContainText("Chapter 1");
  await expect(page.getByAltText("Manga page 1", { exact: true })).toBeVisible();

  // Let the resume/jump effect settle, then scroll to the comments. Staying
  // on chapter 1 here is the regression guard against edge auto-advance.
  await page.waitForTimeout(350);
  await page.evaluate(() =>
    window.scrollTo(0, document.documentElement.scrollHeight),
  );
  await expect
    .poll(() => page.evaluate(() => window.scrollY))
    .toBeGreaterThan(500);
  const end = page.locator(".chapter-end");
  await end.scrollIntoViewIfNeeded();
  await page.waitForTimeout(450);
  await expect(page).toHaveURL(/\/one$/);
  await expect(page.locator(".reader-title")).toContainText("Chapter 1");

  // Wheel events inside the end card/comments cannot auto-advance.
  await end.locator(".comments-heading").click();
  await expect(
    end.locator(".media-comments").getByText("Lovely chapter thought."),
  ).toBeVisible();
  await end.locator(".media-comments").hover();
  await page.mouse.wheel(0, 600);
  await page.mouse.wheel(0, 600);
  await page.waitForTimeout(250);
  await expect(page).toHaveURL(/\/one$/);
  await expect(page.locator(".reader-title")).toContainText("Chapter 1");

  // Chapter comments open in a slide-over drawer without leaving the page.
  await page
    .getByRole("button", { name: "Chapter comments", exact: true })
    .click();
  const drawer = page.getByRole("dialog", { name: "Chapter comments" });
  await expect(drawer).toBeVisible();
  await expect(drawer.getByText("Lovely chapter thought.")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(drawer).toHaveCount(0);
  await expect(page).toHaveURL(/\/one$/);

  // A deliberate pull past the end reveals progress, then advances.
  await page.evaluate(() => {
    window.scrollTo(0, document.documentElement.scrollHeight);
    const canvas = document.querySelector(".manga-canvas");
    canvas?.dispatchEvent(
      new WheelEvent("wheel", { deltaY: 120, bubbles: true, cancelable: true }),
    );
  });
  const pull = page.locator(".chapter-pull-indicator");
  await expect(pull).toBeVisible();
  await expect(pull).toContainText("Keep pulling for chapter 2");
  await page.evaluate(() => {
    const canvas = document.querySelector(".manga-canvas");
    for (let i = 0; i < 3; i++)
      canvas?.dispatchEvent(
        new WheelEvent("wheel", {
          deltaY: 150,
          bubbles: true,
          cancelable: true,
        }),
      );
  });
  await expect(page).toHaveURL(/\/two$/);
  await expect(page.locator(".reader-title")).toContainText("Chapter 2");
});

test("webtoon fullscreen keeps the reading position and loads pages while scrolling", async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      "mochi.manga.reader",
      JSON.stringify({
        mode: "webtoon",
        autoLayout: false,
        direction: "ltr",
        fit: "width",
        width: 900,
        chapterEdge: "pull",
      }),
    );
  });
  await mangaFixture(page, 8);
  await page.goto("/read/manga/mangadex/garden/one");
  await expect(page.getByAltText("Manga page 1", { exact: true })).toBeVisible();
  await page.waitForTimeout(400);
  await page.evaluate(() => window.scrollTo(0, 2600));
  await expect
    .poll(() => page.evaluate(() => window.scrollY))
    .toBeGreaterThan(1500);
  const beforeTitle = await page.locator(".reader-title span").textContent();

  await page
    .getByRole("button", { name: "Fullscreen reader", exact: true })
    .click();
  await expect
    .poll(() => page.evaluate(() => !!document.fullscreenElement))
    .toBe(true);
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (document.querySelector(".manga-reader") as HTMLElement).scrollTop,
      ),
    )
    .toBeGreaterThan(1500);
  await expect
    .poll(() => page.locator(".reader-title span").textContent())
    .toBe(beforeTitle);

  const expectVisiblePagesLoaded = async () => {
    await expect
      .poll(() =>
        page.evaluate(() => {
          const issues: number[] = [];
          document
            .querySelectorAll(".manga-virtual-strip > .manga-page")
            .forEach((node) => {
              const figure = node as HTMLElement;
              const rect = figure.getBoundingClientRect();
              if (rect.bottom <= 0 || rect.top >= innerHeight) return;
              const img = figure.querySelector("img");
              if (
                !img ||
                !figure.classList.contains("is-ready") ||
                getComputedStyle(img).opacity === "0"
              )
                issues.push(Number(figure.dataset.page));
            });
          return issues;
        }),
      )
      .toEqual([]);
  };
  await expectVisiblePagesLoaded();

  const pageBeforeScroll = await page.locator(".reader-title span").textContent();
  await page.evaluate(() => {
    const main = document.querySelector(".manga-reader") as HTMLElement;
    main.scrollTop += 3200;
  });
  await expect
    .poll(() => page.locator(".reader-title span").textContent())
    .not.toBe(pageBeforeScroll);
  await expectVisiblePagesLoaded();

  await page.keyboard.press("f");
  await expect
    .poll(() => page.evaluate(() => !!document.fullscreenElement))
    .toBe(false);
  await expect
    .poll(() => page.evaluate(() => window.scrollY))
    .toBeGreaterThan(1500);
  await expectVisiblePagesLoaded();
});

test("book reader opens comments in a drawer without leaving the book", async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      "mochi.library",
      JSON.stringify([
        {
          media: {
            id: "local:cozy-reader-book",
            title: "Cozy Book",
            kind: "book",
            creator: "QA",
            cover: "/assets/alice.jpg",
            year: 2026,
            description: "QA fixture",
            tags: [],
            source: "Imported",
            total: 1,
            unit: "pages",
            fileType: "txt",
            textUrl: "https://books.mochi.test/cozy.txt",
          },
          progress: 0,
          shelf: "Planned",
          favorite: false,
          addedAt: new Date().toISOString(),
        },
      ]),
    );
  });
  await page.route("https://books.mochi.test/cozy.txt", (route) =>
    route.fulfill({
      body: "A quiet lantern waits beside the window.",
      contentType: "text/plain",
      headers: { "Access-Control-Allow-Origin": "*" },
    }),
  );
  await commentsFixture(page, "Book club thought.");
  await page.goto("/read/" + encodeURIComponent("local:cozy-reader-book"));
  await expect(page.locator(".text-reader")).toContainText(
    "A quiet lantern waits beside the window.",
  );
  await page
    .getByRole("button", { name: "Reader comments", exact: true })
    .click();
  const drawer = page.getByRole("dialog", { name: "Reader comments" });
  await expect(drawer).toBeVisible();
  await expect(drawer.getByText("Book club thought.")).toBeVisible();
  await page
    .getByRole("button", { name: "Close Reader comments", exact: true })
    .click();
  await expect(drawer).toHaveCount(0);
  await expect(page.locator(".text-reader")).toContainText(
    "A quiet lantern waits beside the window.",
  );
});
