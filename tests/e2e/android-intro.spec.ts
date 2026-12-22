import { test, expect } from "@playwright/test";

test.use({ serviceWorkers: "block" });

test("android launch intro animates the Mochi logo once per session", async ({
  page,
}) => {
  await page.addInitScript(() => {
    (window as Window & { mochiPreviewIntro?: boolean }).mochiPreviewIntro =
      true;
  });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  const intro = page.locator(".kawaii-intro");
  await expect(intro).toBeVisible();
  await expect(intro.locator(".kawaii-word")).toHaveText("mochi");
  await expect(intro.locator(".kawaii-cat")).toBeVisible();
  await expect(intro.locator(".kawaii-tagline")).toHaveText(
    "your little media universe",
  );
  await expect(intro).toHaveCount(0, { timeout: 4000 });
  // Reloading within the same WebView session doesn't repeat the intro.
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.locator(".kawaii-intro")).toHaveCount(0);
});

test("web browser does not show the native launch intro", async ({ page }) => {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.locator(".kawaii-intro")).toHaveCount(0);
});
