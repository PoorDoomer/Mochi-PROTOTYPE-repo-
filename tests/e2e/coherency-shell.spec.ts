import { test, expect } from "@playwright/test";

test.use({ serviceWorkers: "block" });

test("header search is submit-only and offers browsing intents", async ({
  page,
}) => {
  await page.goto("/");
  const field = page.locator('input[aria-label="Search all media"]');
  await expect(field).toBeVisible();
  await field.fill("manhwa");
  await page.waitForTimeout(600);
  // Typing must not auto-navigate away.
  expect(new URL(page.url()).pathname).toBe("/");
  const intents = page.locator("#global-search-suggestions");
  await expect(intents).toBeVisible();
  await expect(
    intents.getByRole("option", { name: "Browse Manhwa", exact: true }),
  ).toBeVisible();
  await intents.getByRole("option", { name: "Browse Manhwa", exact: true }).click();
  await expect
    .poll(() => new URL(page.url()).pathname)
    .toBe("/explore");
  await expect
    .poll(() => {
      const params = new URL(page.url()).searchParams;
      return params.get("kind") + ":" + params.get("format");
    })
    .toBe("manga:manhwa");

  await page.goto("/");
  await field.fill("garden");
  await expect(
    page.locator("#global-search-suggestions").getByRole("option", {
      name: /Search everywhere for/,
    }),
  ).toBeVisible();
  await field.press("Enter");
  await expect.poll(() => new URL(page.url()).pathname).toBe("/search");
  expect(new URL(page.url()).searchParams.get("q")).toBe("garden");
});

test("one navigation registry keeps active states and labels coherent", async ({
  page,
}) => {
  const mobile = (page.viewportSize()?.width ?? 1440) <= 760;
  const drawerCurrent = page.locator(
    '.sidebar .nav-item[aria-current="page"]',
  );
  const topCurrent = page.locator(
    '.station-nav .nav-item[aria-current="page"]',
  );
  const dockCurrent = page.locator('.pocket-nav a[aria-current="page"]');

  await page.goto("/explore");
  await expect(drawerCurrent).toHaveText("Discover");
  await expect(topCurrent).toHaveText("Discover");
  if (mobile) await expect(dockCurrent).toHaveAttribute("href", "/explore");

  await page.goto("/manga");
  await expect(drawerCurrent).toHaveText("Read manga");
  // Discover must not claim /manga on desktop or in the dock.
  await expect(topCurrent).toHaveCount(0);
  if (mobile) await expect(dockCurrent).toHaveCount(0);

  await page.goto("/search");
  await expect(topCurrent).toHaveText("Discover");
  await expect(drawerCurrent).toHaveText("Discover");
  if (mobile) {
    await expect(dockCurrent).toHaveAttribute("href", "/search");
    await expect(dockCurrent).toContainText("Search");
  }

  await page.goto("/statistics");
  await expect(drawerCurrent).toHaveText("Reading stats");
  await page.goto("/appearance");
  await expect(drawerCurrent).toHaveText("Make it yours");
  await page.goto("/community");
  await expect(topCurrent).toHaveText("Community");
  if (mobile) {
    await expect(dockCurrent).toContainText("Community");
    await expect(page.locator(".pocket-nav")).not.toContainText("Forum");
  }
});

test("home format rail includes a Manhwa chip that opens the Manhwa shelf", async ({
  page,
}) => {
  await page.goto("/");
  const chip = page.locator('.format-rail button[data-format="manhwa"]');
  await expect(chip).toBeVisible();
  await expect(chip).toContainText("Manhwa");
  await chip.click();
  await expect(page).toHaveURL(/\/explore\?kind=manga&format=manhwa$/);
  await expect(
    page.locator('.discovery-type-tabs [role="tab"][aria-selected="true"]'),
  ).toHaveText("Manhwa");
});

test("reader-only web surfaces hide native video controls and film-only copy", async ({
  page,
}) => {
  await page.goto("/appearance");
  await expect(page.getByText("Your favorite player", { exact: true })).toHaveCount(0);
  await page.goto("/about");
  await expect(page.locator("body")).not.toContainText("manga, books, research and films");
  await page.goto("/community");
  await expect(page.locator(".native-only-tag")).toHaveCount(2);
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "Browse films Movie night" }),
  ).toHaveCount(0);
  await page.locator(".story-dots button").nth(2).click();
  await expect(page.locator(".spotlight h2")).toHaveText(
    "Watch in the Mochi apps",
  );
  await page
    .getByRole("button", { name: "Watch in Mochi apps", exact: true })
    .click();
  await expect.poll(() => new URL(page.url()).pathname).toBe("/guide");
  expect(new URL(page.url()).searchParams.get("q")).toBe("watch");
});
