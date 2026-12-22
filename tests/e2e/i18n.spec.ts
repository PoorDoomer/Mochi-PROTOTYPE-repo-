import { test, expect } from "@playwright/test";

test.use({ serviceWorkers: "block" });

test("interface language translates the shell, sets RTL, persists and prioritizes matching manga sources", async ({
  page,
}) => {
  const requests: string[] = [];
  await page.route("**/api/manga?**", (route) => {
    requests.push(route.request().url());
    return route.fulfill({ json: { items: [], next: null } });
  });
  await page.goto("/appearance");
  await page.locator(".language-choice", { hasText: "العربية" }).click();
  await expect
    .poll(() => page.evaluate(() => document.documentElement.dir))
    .toBe("rtl");
  await expect
    .poll(() => page.evaluate(() => document.documentElement.lang))
    .toBe("ar");
  await expect(page.locator(".station-nav")).toContainText("الرئيسية");
  await expect(page.locator(".intro-banner h2").first()).toContainText(
    "خذ راحتك",
  );

  await page.reload();
  await expect(page.locator(".station-nav")).toContainText("الرئيسية");
  await page.goto("/manga");
  await expect(
    page.getByRole("button", { name: "Manga Starz", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Mangalek", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "MangaKatana", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "MangaDex", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect
    .poll(() =>
      requests.some(
        (url) => url.includes("source=mangadex") && url.includes("lang=ar"),
      ),
    )
    .toBe(true);

  await page.goto("/search?kind=manga&genre=Seinen");
  await expect(page.getByLabel("تصفية حسب النوع")).toHaveValue("Seinen");
  await expect(page.locator(".station-heading h1")).toContainText("بحث");
});
