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
  const viewportWidth = await page.evaluate(() => innerWidth);
  // The navbar world icon opens a styled language menu inside the viewport.
  await page.getByRole("button", { name: "تغيير اللغة" }).click();
  const languageMenu = page.locator(".language-menu");
  await expect(languageMenu).toBeVisible();
  const languageBox = await languageMenu.boundingBox();
  expect(languageBox).not.toBeNull();
  expect(languageBox!.x).toBeGreaterThanOrEqual(0);
  expect(languageBox!.x + languageBox!.width).toBeLessThanOrEqual(
    viewportWidth + 0.5,
  );
  await page.keyboard.press("Escape");
  // The profile popover is also no longer clipped off the left edge in RTL.
  await page.getByRole("button", { name: "فتح قائمة الملف الشخصي" }).click();
  const profileMenu = page.locator(".profile-menu");
  await expect(profileMenu).toBeVisible();
  await expect(profileMenu.locator(".profile-language")).toHaveCount(0);
  const profileBox = await profileMenu.boundingBox();
  expect(profileBox).not.toBeNull();
  expect(profileBox!.x).toBeGreaterThanOrEqual(0);
  expect(profileBox!.x + profileBox!.width).toBeLessThanOrEqual(
    viewportWidth + 0.5,
  );
  await page.keyboard.press("Escape");

  await page.reload();
  await expect(page.locator(".station-nav")).toContainText("الرئيسية");
  // RTL mobile drawer must open from the right, keep its header clear,
  // and scroll to the bottom without clipping the final items.
  await page.getByRole("button", { name: "فتح التنقل" }).click();
  const sidebar = page.locator(".sidebar.mobile-open");
  await expect(sidebar).toBeVisible();
  // RTL drawer slides in from the right edge of the actual viewport.
  await expect
    .poll(async () => {
      const box = await sidebar.boundingBox();
      return box ? Math.round(box.x + box.width) : null;
    })
    .toBe(viewportWidth);
  const sidebarBox = await sidebar.boundingBox();
  expect(sidebarBox).not.toBeNull();
  expect(sidebarBox!.x).toBeGreaterThan(0);
  expect(sidebarBox!.x + sidebarBox!.width).toBeLessThanOrEqual(
    viewportWidth + 0.5,
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 2,
    ),
  ).toBe(true);
  const logoMascotBox = await sidebar.locator(".station-logo img").boundingBox();
  const closeBox = await sidebar.locator(".mobile-close").boundingBox();
  expect(logoMascotBox).not.toBeNull();
  expect(closeBox).not.toBeNull();
  expect(closeBox!.x + closeBox!.width).toBeLessThan(logoMascotBox!.x);
  expect(
    await sidebar.evaluate((el) => getComputedStyle(el).overflowY),
  ).toBe("auto");
  await sidebar.evaluate((el) => el.scrollTo(0, el.scrollHeight));
  await expect(sidebar.locator(".sidebar-version")).toBeVisible();
  await sidebar.locator(".mobile-close").click();
  await expect(sidebar).toHaveCount(0);
  // Directional chevrons are mirrored in RTL. Use the spotlight arrows since
  // the format-rail chevrons are hidden on narrow screens.
  await page.goto("/");
  const spotlightChevron = page
    .locator(".spotlight .scene-nav button svg")
    .first();
  await expect(spotlightChevron).toBeVisible();
  await expect
    .poll(() => spotlightChevron.evaluate((el) => getComputedStyle(el).transform))
    .toMatch(/matrix\(-1/);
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
