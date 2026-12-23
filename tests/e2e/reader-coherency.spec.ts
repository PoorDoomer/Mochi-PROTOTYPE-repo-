import { test, expect } from "@playwright/test";

test.use({ serviceWorkers: "block" });

test("reader keeps chapter-search focus and shortcuts work after chrome focus", async ({
  page,
}) => {
  await page.goto("/read/manga/mochi/delivery/letter");
  await expect(page.locator(".reader-title h1")).toHaveText("The Last Delivery");
  const select = page.locator(".chapter-select");
  await expect(select).toBeVisible();
  expect((await select.boundingBox())?.width || 0).toBeGreaterThan(140);

  await page.locator(".fullscreen-button").focus();
  await page.keyboard.press("f");
  await expect(page.locator(".manga-reader")).toHaveClass(/chrome-hidden/);
  await page.keyboard.press("Escape");
  await expect(page.locator(".manga-reader")).not.toHaveClass(/chrome-hidden/);

  await page.locator(".chapter-list-button").click();
  const input = page.locator(".chapter-search");
  await input.click();
  await input.pressSequentially("train", { delay: 25 });
  await expect(input).toHaveValue("train");
  await expect(input).toBeFocused();
  await expect(page.locator(".reader-shortcuts-card")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.locator(".chapters-drawer")).toHaveCount(0);
});

test("switching chapters happens in place without a generic loader and reports truthful progress", async ({
  page,
}) => {
  await page.goto("/read/manga/mochi/delivery/letter");
  const reader = page.locator(".manga-reader");
  await expect(reader.locator(".reader-title h1")).toHaveText("The Last Delivery");
  await reader.evaluate((node) => {
    (window as any).__readerNode = node;
    (window as any).__sawGenericLoader = false;
    const observer = new MutationObserver(() => {
      if (document.querySelector(".manga-reader-loading")) {
        (window as any).__sawGenericLoader = true;
      }
    });
    observer.observe(document.body, { subtree: true, childList: true });
  });
  // Page 3 of 3 in chapter 1 of 2 is 50%, never 100%.
  for (let i = 0; i < 2; i++) {
    await page.getByRole("button", { name: "Next page", exact: true }).click();
    await expect(reader.locator(".reader-title span")).toContainText(
      `${i + 2} / 3`,
    );
  }
  await expect
    .poll(() =>
      page.evaluate(() => {
        const history = JSON.parse(localStorage.getItem("mochi.history") || "[]");
        return history.find(
          (item: { mediaId?: string; progress?: number }) =>
            item.mediaId === "mochi:delivery",
        )?.progress;
      }),
    )
    .toBe(50);

  await page.getByRole("button", { name: "Next chapter", exact: true }).click();
  await expect(reader.locator(".reader-title span")).toContainText("Chapter 2");
  await expect(reader.locator(".reader-title h1")).toHaveText("The Last Delivery");
  expect(
    await page.evaluate(() => (window as any).__readerNode === document.querySelector(".manga-reader")),
  ).toBe(true);
  expect(await page.evaluate(() => (window as any).__sawGenericLoader)).toBe(false);
  await expect(page).toHaveURL(/\/read\/manga\/mochi\/delivery\/train$/);
});
