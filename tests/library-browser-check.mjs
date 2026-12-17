/**
 * Browser check for the library-delete, history and personal-rating flows.
 * Runs against a dev server you start yourself:
 *   npm run dev            (http://127.0.0.1:5173)
 *   node tests/library-browser-check.mjs
 * It reuses the Chromium already installed for Playwright (nothing is downloaded).
 */
import { chromium } from "@playwright/test";
import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const base = process.env.MOCHI_BASE_URL || "http://127.0.0.1:5173";
const results = [];
const check = (name, condition, detail = "") => {
  results.push({ name, ok: !!condition, detail });
  console.log((condition ? "ok   " : "FAIL ") + name + (detail ? " — " + detail : ""));
};

function chromiumPath() {
  if (process.env.MOCHI_CHROMIUM) return process.env.MOCHI_CHROMIUM;
  const root = join(
    process.env.LOCALAPPDATA || join(homedir(), "AppData", "Local"),
    "ms-playwright",
  );
  if (!existsSync(root)) return undefined;
  const dirs = readdirSync(root)
    .filter((d) => /^chromium-\d+$/.test(d))
    .sort()
    .reverse();
  for (const dir of dirs) {
    for (const candidate of [
      join(root, dir, "chrome-win", "chrome.exe"),
      join(root, dir, "chrome-linux", "chrome"),
      join(root, dir, "chrome-mac", "Chromium.app", "Contents", "MacOS", "Chromium"),
    ])
      if (existsSync(candidate)) return candidate;
  }
  return undefined;
}

const media = (id, title) => ({
  id,
  title,
  kind: "book",
  creator: "QA Author",
  cover: "",
  year: 2026,
  score: "8.4",
  description: "Fixture",
  tags: ["Fixture"],
  source: "Local",
  total: 100,
  unit: "%",
});
const entry = (m) => ({
  media: m,
  progress: 0,
  shelf: "Planned",
  favorite: false,
  addedAt: "2026-01-01T00:00:00.000Z",
});
const library = async (page) =>
  JSON.parse((await page.evaluate(() => localStorage.getItem("mochi.library"))) || "[]");
const history = async (page) =>
  JSON.parse((await page.evaluate(() => localStorage.getItem("mochi.history"))) || "[]");

const executablePath = chromiumPath();
const browser = await chromium.launch({ headless: true, executablePath });
const context = await browser.newContext({ viewport: { width: 1200, height: 900 } });
const page = await context.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));

try {
  // 1. Seed a library and land on it.
  await page.goto(base + "/library");
  await page.evaluate(
    ([a, b]) => {
      localStorage.clear();
      localStorage.setItem(
        "mochi.library",
        JSON.stringify([a, b]),
      );
      localStorage.setItem(
        "mochi.preferences",
        JSON.stringify({
          layout: "grid",
          hero: false,
          homeOrder: ["continue", "picks", "community", "sources"],
          hiddenHome: [],
        }),
      );
    },
    [entry(media("qa:one", "Fixture One")), entry(media("qa:two", "Fixture Two"))],
  );
  await page.goto(base + "/library");
  await page.waitForSelector(".selectable-card");
  check(
    "grid cards expose a per-card remove control",
    (await page.locator('.media-grid button[aria-label^="Remove "]').count()) === 2,
  );

  // 2. Removing one title names it and updates the library.
  await page.click('button[aria-label="Remove Fixture One"]');
  const confirmText = await page.locator(".confirm-bar").innerText();
  check(
    "confirm bar names the title being removed",
    confirmText.includes("Fixture One"),
    confirmText.replace(/\s+/g, " ").trim(),
  );
  await page.click(".confirm-bar .button.danger");
  await page.waitForFunction(
    () => JSON.parse(localStorage.getItem("mochi.library") || "[]").length === 1,
  );
  check(
    "removed title leaves the visible library",
    (await page.locator(".selectable-card").count()) === 1 &&
      (await library(page)).length === 1,
  );
  const workspace = JSON.parse(
    (await page.evaluate(() => localStorage.getItem("mochi.workspace"))) || "{}",
  );
  check(
    "removed title keeps a sync tombstone",
    typeof workspace.deleted?.["qa:one"] === "string",
  );

  // 3. Opening a title records history, never a library entry.
  await page.goto(base + "/");
  await page.waitForSelector(".new-shelf .media-card .cover-button");
  const openedTitle = await page
    .locator(".new-shelf .media-card .card-title")
    .first()
    .innerText();
  await page.locator(".new-shelf .media-card .cover-button").first().click();
  await page.waitForSelector(".title-page");
  await page.waitForFunction(() =>
    (localStorage.getItem("mochi.history") || "").length > 2,
  );
  const afterOpen = await library(page);
  check(
    "opening a title does not add a library entry",
    afterOpen.length === 1 && !afterOpen.some((e) => e.media.title === openedTitle),
    openedTitle,
  );
  const visits = await history(page);
  check(
    "opening a title records one history item",
    visits.filter((v) => v.media.title === openedTitle).length === 1,
    visits.map((v) => v.media.title).join(", "),
  );

  // 4. Re-opening the same title keeps one item and refreshes lastOpenedAt.
  await page.goto(base + "/");
  await page.locator(".new-shelf .media-card .cover-button").first().click();
  await page.waitForSelector(".title-page");
  await page.waitForTimeout(300);
  const revisited = await history(page);
  const same = revisited.filter((v) => v.media.title === openedTitle);
  check(
    "re-opening keeps one history item with a newer timestamp",
    same.length === 1 && same[0].lastOpenedAt >= visits.find((v) => v.media.title === openedTitle).lastOpenedAt,
  );

  // 5. History page, rating and save.
  await page.goto(base + "/history");
  await page.waitForSelector(".library-row");
  check(
    "history page lists the opened title",
    (await page.locator(".library-row").count()) === 1 &&
      (await page.locator(".library-row").first().innerText()).includes(openedTitle),
  );
  await page.click(`button[aria-label="Rate ${openedTitle} 3 of 5"]`);
  await page.click(`button[aria-label="Rate ${openedTitle} 4 of 5"]`);
  await page.reload();
  await page.waitForSelector(".library-row");
  check(
    "rating survives a reload",
    (await page.locator(`button[aria-label="Rate ${openedTitle} 4 of 5"]`).getAttribute("aria-pressed")) === "true",
  );
  await page.click(`button[aria-label="Save ${openedTitle} to library"]`);
  await page.waitForFunction(
    () => JSON.parse(localStorage.getItem("mochi.library") || "[]").length === 2,
  );
  const saved = (await library(page)).find((e) => e.media.title === openedTitle);
  check(
    "saving from history keeps the personal rating next to the catalogue score",
    saved?.rating === 4 && saved?.media.score !== 4,
    JSON.stringify({ rating: saved?.rating, score: saved?.media.score }),
  );

  // 6. Removing from history leaves the library entry untouched.
  await page.click(`button[aria-label="Remove ${openedTitle} from history"]`);
  await page.waitForFunction(
    () => JSON.parse(localStorage.getItem("mochi.history") || "[]").length === 0,
  );
  check(
    "removing history leaves the library entry alone",
    (await library(page)).length === 2 &&
      (await page.locator(".library-row").count()) === 0,
  );

  // 7. Clear history (with confirm) leaves the library alone.
  await page.goto(base + "/library");
  await page.waitForSelector(".selectable-card");
  await page.click('button[aria-label="Remove Fixture Two"]');
  await page.click(".confirm-bar .button.danger");
  await page.waitForFunction(
    () => JSON.parse(localStorage.getItem("mochi.library") || "[]").length === 1,
  );
  check("library removal works the second time as well", (await library(page)).length === 1);
  await page.goto(base + "/history");
  await page.waitForSelector(".empty, .library-row");
  check(
    "clearing an empty history is not offered",
    (await page.locator('button[aria-label="Clear history"]').count()) === 0,
  );

  // 7b. Clear history with confirm leaves the library alone.
  await page.goto(base + "/");
  await page.waitForSelector(".new-shelf .media-card .cover-button");
  await page.locator(".new-shelf .media-card .cover-button").nth(1).click();
  await page.waitForSelector(".title-page");
  await page.goto(base + "/history");
  await page.waitForSelector(".library-row");
  await page.click('button[aria-label="Clear history"]');
  const clearText = await page.locator(".confirm-bar").innerText();
  check(
    "clear-history confirm explains the library stays untouched",
    /library/i.test(clearText),
    clearText.replace(/\s+/g, " ").trim(),
  );
  await page.click(".confirm-bar .button.danger");
  await page.waitForSelector(".empty");
  check(
    "clear history empties the trail and keeps the library",
    (await history(page)).length === 0 && (await library(page)).length === 1,
  );

  // 8. 360 px: no horizontal overflow on library or history.
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto(base + "/library");
  await page.waitForSelector(".selectable-card");
  const libraryOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  check("library has no horizontal overflow at 360px", libraryOverflow <= 1, "overflow=" + libraryOverflow);
  await page.goto(base + "/history");
  await page.waitForSelector(".empty, .library-row");
  const historyOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  check("history has no horizontal overflow at 360px", historyOverflow <= 1, "overflow=" + historyOverflow);

  check("no uncaught page errors", errors.length === 0, errors.join(" | "));
} catch (error) {
  check("browser check ran to completion", false, error.message);
} finally {
  await browser.close();
}
const failed = results.filter((r) => !r.ok);
console.log(
  "\n" + (results.length - failed.length) + "/" + results.length + " browser checks passed",
);
if (failed.length) process.exitCode = 1;
