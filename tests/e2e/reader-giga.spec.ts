import { test, expect } from "@playwright/test";

test.use({ serviceWorkers: "block" });

test("reader hydrates color previews from the pages manifest and Shift+D opens the Stats for Nerds HUD", async ({
  page,
}) => {
  const colorPreview = Buffer.alloc(42, 0x3f).toString("base64url");
  const preview = Buffer.alloc(28, 0xff).toString("base64url");
  await page.route("**/api/manga?**", (route) => {
    const params = new URL(route.request().url()).searchParams;
    const action = params.get("action");
    if (action === "details")
      return route.fulfill({
        json: {
          media: {
            id: "asura:giga-qa",
            sourceId: "giga-qa",
            mangaSource: "asura",
            title: "Giga QA",
            kind: "manga",
            creator: "QA",
            source: "Asura",
            cover: "",
            year: 2026,
            description: "",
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
            { id: "one", number: "1", title: "", language: "en", group: "QA" },
          ],
          next: null,
        },
      });
    return route.fulfill({
      json: {
        pages: [
          {
            index: 0,
            url: "https://cdn.asurascans.com/asura-images/chapters/giga-0.png",
            width: 192,
            height: 192,
            preview,
            colorPreview,
          },
          {
            index: 1,
            url: "https://cdn.asurascans.com/asura-images/chapters/giga-1.png",
            width: 192,
            height: 192,
          },
        ],
      },
    });
  });
  await page.route("**/api/manga/image?**", async (route) => {
    const target = decodeURIComponent(route.request().url());
    if (target.includes("giga-0.png")) {
      await new Promise((resolve) => setTimeout(resolve, 700));
    }
    await route.fulfill({
      path: "public/icon-192.png",
      contentType: "image/png",
    });
  });
  await page.goto("/read/manga/asura/giga-qa/one");
  await expect(page.locator(".page-preview").first()).toBeVisible();
  const background = await page
    .locator(".page-preview")
    .first()
    .evaluate((node: HTMLElement) => node.style.backgroundImage);
  expect(background).toContain("data:image/png");

  await page.keyboard.press("Shift+D");
  const hud = page.getByRole("region", { name: "Performance HUD" });
  await expect(hud).toBeVisible();
  await expect(hud).toContainText("Stats for nerds");
  await expect(hud).toContainText("FPS");
  await expect(hud).toContainText("GPU");
  await expect(hud).toContainText("Decode pool");
  await expect(hud).toContainText("Prefetch");
  await page.keyboard.press("Shift+D");
  await expect(hud).toHaveCount(0);

  await page
    .getByRole("button", { name: "Reader settings", exact: true })
    .click();
  await page.getByLabel("Performance HUD · Shift + D").check();
  await expect(
    page.getByRole("button", { name: "Close reader settings", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Close reader settings", exact: true })
    .click();
  await expect(hud).toBeVisible();
  await hud.getByRole("button", { name: "Close performance HUD" }).click();
  await expect(hud).toHaveCount(0);
});
