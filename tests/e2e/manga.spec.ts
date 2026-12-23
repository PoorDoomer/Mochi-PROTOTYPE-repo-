import { test, expect } from "@playwright/test";
const title = "58be6aa6-06cb-4ca5-bd20-f1392ce451fb",
  chapter = "ff4f79de-6102-4610-8327-539904cfe549";
test("@live real manga chapter pages render inside Mochi from four ported sources", async ({
  page,
}) => {
  test.setTimeout(150000);
  for (const [source, id] of [
    ["mangadex", title],
    ["mangafreak", "Yotsubato"],
    ["mangapill", "4907/yotsuba-to"],
    ["weebcentral", "01J76XY7JB4PBRG03G3EN1KCC1/Yotsubato"],
  ]) {
    if (source === "mangafreak") {
      await page.goto("/manga?source=mangafreak&q=Yotsuba");
      await page
        .locator(".manga-result")
        .filter({ hasText: "Yotsubato!" })
        .click();
    } else {
      await page.goto("/manga/title/" + source + "/" + encodeURIComponent(id));
    }
    const first = page.locator(".chapter-row").first();
    await expect(first).toBeVisible({ timeout: 25000 });
    await first.click();
    await expect(page).toHaveURL(/\/read\/manga\//);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    const image = page.getByAltText("Manga page 1", { exact: true });
    await expect(image).toBeVisible({ timeout: 25000 });
    await expect
      .poll(() => image.evaluate((im: HTMLImageElement) => im.naturalWidth), {
        timeout: 25000,
      })
      .toBeGreaterThan(100);
    await image.evaluate((im: HTMLImageElement) => im.decode());
    await expect(page.locator(".page-placeholder")).toHaveCount(0);
    await page.getByRole("button", { name: "Next page", exact: true }).click();
    const second = page.getByAltText("Manga page 2", { exact: true });
    await expect
      .poll(() => second.evaluate((im: HTMLImageElement) => im.naturalWidth), {
        timeout: 25000,
      })
      .toBeGreaterThan(100);
    await second.evaluate((im: HTMLImageElement) => im.decode());
    await expect(page.locator(".page-placeholder")).toHaveCount(0);
    await page.screenshot({
      path:
        "test-results/manga-" +
        source +
        "-" +
        test.info().project.name +
        ".png",
    });
    await page.reload();
    await expect(
      page.getByAltText("Manga page 2", { exact: true }),
    ).toBeVisible({ timeout: 25000 });
    await second.evaluate((im: HTMLImageElement) => im.decode());
    await expect(page.locator(".page-placeholder")).toHaveCount(0);
    await page
      .getByRole("button", { name: "Back to chapters", exact: true })
      .click();
    await expect(page.locator(".chapter-row").first()).toBeVisible();
    if (source === "mangafreak") {
      await page
        .getByRole("button", { name: "Manga sources", exact: true })
        .click();
      await expect(page).toHaveURL(/source=mangafreak&q=Yotsuba/);
      await expect(
        page.locator(".manga-result").filter({ hasText: "Yotsubato!" }),
      ).toBeVisible();
    }
  }
});
test("manga reader handles image failures, modes, direction, resume and offline downloads", async ({
  page,
  context,
}) => {
  const p = "/api/manga";
  await page.route("**" + p + "?**", async (route) => {
    const u = new URL(route.request().url());
    const action = u.searchParams.get("action");
    const data =
      action === "details"
        ? {
            media: {
              id: "mal:manga:104",
              title: "A reader test",
              kind: "manga",
              creator: "Test",
              cover: "",
              year: 2026,
              description: "Test manga",
              tags: [],
              source: "MangaDex",
              sourceId: title,
              mangaSource: "mangadex",
              total: 100,
              unit: "%",
            },
          }
        : action === "chapters"
          ? {
              chapters: [
                {
                  id: chapter,
                  number: "1",
                  title: "A cozy beginning",
                  language: "en",
                  group: "Test",
                },
              ],
              next: null,
            }
          : {
              pages: [0, 1, 2].map((i) => ({
                index: i,
                url:
                  "https://uploads.mangadex.org/data-saver/test/" + i + ".png",
              })),
            };
    await route.fulfill({ json: data });
  });
  let fail = true;
  await context.route("**/api/manga/image?**", async (route) => {
    if (fail) {
      fail = false;
      await route.fulfill({ status: 503, body: "Unavailable" });
    } else
      await route.fulfill({
        path: "public/icon-512.png",
        contentType: "image/png",
      });
  });
  await page.goto("/manga/title/mangadex/" + title);
  await page.locator(".chapter-row").first().click();
  await expect(
    page.getByRole("button", { name: "Retry page 1" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Retry page 1" }).click();
  await expect
    .poll(() =>
      page
        .getByAltText("Manga page 1")
        .evaluate((im: HTMLImageElement) => im.naturalWidth),
    )
    .toBeGreaterThan(0);
  await page.locator(".manga-canvas").click();
  await expect(
    page.getByRole("button", { name: "Show reader controls" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Show reader controls" }).click();
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByAltText("Manga page 2")).toBeVisible();
  await page
    .getByRole("button", { name: "Reader settings", exact: true })
    .click();
  await page
    .getByLabel("Reading direction", { exact: true })
    .selectOption("ltr");
  await page
    .getByLabel("Reading mode", { exact: true })
    .selectOption("vertical");
  await expect(page.locator(".mode-vertical")).toBeVisible();
  await page
    .getByRole("button", { name: "Download chapter", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Saved offline", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Close reader settings", exact: true })
    .click();
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await context.setOffline(true);
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Back to chapters", exact: true }),
  ).toBeVisible();
  await expect
    .poll(() =>
      page
        .locator(".manga-page img")
        .first()
        .evaluate((im: HTMLImageElement) => im.naturalWidth),
    )
    .toBeGreaterThan(0);
  await page
    .locator(".manga-page img")
    .first()
    .evaluate((im: HTMLImageElement) => im.decode());
  await expect(page.locator(".page-placeholder")).toHaveCount(0);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 2,
    ),
  ).toBe(true);
  await page
    .getByRole("button", { name: "Back to chapters", exact: true })
    .click();
  await expect(page.locator(".chapter-row")).toHaveCount(1);
  await expect(page.locator(".chapter-row")).toContainText("Saved offline");
  await context.setOffline(false);
  await page.goto("/downloads");
  await page.getByRole("button", { name: "Open A reader test", exact: true }).click();
  await expect(page.getByAltText("Manga page 1")).toBeVisible();
  await page.goto("/downloads");
  await page.getByRole("button", { name: "Delete chapter", exact: true }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Saved chapter removed." }),
  ).toBeVisible();
  const downloads = await page.evaluate(
    () =>
      new Promise<number>((resolve, reject) => {
        const req = indexedDB.open("mochi-files", 1);
        req.onsuccess = () => {
          const db = req.result;
          const keys = db
            .transaction("files")
            .objectStore("files")
            .getAllKeys();
          keys.onsuccess = () => {
            resolve(
              keys.result.filter((k) => String(k).includes(":download")).length,
            );
            db.close();
          };
          keys.onerror = () => reject(keys.error);
        };
        req.onerror = () => reject(req.error);
      }),
  );
  expect(downloads).toBe(0);
});
test("long manga feeds continue across batches and later downloaded chapters remain visible offline", async ({
  page,
  context,
}) => {
  const chapterId = (n: number) =>
    "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
  const row = (n: number) => ({
    id: chapterId(n),
    number: String(n),
    title: "Story " + n,
    language: "en",
    group: "Test",
  });
  await page.route("**/api/manga?**", async (route) => {
    const u = new URL(route.request().url()),
      action = u.searchParams.get("action");
    await route.fulfill({
      json:
        action === "details"
          ? {
              media: {
                id: "test:long",
                title: "A long manga",
                kind: "manga",
                description: "",
                tags: [],
                source: "MangaDex",
                sourceId: title,
                mangaSource: "mangadex",
                total: 100,
                unit: "%",
              },
            }
          : action === "chapters"
            ? Number(u.searchParams.get("offset")) === 100
              ? { chapters: [row(101), row(102)], next: null }
              : {
                  chapters: Array.from({ length: 100 }, (_, i) => row(i + 1)),
                  next: 100,
                }
            : {
                pages: [
                  {
                    index: 0,
                    url: "https://uploads.mangadex.org/data-saver/test/long.png",
                  },
                ],
              },
    });
  });
  await context.route("**/api/manga/image?**", (route) =>
    route.fulfill({ path: "public/icon-512.png", contentType: "image/png" }),
  );
  await page.goto("/manga/title/mangadex/" + title);
  await page.getByLabel("Find a chapter").fill("100");
  await page.locator(".chapter-row").click();
  await expect(page.locator(".immersive-header")).toContainText("Chapter 100");
  await page.getByRole("button", { name: "Next chapter", exact: true }).click();
  await expect(page.locator(".immersive-header")).toContainText("Chapter 101");
  await page
    .getByRole("button", { name: "Back to chapters", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Load more chapters", exact: true })
    .click();
  await page.getByLabel("Find a chapter").fill("102");
  await page.locator(".chapter-row").click();
  await expect(page.locator(".immersive-header")).toContainText("Chapter 102");
  await expect(
    page.getByRole("button", { name: "Next chapter", exact: true }),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: "Reader settings", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Download chapter", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Saved offline", exact: true }),
  ).toBeVisible();
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await context.setOffline(true);
  await page
    .getByRole("button", { name: "Close reader settings", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Back to chapters", exact: true })
    .click();
  await expect(page.locator(".chapter-row")).toHaveCount(1);
  await expect(page.locator(".chapter-row")).toContainText("Chapter 102");
  await page.locator(".chapter-row").click();
  await expect
    .poll(() =>
      page
        .getByAltText("Manga page 1", { exact: true })
        .evaluate((im: HTMLImageElement) => im.naturalWidth),
    )
    .toBeGreaterThan(0);
});
test("empty language, unavailable chapter and unknown source recover inside the app", async ({
  page,
}) => {
  await page.route("**/api/manga?**", async (route) => {
    const u = new URL(route.request().url());
    if (u.searchParams.get("action") === "details")
      return route.fulfill({
        json: {
          media: {
            id: "test",
            title: "Empty manga",
            languages: ["en", "ja"],
            kind: "manga",
            description: "",
            tags: [],
            source: "Test",
          },
        },
      });
    if (u.searchParams.get("action") === "chapters")
      return route.fulfill({ json: { chapters: [], next: null } });
    return route.fulfill({
      status: 400,
      json: { error: "This chapter is unavailable." },
    });
  });
  await page.goto("/manga/title/mangadex/" + title);
  await expect(
    page.getByRole("heading", { name: "No chapters in this language" }),
  ).toBeVisible();
  await page.getByLabel("Chapter language").selectOption("ja");
  await expect(
    page.getByRole("button", { name: "Find another edition" }),
  ).toBeVisible();
  await page.goto("/read/manga/mangadex/" + title + "/" + chapter);
  await expect(page.getByRole("alert")).toContainText(
    "This chapter is unavailable.",
  );
  await expect(
    page.getByRole("button", { name: "Retry chapter" }),
  ).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("chapter selection supports selecting individual chapters and select all for downloads", async ({
  page,
}) => {
  await page.route("**/api/manga?**", async (route) => {
    const u = new URL(route.request().url());
    const action = u.searchParams.get("action");
    if (action === "details")
      return route.fulfill({
        json: {
          media: {
            id: "mangadex:test-select",
            title: "Selectable manga",
            kind: "manga",
            description: "",
            tags: [],
            source: "MangaDex",
            sourceId: "test-select",
            mangaSource: "mangadex",
            total: 3,
            unit: "chapters",
          },
        },
      });
    if (action === "chapters")
      return route.fulfill({
        json: {
          chapters: [1, 2, 3].map((n) => ({
            id: "select-ch" + n,
            number: String(n),
            title: "Story " + n,
            language: "en",
            group: "Test",
          })),
          next: null,
        },
      });
    return route.fulfill({ json: { pages: [] } });
  });
  await page.goto("/manga/title/mangadex/test-select");
  await expect(
    page.getByRole("button", { name: "Download listed chapters", exact: true }),
  ).toBeVisible();
  await page.getByLabel("Select chapter 1").check();
  await expect(page.locator(".chapter-count")).toContainText("1 selected");
  await expect(
    page.getByRole("button", { name: "Download selected (1)", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Select all", exact: true }).click();
  await expect(page.locator(".chapter-count")).toContainText("3 selected");
  await expect(
    page.getByRole("button", { name: "Download selected (3)", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Deselect all", exact: true }).click();
  await expect(page.locator(".chapter-count")).not.toContainText("selected");
  await expect(
    page.getByRole("button", { name: "Download listed chapters", exact: true }),
  ).toBeVisible();
});
