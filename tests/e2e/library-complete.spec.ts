import { test, expect } from "@playwright/test";

test.use({ serviceWorkers: "block" });

const library = [
  {
    media: {
      id: "qa:lantern",
      title: "Lantern Keeper",
      alternateTitles: ["The Keeper of Lanterns"],
      kind: "book",
      creator: "Mira Vale",
      cover: "/assets/alice.jpg",
      year: 2024,
      description: "A cozy fantasy.",
      tags: ["Cozy Fantasy", "Slow burn"],
      source: "QA",
      total: 100,
      unit: "%",
      textUrl: "https://books.mochi.test/lantern.txt",
      fileType: "txt",
    },
    progress: 35,
    shelf: "In progress",
    favorite: true,
    rating: 5,
    collections: ["Rainy nights"],
    customTags: ["Comfort read"],
    addedAt: "2026-01-10T10:00:00Z",
    lastOpenedAt: "2026-12-20T10:00:00Z",
  },
  {
    media: {
      id: "qa:tide",
      title: "Tide Almanac",
      kind: "book",
      creator: "Noor Lane",
      cover: "",
      year: 2019,
      description: "Ocean essays.",
      tags: ["Essays"],
      source: "QA",
      total: 100,
      unit: "%",
      textUrl: "https://books.mochi.test/tide.txt",
      fileType: "txt",
    },
    progress: 0,
    shelf: "Planned",
    favorite: false,
    addedAt: "2026-06-01T10:00:00Z",
    lastOpenedAt: "2026-06-02T10:00:00Z",
  },
];

test("library resume strip, multi-field search, sorting and quick actions with undo", async ({
  page,
}) => {
  await page.addInitScript((entries) => {
    localStorage.setItem("mochi.library", JSON.stringify(entries));
    localStorage.setItem(
      "mochi.workspace",
      JSON.stringify({
        collections: ["Rainy nights"],
        savedSearches: [],
        annotations: [],
        history: [],
        mangaAddons: [],
        presets: [],
        goal: { enabled: false, minutes: 20 },
        deleted: {},
        editionLinks: {},
      }),
    );
  }, library);
  await page.goto("/library");
  // Resume strip appears and resumes without leaving the library flow.
  const resume = page.getByRole("button", { name: "Resume Lantern Keeper" });
  await expect(resume).toBeVisible();
  await expect(resume).toContainText("35% read");

  // Search matches creators, alternate titles, tags, collections and custom tags.
  const search = page.getByLabel("Search library", { exact: true });
  await search.fill("Keeper of Lanterns");
  await expect(page.locator(".selectable-card")).toHaveCount(1);
  await search.fill("Mira Vale");
  await expect(page.locator(".selectable-card")).toHaveCount(1);
  await search.fill("Comfort read");
  await expect(page.locator(".selectable-card")).toHaveCount(1);
  await search.fill("Rainy nights");
  await expect(page.locator(".selectable-card")).toHaveCount(1);
  await search.fill("");

  // Recently read sort puts the opened title first.
  await page.getByLabel("Sort library", { exact: true }).selectOption("opened");
  await expect(page.locator(".selectable-card").first()).toContainText(
    "Lantern Keeper",
  );
  // Filter chip clears collection filter.
  await page.getByLabel("Filter collection").selectOption("Rainy nights");
  await expect(page.getByRole("button", { name: /Remove Collection/ })).toBeVisible();
  await page.getByRole("button", { name: /Remove Collection/ }).click();
  await expect(page.getByLabel("Filter collection")).toHaveValue("");

  // Quick favorite toggle gives an undo action.
  const card = page.locator(".selectable-card").filter({ hasText: "Lantern Keeper" });
  await card.hover();
  await card.getByRole("button", { name: "Favorite Lantern Keeper" }).click();
  await expect(page.locator(".library-undo")).toContainText("Removed favorite");
  await page
    .locator(".library-undo")
    .getByRole("button", { name: "Undo", exact: true })
    .click();
  await expect(
    card.getByRole("button", { name: "Favorite Lantern Keeper" }),
  ).toHaveAttribute("title", "Remove favorite");

  // Quick +progress updates the entry.
  await card.getByRole("button", { name: "Add progress to Lantern Keeper" }).click();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem("mochi.library") || "[]")[0]
            ?.progress,
      ),
    )
    .toBe(40);
});

test("library restores a JSON backup and manages collections", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("mochi.library", "[]");
  });
  await page.goto("/library");
  await expect(page.getByText("Start your collection")).toBeVisible();
  const backup = {
    version: 1,
    entries: library,
    collections: ["Rainy nights", "Favorites shelf"],
    savedSearches: [],
  };
  await page.getByLabel("Restore library backup").setInputFiles({
    name: "mochi-library.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(backup)),
  });
  await expect(page.locator(".selectable-card")).toHaveCount(2);
  await expect(page.getByText("2 saved titles")).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(() =>
        JSON.parse(localStorage.getItem("mochi.workspace") || "{}").collections,
      ),
    )
    .toEqual(["Rainy nights", "Favorites shelf"]);

  // Collection rename updates workspace + entries.
  await page.getByText("Create collections & bulk edit").click();
  await page.getByLabel("Manage collection").selectOption("Rainy nights");
  await page.getByLabel("Rename collection to").fill("Stormy nights");
  await page.getByRole("button", { name: "Rename collection" }).click();
  await expect
    .poll(() =>
      page.evaluate(() =>
        JSON.parse(localStorage.getItem("mochi.library") || "[]")[0]
          ?.collections,
      ),
    )
    .toEqual(["Stormy nights"]);
  await page.getByLabel("Manage collection").selectOption("Stormy nights");
  await page.getByRole("button", { name: "Delete collection" }).click();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem("mochi.workspace") || "{}")
            .collections,
      ),
    )
    .toEqual(["Favorites shelf"]);
});

test("library drag-and-drop imports a dropped book file", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("mochi.library", "[]");
  });
  await page.goto("/library");
  const dataTransfer = await page.evaluateHandle(() => {
    const dt = new DataTransfer();
    dt.items.add(
      new File(["A dropped story about a garden cat."], "dropped-story.txt", {
        type: "text/plain",
      }),
    );
    return dt;
  });
  const pageRoot = page.locator(".library-page");
  await pageRoot.dispatchEvent("dragenter", { dataTransfer });
  await pageRoot.dispatchEvent("drop", { dataTransfer });
  await expect(page.locator(".library-drop-overlay")).toHaveCount(0);
  await expect(page.getByText("1 saved title")).toBeVisible();
  await expect(page.getByRole("button", { name: "Open dropped-story" })).toBeVisible();
});
