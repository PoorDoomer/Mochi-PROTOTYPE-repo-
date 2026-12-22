import { test, expect } from "@playwright/test";

test.use({ serviceWorkers: "block" });

test("manga reading language filters sources and asks MangaDex for that language", async ({
  page,
}) => {
  const requests: string[] = [];
  await page.route("**/api/manga?**", async (route) => {
    const url = route.request().url();
    requests.push(url);
    const params = new URL(url).searchParams;
    if (params.get("action") === "search")
      return route.fulfill({ json: { items: [], next: null } });
    if (params.get("action") === "details")
      return route.fulfill({
        json: {
          media: {
            id: "azora:arabic-one",
            sourceId: "arabic-one",
            mangaSource: "azora",
            title: "قصة عربية",
            kind: "manga",
            creator: "Azora",
            description: "وصف عربي للقصة",
            source: "Azora",
            cover: "",
            tags: [],
            languages: ["ar"],
            total: 100,
            unit: "%",
          },
        },
      });
    if (params.get("action") === "chapters")
      return route.fulfill({
        json: {
          chapters: [
            {
              id: "arabic-one/chapter-1",
              number: "1",
              title: "البداية",
              language: "ar",
              group: "Azora",
            },
          ],
          next: null,
        },
      });
    return route.fulfill({ json: { items: [], next: null } });
  });

  await page.goto("/manga");
  const readingLanguage = page.getByLabel("Reading language");
  await expect(readingLanguage).toBeVisible();
  await expect(
    page.getByRole("button", { name: "MangaKatana", exact: true }),
  ).toBeVisible();

  await readingLanguage.selectOption("ar");
  await expect
    .poll(() => requests.find((url) => url.includes("lang=ar")))
    .toBeTruthy();
  await expect(
    page.getByRole("button", { name: "Azora", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Manga Starz", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Mangalek", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "3Asq", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Manga Time", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "MangaKatana", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "MangaDex", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");

  // Opening an Arabic title keeps the preferred chapter language and sets RTL
  // direction on the text block.
  await page.goto("/manga/title/azora/arabic-one");
  await expect(page.locator(".manga-title h2")).toContainText("قصة عربية");
  await expect.poll(() => page.locator(".manga-title h2").getAttribute("dir")).toBe("rtl");
  await expect(page.getByLabel("Chapter language")).toHaveValue("ar");
  await expect(page.locator(".chapter-list")).toContainText("البداية");
});
