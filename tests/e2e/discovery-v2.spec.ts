import { test, expect } from "@playwright/test";

test.use({ serviceWorkers: "block" });

test("daily mix mood lenses, More like this and Not for me steer the shelf", async ({
  page,
}) => {
  await page.goto("/explore");
  const mix = page.locator(".mix-grid").first();
  await expect(mix.locator(".mix-item").first()).toBeVisible();
  const moods = page.getByRole("group", { name: "Mood lenses" });
  await expect(moods).toBeVisible();
  const quiet = moods.getByRole("button", { name: /Quiet & healing/ });
  await quiet.click();
  await expect(quiet).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.locator(".mix-item-foot small").filter({ hasText: /Mood · Quiet/ }).first(),
  ).toBeVisible();

  const first = mix.locator(".mix-item").first();
  const seedTitle = (await first.locator(".card-title").textContent())!.trim();
  await first.hover();
  await first.getByRole("button", { name: /^More like / }).click();
  await expect(
    page.getByRole("button", { name: "Clear more like " + seedTitle }),
  ).toBeVisible();
  await expect(
    page
      .locator(".mix-item-foot small")
      .filter({ hasText: "More like " + seedTitle })
      .first(),
  ).toBeVisible();

  const secondTitle = (
    await mix.locator(".mix-item").nth(1).locator(".card-title").textContent()
  )!
    .trim();
  const second = mix.locator(".mix-item").nth(1);
  await second.hover();
  await second.getByRole("button", { name: "Not for me: " + secondTitle }).click();
  await expect(
    mix.locator(".mix-item .card-title", { hasText: secondTitle }),
  ).toHaveCount(0);
  const rejected = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("mochi.discovery.rejected") || "[]"),
  );
  expect(rejected.length).toBeGreaterThan(0);
});
