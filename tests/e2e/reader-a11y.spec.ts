import { test, expect, type Page } from "@playwright/test";

test.use({ serviceWorkers: "block" });

async function importAndOpen(page: Page, file: string) {
  const title = file.replace(/\.[^.]+$/, "");
  await page.goto("/library");
  await page.getByLabel("Import media files").setInputFiles("tests/fixtures/" + file);
  await expect(page.getByRole("status")).toContainText("Ready for offline");
  await page.getByRole("button", { name: "Read now " + title, exact: true }).click();
}

test("manga settings and drawer dialogs trap focus and restore it on close", async ({ page }) => {
  await page.goto("/read/manga/mochi/delivery/letter");
  await expect(page.getByAltText("Manga page 1", { exact: true })).toBeVisible();
  const settingsTrigger = page.getByRole("button", { name: "Reader settings", exact: true });
  await settingsTrigger.click();
  const settingsDialog = page.getByRole("dialog", { name: "Reader settings panel" });
  await expect(settingsDialog).toBeVisible();
  await expect(settingsDialog).toHaveAttribute("aria-modal", "true");
  expect(await settingsDialog.evaluate((node) => node.contains(document.activeElement))).toBe(true);
  const wrap = await settingsDialog.evaluate((node) => {
    const controls = Array.from(node.querySelectorAll<HTMLElement>("button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),a[href],[tabindex='0']")).filter((el) => el.getClientRects().length);
    controls[controls.length - 1].focus();
    return controls.length;
  });
  expect(wrap).toBeGreaterThan(1);
  await page.keyboard.press("Tab");
  expect(await settingsDialog.evaluate((node) => node.contains(document.activeElement))).toBe(true);
  await page.keyboard.press("Escape");
  await expect(settingsDialog).toHaveCount(0);
  await expect(settingsTrigger).toBeFocused();

  const chapterTrigger = page.locator(".chapter-list-button");
  await chapterTrigger.click();
  const drawer = page.getByRole("dialog", { name: "Chapter list" });
  await expect(drawer).toBeVisible();
  const search = drawer.getByLabel("Search chapters", { exact: true });
  await search.click();
  await search.pressSequentially("train?");
  await expect(search).toHaveValue("train?");
  await expect(page.locator(".reader-shortcuts-card")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(drawer).toHaveCount(0);
  await expect(chapterTrigger).toBeFocused();

  await page.keyboard.press("?");
  const shortcuts = page.getByRole("dialog", { name: "Reader keyboard shortcuts" });
  await expect(shortcuts).toBeVisible();
  await expect(shortcuts.getByRole("button", { name: "Close keyboard shortcuts", exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(shortcuts).toHaveCount(0);
});

test("PDF text layer is exposed to assistive technology and selectable text is available", async ({ page }) => {
  await importAndOpen(page, "little.pdf");
  await expect(page.getByLabel("PDF page", { exact: true })).toHaveValue("1");
  await expect(page.getByRole("img", { name: "PDF page 1", exact: true })).toBeVisible();
  const layer = page.getByRole("group", { name: "PDF page 1 text", exact: true });
  await expect(layer).toBeVisible();
  await expect(layer).not.toHaveAttribute("aria-hidden", "true");
  await expect.poll(async () => (await layer.textContent()) || "", { timeout: 20000 }).toContain("little");
  await page.getByText("Selectable page text", { exact: true }).click();
  await expect(page.locator(".pdf-selectable-text")).toContainText("little");
});

test("primary reader touch targets are at least 44px", async ({ page }) => {
  await page.goto("/read/manga/mochi/delivery/letter");
  await expect(page.getByAltText("Manga page 1", { exact: true })).toBeVisible();
  const selectors = [
    ".manga-reader .immersive-header .icon-button",
    ".manga-reader .immersive-footer .icon-button",
    ".manga-reader .zoom-controls .icon-button",
    ".manga-reader .zoom-controls .text-button",
    ".manga-reader .layout-quick button",
  ];
  for (const selector of selectors) {
    const boxes = await page.locator(selector).evaluateAll((nodes) =>
      nodes.filter((node) => (node as HTMLElement).getClientRects().length).map((node) => {
        const rect = node.getBoundingClientRect();
        return { w: rect.width, h: rect.height };
      }),
    );
    if (selector.includes(".immersive-header") || selector.includes(".immersive-footer")) expect(boxes.length).toBeGreaterThan(0);
    for (const box of boxes) {
      expect(box.w).toBeGreaterThanOrEqual(43.5);
      expect(box.h).toBeGreaterThanOrEqual(43.5);
    }
  }
  await page.getByRole("button", { name: "Reader settings", exact: true }).click();
  const closeButton = page.getByRole("button", { name: "Close reader settings", exact: true });
  const closeBox = await closeButton.boundingBox();
  expect(closeBox?.width || 0).toBeGreaterThanOrEqual(43.5);
  expect(closeBox?.height || 0).toBeGreaterThanOrEqual(43.5);
});

test("reduced motion disables reader animations and transitions", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/read/manga/mochi/delivery/letter");
  await expect(page.locator("html")).toHaveAttribute("data-motion", "reduced");
  await expect(page.getByAltText("Manga page 1", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Reader settings", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "Reader settings panel" });
  await expect(sheet).toBeVisible();
  const motion = await page.evaluate(() => {
    const sheet = document.querySelector(".manga-settings") as HTMLElement;
    const progress = document.querySelector(".reader-progress span") as HTMLElement;
    const s = getComputedStyle(sheet);
    const p = getComputedStyle(progress);
    return {
      animation: s.animationName,
      animationMs: Math.max(...s.animationDuration.split(",").map((v) => parseFloat(v) * (v.includes("ms") ? 1 : 1000))),
      transitionMs: Math.max(...p.transitionDuration.split(",").map((v) => parseFloat(v) * (v.includes("ms") ? 1 : 1000))),
    };
  });
  expect(motion.animation).toBe("none");
  expect(motion.animationMs).toBeLessThan(1);
  expect(motion.transitionMs).toBeLessThan(1);
});

test("browser Back closes reader overlays before leaving the reader", async ({ page }) => {
  await page.goto("/read/manga/mochi/delivery/letter");
  await expect(page.getByAltText("Manga page 1", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Reader settings", exact: true }).click();
  const settings = page.getByRole("dialog", { name: "Reader settings panel" });
  await expect(settings).toBeVisible();
  await page.goBack();
  await expect(settings).toHaveCount(0);
  await expect(page).toHaveURL(/\/letter$/);
  await expect(page.locator(".manga-reader")).toBeVisible();
  await page.locator(".chapter-list-button").click();
  const drawer = page.getByRole("dialog", { name: "Chapter list" });
  await expect(drawer).toBeVisible();
  await page.goBack();
  await expect(drawer).toHaveCount(0);
  await expect(page).toHaveURL(/\/letter$/);
  await expect(page.locator(".manga-reader")).toBeVisible();
});


