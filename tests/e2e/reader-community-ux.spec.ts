import { test, expect, type Page } from "@playwright/test";
import { strToU8, zipSync } from "fflate";

test.use({ serviceWorkers: "block" });

async function makePagePng(kind: "border" | "panels") {
  const mod: any = await import("sharp");
  const sharp = mod.default || mod;
  const rect = async (width: number, height: number, background: string) =>
    sharp({ create: { width, height, channels: 3, background } })
      .png()
      .toBuffer();
  const composites =
    kind === "border"
      ? [{ input: await rect(320, 1120, "#7a7a7a"), left: 40, top: 40 }]
      : [
          { input: await rect(340, 440, "#444444"), left: 30, top: 80 },
          { input: await rect(340, 440, "#555555"), left: 30, top: 680 },
        ];
  return sharp({
    create: { width: 400, height: 1200, channels: 3, background: "#ffffff" },
  })
    .composite(composites)
    .png()
    .toBuffer();
}

async function mangaRoutes(page: Page, image: Buffer) {
  await page.route("**/api/manga?**", (route) => {
    const params = new URL(route.request().url()).searchParams;
    const action = params.get("action");
    if (action === "details")
      return route.fulfill({
        json: {
          media: {
            id: "ux:chef",
            sourceId: "chef",
            mangaSource: "mangadex",
            title: "Chef's Kiss Manga",
            kind: "manga",
            creator: "QA",
            description: "Deterministic panel fixture",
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
            { id: "one", number: "1", title: "Beginning", language: "en", group: "QA" },
            { id: "two", number: "2", title: "Tomorrow", language: "en", group: "QA" },
          ],
          next: null,
        },
      });
    return route.fulfill({
      json: {
        pages: [0, 1].map((index) => ({
          index,
          url:
            "https://uploads.mangadex.org/data-saver/ux/chef-" +
            params.get("id") +
            "-" +
            index +
            ".png",
          width: 400,
          height: 1200,
        })),
      },
    });
  });
  await page.route("**/api/manga/image?**", (route) =>
    route.fulfill({
      body: image,
      contentType: "image/png",
    }),
  );
}

test("manga auto-trim removes scan borders and guided panel view moves panel to panel", async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      "mochi.manga.reader",
      JSON.stringify({
        mode: "paged",
        autoLayout: false,
        direction: "rtl",
        fit: "height",
        width: 900,
      }),
    );
  });
  await mangaRoutes(page, await makePagePng("panels"));
  await page.goto("/read/manga/mangadex/chef/one");
  await expect(page.getByAltText("Manga page 1", { exact: true })).toBeVisible();
  await page
    .getByRole("button", { name: "Reader settings", exact: true })
    .click();
  await page.getByLabel("Auto-trim scan borders").check();
  await page
    .getByRole("button", { name: "Close reader settings", exact: true })
    .click();
  await expect
    .poll(() =>
      page
        .locator(".page-crop img")
        .first()
        .evaluate((image: HTMLImageElement) =>
          image.style.width ? parseFloat(image.style.width) : 0,
        ),
    )
    .toBeGreaterThan(105);
  const cropLeft = await page
    .locator(".page-crop img")
    .first()
    .evaluate((image: HTMLImageElement) => parseFloat(image.style.left));
  expect(cropLeft).toBeLessThan(0);

  // Guided panel view uses the worker's two detected panel boxes.
  await page
    .getByRole("button", { name: "Reader settings", exact: true })
    .click();
  await page.getByLabel(/Guided panel view/).click();
  await expect(page.locator(".guided-panel-stage")).toBeVisible();
  await expect(page.locator(".guided-panel-bar [role=status]")).toContainText(
    "Panel 1 / 2",
  );
  await page.getByRole("button", { name: "Next panel", exact: true }).click();
  await expect(page.locator(".guided-panel-bar [role=status]")).toContainText(
    "Panel 2 / 2",
  );
  await page.getByRole("button", { name: "Next panel", exact: true }).click();
  await expect(page.locator(".guided-panel-bar [role=status]")).toContainText(
    "Page 2 / 2",
  );
  await expect(page.locator(".guided-panel-bar [role=status]")).toContainText(
    "Panel 1 / 2",
  );
});

test("manga chapter drawer searches chapters and remembers the title layout", async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      "mochi.manga.reader",
      JSON.stringify({
        mode: "paged",
        autoLayout: false,
        direction: "rtl",
        fit: "height",
        width: 900,
      }),
    );
  });
  await mangaRoutes(page, await makePagePng("panels"));
  await page.goto("/read/manga/mangadex/chef/one");
  await expect(page.getByAltText("Manga page 1", { exact: true })).toBeVisible();
  await page
    .getByRole("button", { name: "Reader settings", exact: true })
    .click();
  await page.getByLabel("Reading mode").selectOption("webtoon");
  await expect(page.locator(".manga-reader")).toHaveClass(/mode-webtoon/);
  await page
    .getByRole("button", { name: "Close reader settings", exact: true })
    .click();
  await expect
    .poll(() =>
      page.evaluate(() =>
        localStorage.getItem("mochi.manga.profile.mangadex:chef"),
      ),
    )
    .toContain("webtoon");
  await page.getByRole("button", { name: "Chapter list", exact: true }).click();
  const drawer = page.getByRole("dialog", { name: "Chapter list" });
  await expect(drawer).toBeVisible();
  await drawer.getByLabel("Search chapters").fill("Tomorrow");
  await expect(drawer.locator(".chapter-drawer-row")).toHaveCount(1);
  await drawer.getByRole("button", { name: /Chapter 2/ }).click();
  await expect(page).toHaveURL(/\/two$/);
  await expect(page.locator(".manga-reader")).toHaveClass(/mode-webtoon/);
});

function smallEpub() {
  const chapter = `<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>First lantern</title></head><body><h1>First lantern</h1><p>The quiet garden keeps a lantern beside every window and the cat turns each page slowly through the long evening.</p><p>Another paragraph waits on the shelf for a careful reader with tea.</p></body></html>`;
  return zipSync({
    mimetype: strToU8("application/epub+zip"),
    "META-INF/container.xml": strToU8(
      '<container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>',
    ),
    "OEBPS/content.opf": strToU8(
      '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">chef-book</dc:identifier><dc:title>Chef book</dc:title><dc:language>en</dc:language></metadata><manifest><item id="c1" href="one.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c1"/></spine></package>',
    ),
    "OEBPS/one.xhtml": strToU8(chapter),
  });
}

test("EPUB theme, tap-to-highlight and inline note work without leaving the book", async ({
  page,
}) => {
  await page.goto("/library");
  await page.getByLabel("Import media files").setInputFiles({
    name: "chef-book.epub",
    mimeType: "application/epub+zip",
    buffer: Buffer.from(smallEpub()),
  });
  await page
    .getByRole("button", { name: "Read now chef-book", exact: true })
    .click();
  const iframe = page.locator(".epub-reader iframe");
  await expect(iframe).toBeVisible();
  await page.getByLabel("EPUB theme").selectOption("oled");
  const frame = await (await iframe.elementHandle())!.contentFrame();
  if (!frame) throw new Error("EPUB frame missing");
  await expect
    .poll(() =>
      frame.evaluate(() =>
        document.documentElement.style.getPropertyValue("--epub-bg"),
      ),
    )
    .toBe("#000000");
  await expect(
    frame.evaluate(() => document.documentElement.classList.contains("epub-pages")),
  ).resolves.toBe(false);

  const selectFirstParagraph = async () => {
    await frame.evaluate(() => {
      const p = document.querySelector("p");
      if (!p) return;
      const range = document.createRange();
      range.selectNodeContents(p);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      window.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    });
  };
  await selectFirstParagraph();
  const popover = page.getByRole("dialog", { name: "Word lookup" });
  await expect(popover).toBeVisible();
  await popover.getByRole("button", { name: "Highlight", exact: true }).click();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem("mochi.workspace") || "{}")
            .annotations?.length,
      ),
    )
    .toBe(1);
  await expect(frame.locator("mark[data-mochi]").first()).toBeVisible();

  await selectFirstParagraph();
  await expect(popover).toBeVisible();
  await popover.getByLabel("Passage note").fill("A cozy lantern image.");
  await popover.getByRole("button", { name: "Save note", exact: true }).click();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem("mochi.workspace") || "{}")
            .annotations?.length,
      ),
    )
    .toBe(2);
});

test("community deep link, shelf feed and progress-aware spoiler shield", async ({
  page,
}) => {
  const threads = [
    {
      id: "t-shelf",
      title: "Garden Story ep 8 theory",
      body: "Episode 8 twist changes everything.",
      category: "Anime",
      author: "QA",
      created_at: new Date().toISOString(),
      media_id: "title:anime:garden",
      media_title: "Garden Story",
      votes: 5,
      replies: 2,
      spoiler: 1,
      scope: "episode:s1:e8",
    },
    {
      id: "t-other",
      title: "Unrelated movie chat",
      body: "A different film conversation.",
      category: "Movies",
      author: "QA",
      created_at: new Date().toISOString(),
      media_id: "imdb:tt999",
      media_title: "Other Film",
      votes: 0,
      replies: 0,
      spoiler: 0,
      scope: "",
    },
  ];
  await page.addInitScript(() => {
    localStorage.setItem(
      "mochi.library",
      JSON.stringify([
        {
          media: {
            id: "mal:anime:999",
            title: "Garden Story",
            kind: "anime",
            creator: "Mochi",
            cover: "/assets/frieren.jpg",
            year: 2026,
            description: "QA anime fixture",
            tags: [],
            source: "QA",
            total: 12,
            unit: "episodes",
          },
          progress: 3,
          shelf: "In progress",
          favorite: false,
          addedAt: new Date().toISOString(),
        },
      ]),
    );
  });
  await page.route("**/api/forum", (route) =>
    route.fulfill({ json: { threads } }),
  );
  await page.route("**/api/forum/subscriptions", (route) =>
    route.fulfill({ json: { ids: [] } }),
  );
  await page.route("**/api/forum/t-shelf", (route) =>
    route.fulfill({
      json: { thread: threads[0], replies: [] },
    }),
  );
  await page.goto("/community?thread=t-shelf");
  const dialog = page.getByRole("dialog", { name: "Garden Story ep 8 theory" });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator(".thread-detail-media")).toContainText(
    "Garden Story",
  );
  await expect(dialog.locator(".spoiler-shield-note")).toContainText(
    "You're on episode 3",
  );
  await dialog
    .getByRole("button", { name: /Reveal spoiler · You're on episode 3/ })
    .click();
  await expect(dialog.getByText("Episode 8 twist changes everything.")).toBeVisible();
  await dialog.getByRole("button", { name: "Close dialog" }).click();
  await expect(dialog).toHaveCount(0);

  await page.getByRole("tab", { name: "For your shelves" }).click();
  await expect(page.locator(".thread-card")).toHaveCount(1);
  await expect(page.locator(".thread-card")).toContainText(
    "Garden Story ep 8 theory",
  );
  await expect(page.locator(".thread-card")).not.toContainText(
    "Unrelated movie chat",
  );
});
