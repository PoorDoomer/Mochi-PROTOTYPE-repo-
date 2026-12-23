import { mockDesktopCapability } from "./native-fixture";
import { test, expect, type Page } from "@playwright/test";
async function nav(page: Page, label: string) {
  const trigger = page.getByRole("button", {
    name: "Open navigation",
    exact: true,
  });
  if (await trigger.isVisible()) await trigger.click();
  const menu = page.getByRole("dialog", { name: "Primary navigation" });
  await menu.getByRole("button", { name: label, exact: true }).click();
}
const signIn = async (context: any) =>
  context.addCookies([
    { name: "mochi-dev-user", value: "1", domain: "127.0.0.1", path: "/" },
  ]);
async function importFile(page: any, file = "little-book.epub") {
  await page.goto("/library");
  await page
    .getByLabel("Import media files")
    .setInputFiles("tests/fixtures/" + file);
  await expect(
    page.getByRole("button", {
      name: (file.endsWith(".mp4") ? "Play " : "Read now ") + file.replace(/\.[^.]+$/, ""),
      exact: true,
    }),
  ).toBeVisible();
}
async function resume(page: any, title: string) {
  await page
    .getByRole("button", { name: "Continue " + title, exact: true })
    .or(page.getByRole("button", {
      name: (title === "little-video" ? "Play " : "Read now ") + title,
      exact: true,
    }))
    .click();
}
test("collections, tags, bulk shelves and saved searches persist", async ({
  page,
}) => {
  await importFile(page);
  await page.getByLabel("Select little-book").check();
  await page.getByText("Create collections & bulk edit").click();
  await page.getByLabel("Collection name", { exact: true }).fill("Cozy shelf");
  await page
    .getByRole("button", { name: "Create / add to collection" })
    .click();
  await page.getByLabel("Bulk tag", { exact: true }).fill("Rainy day");
  await page.getByRole("button", { name: "Apply tag" }).click();
  await page.getByLabel("Bulk shelf").selectOption("In progress");
  await page.getByLabel("Filter collection").selectOption("Cozy shelf");
  await page.getByLabel("Filter tag").fill("Rainy");
  await page.getByLabel("Saved search name").fill("Cozy stories");
  await page.getByRole("button", { name: "Save search", exact: true }).click();
  await page.reload();
  await page
    .getByLabel("Saved searches")
    .selectOption({ label: "Cozy stories" });
  await expect(page.getByLabel("Filter collection")).toHaveValue("Cozy shelf");
  await expect(
    page.getByRole("button", { name: "Read now little-book" }),
  ).toBeVisible();
});
test("appearance presets, real home ordering and settings portability", async ({
  page,
}) => {
  await page.goto("/appearance");
  await page.getByLabel("Cover size", { exact: true }).selectOption("small");
  await page
    .getByLabel("Mochi companion", { exact: true })
    .selectOption("bunny");
  await page.getByLabel("Move picks up", { exact: true }).click();
  await page.getByLabel("Appearance preset name").fill("Bunny morning");
  await page.getByRole("button", { name: "Save appearance preset" }).click();
  const download = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Export appearance", exact: true })
    .click();
  const file = await (await download).path();
  await page.getByLabel("Cover size", { exact: true }).selectOption("large");
  await page.getByLabel("Import appearance file").setInputFiles(file!);
  await expect(page.getByLabel("Cover size", { exact: true })).toHaveValue(
    "small",
  );
  await page.goto("/");
  await expect(page.locator("[data-home-section]").first()).toHaveAttribute(
    "data-home-section",
    "picks",
  );
  await expect(page.getByRole("img", { name: "Sakura bunny" })).toBeVisible();
});
test("EPUB highlights, bookmark navigation, file backups and restoration", async ({
  page,
}) => {
  await importFile(page);
  await resume(page, "little-book");
  const frame = page.frameLocator(".epub-reader iframe");
  await expect(frame.getByText("A tiny EPUB adventure")).toBeVisible();
  await page
    .getByRole("button", { name: "Reading settings", exact: true })
    .click();
  await page.getByLabel("Reading font", { exact: true }).selectOption("sans");
  await expect(frame.locator("body")).toHaveCSS(
    "font-family",
    "system-ui, sans-serif",
  );
  await page
    .getByRole("button", { name: "Reading settings", exact: true })
    .click();
  await frame
    .locator("p")
    .first()
    .evaluate((el) => {
      const r = el.ownerDocument.createRange();
      r.selectNodeContents(el);
      const s = el.ownerDocument.defaultView!.getSelection()!;
      s.removeAllRanges();
      s.addRange(r);
    });
  await page.getByRole("button", { name: /Notes & bookmarks/ }).click();
  await page.getByRole("button", { name: "Use selected text" }).click();
  await expect(page.getByLabel("Annotation passage")).not.toHaveValue("");
  await page.getByLabel("Annotation note").fill("A little thought");
  await page.getByRole("button", { name: "Save annotation" }).click();
  await expect(frame.locator("mark").first()).toBeVisible();
  await page.getByLabel("Annotation type").selectOption("bookmark");
  await page.getByRole("button", { name: "Save annotation" }).click();
  await page.goto("/accounts");
  await page.getByRole("tab", { name: "Sync & backups", exact: true }).click();
  await page.getByLabel("Include downloaded files").check();
  const d = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export full backup" }).click();
  const backup = await (await d).path();
  await page.evaluate(async () => {
    localStorage.removeItem("mochi.library");
    localStorage.removeItem("mochi.workspace");
    await new Promise<void>((r, j) => {
      const q = indexedDB.deleteDatabase("mochi-files");
      q.onsuccess = () => r();
      q.onerror = () => j(q.error);
    });
  });
  await page.reload();
  await page.getByLabel("Restore workspace backup").setInputFiles(backup!);
  await expect(page.getByText("Review this backup")).toBeVisible();
  await page.getByRole("button", { name: "Restore reviewed backup" }).click();
  await expect(page.getByText("Workspace restored ♡")).toBeVisible();
  await page.goto("/library");
  await resume(page, "little-book");
  await expect(
    page.frameLocator(".epub-reader iframe").locator("mark").first(),
  ).toBeVisible();
  await page.getByRole("button", { name: /Notes & bookmarks/ }).click();
  await expect(
    page.getByText("A little thought", { exact: true }),
  ).toBeVisible();
});
test("PDF page text, bookmarks and exact position resume", async ({ page }) => {
  await importFile(page, "little.pdf");
  await resume(page, "little");
  await expect(page.getByLabel("PDF page", { exact: true })).toBeVisible();
  await page.getByLabel("PDF page", { exact: true }).fill("2");
  await page.getByLabel("PDF page", { exact: true }).press("Tab");
  await page.getByText("Selectable page text").click();
  await expect(page.locator(".pdf-selectable-text")).toContainText(
    "Another paper page",
  );
  await page.getByRole("button", { name: /Notes & bookmarks/ }).click();
  await page.getByLabel("Annotation type").selectOption("bookmark");
  await page.getByRole("button", { name: "Save annotation" }).click();
  await page.getByRole("button", { name: "Back to library" }).click();
  await resume(page, "little");
  await expect(page.getByLabel("PDF page", { exact: true })).toHaveValue("2");
});
test("versioned manga addon installs, reads, zooms, navigates and downloads offline", async ({
  page,
  context,
}) => {
  await page.goto("/workbench");
  await page
    .getByLabel("Manga addon manifest")
    .fill("https://addon-fixture.mochi.test/manifest.json");
  await page
    .getByRole("button", { name: "Install manga addon", exact: true })
    .click();
  await expect(page.getByText("QA Manga · v1.0.0")).toBeVisible();
  await page.getByRole("button", { name: "Disable", exact: true }).click();
  const updateResponse = page.waitForResponse(
    (r) =>
      r.url().endsWith("/api/manga/addon") && r.request().method() === "POST",
  );
  await page
    .getByRole("button", { name: "Check for update", exact: true })
    .click();
  await updateResponse;
  await expect(
    page.getByRole("button", { name: "Check for update", exact: true }),
  ).toBeEnabled();
  await expect(
    page.getByRole("button", { name: "Enable", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Enable", exact: true }).click();
  await page.getByRole("button", { name: "Browse", exact: true }).click();
  await page.getByLabel("Search manga to read").fill("Garden");
  await page.getByRole("button", { name: "Search manga", exact: true }).click();
  await page.getByRole("button", { name: /A Little Garden/ }).click();
  await page.locator(".chapter-row").first().click();
  await expect(
    page.getByAltText("Manga page 1", { exact: true }),
  ).toBeVisible();
  await expect
    .poll(() =>
      page
        .getByAltText("Manga page 1", { exact: true })
        .evaluate((im: HTMLImageElement) => im.naturalWidth),
    )
    .toBeGreaterThan(0);
  await page.getByRole("button", { name: "Zoom in", exact: true }).click();
  await expect(page.getByRole("button", { name: "Reset zoom" })).toHaveText(
    "125%",
  );
  await page.getByRole("button", { name: "Reset zoom" }).click();
  await page
    .getByRole("button", { name: "Reader settings", exact: true })
    .click();
  await page.getByLabel("Double-page spreads on wide screens").check();
  await page.getByRole("button", { name: "Close reader settings" }).click();
  await page.getByLabel("Choose chapter").selectOption("two");
  await expect(page.getByLabel("Choose chapter")).toHaveValue("two");
  await page.getByRole("button", { name: "Back to chapters" }).click();
  await page.getByRole("button", { name: "Download listed chapters" }).click();
  await nav(page, "Offline downloads");
  await expect(
    page.locator(".download-queue .pill").filter({ hasText: "complete" }),
  ).toHaveCount(2, { timeout: 30000 });
  await context.setOffline(true);
  await page.goto("/manga/title/org.mochi.qa/garden");
  await page.locator(".chapter-row").first().click();
  await expect(
    page.getByAltText("Manga page 1", { exact: true }),
  ).toBeVisible();
  await context.setOffline(false);
});
test("OPDS navigation and acquisitions open inside Mochi", async ({ page }) => {
  await page.goto("/workbench");
  await page
    .getByLabel("Browse OPDS URL")
    .fill("https://opds-fixture.mochi.test/catalog");
  await page.getByRole("button", { name: "Browse OPDS", exact: true }).click();
  await page.getByRole("button", { name: "Garden collection" }).click();
  await expect(page.getByText("OPDS Garden", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Read book", exact: true }).click();
  await expect(
    page.frameLocator(".epub-reader iframe").getByText("A tiny EPUB adventure"),
  ).toBeVisible();
});
test("signed-in sync merges devices and preserves private access", async ({
  page,
  context,
  browser,
  request,
}) => {
  expect((await request.get("/api/sync")).status()).toBe(401);
  await signIn(context);
  await importFile(page);
  await page.goto("/accounts");
  await expect(
    page.getByText("Signed in as owner.", { exact: true }),
  ).toBeVisible();
  await page.getByRole("tab", { name: "Sync & backups", exact: true }).click();
  await page
    .getByRole("button", { name: "Sync workspace", exact: true })
    .click();
  const conflict = page.getByRole("button", {
    name: "Keep this device’s positions",
  });
  await expect(conflict.or(page.getByText(/Workspace synced/))).toBeVisible();
  if (await conflict.isVisible()) await conflict.click();
  await expect(page.getByText(/Workspace synced/)).toBeVisible();
  const other = await browser.newContext();
  await signIn(other);
  const p = await other.newPage();
  await p.goto("/accounts");
  await expect(
    p.getByText("Signed in as owner.", { exact: true }),
  ).toBeVisible();
  await p.getByRole("tab", { name: "Sync & backups", exact: true }).click();
  await p.getByRole("button", { name: "Sync workspace", exact: true }).click();
  await p
    .getByRole("button", { name: "Use the other device’s positions" })
    .click();
  await expect(p.getByText(/Workspace synced/)).toBeVisible();
  await p.goto("/library");
  await expect(
    p.getByRole("button", { name: "Read now little-book" }).first(),
  ).toBeVisible();
  await other.close();
});
test("real tracker request contracts connect, import and write completed counts", async ({
  page,
  context,
}) => {
  await signIn(context);
  await page.goto("/accounts");
  await page.getByRole("tab", { name: "Trackers & imports", exact: true }).click();
  await page.getByLabel("Connection provider").selectOption("anilist");
  await page.getByLabel("Provider access token").fill("mochi-qa-anilist");
  await page.getByRole("button", { name: "Verify & connect" }).click();
  await expect(page.getByText(/Verified connections:.*anilist/)).toBeVisible();
  await page.getByRole("button", { name: "Import connected list" }).click();
  await page.getByText("Update a tracker entry").click();
  await page.getByLabel("Tracker media ID").fill("1");
  await page.getByLabel("Tracker completed count").fill("12");
  await page.getByRole("button", { name: "Send tracker update" }).click();
  await expect(page.getByText("Tracker updated ♡")).toBeVisible();
  await page.getByRole("button", { name: "Disconnect anilist" }).click();
  await page.getByLabel("Connection provider").selectOption("opds");
  await page
    .getByLabel("Private OPDS URL")
    .fill("https://opds-fixture.mochi.test/private");
  await page.getByLabel("OPDS username").fill("reader");
  await page.getByLabel("OPDS password").fill("secret");
  await page.getByRole("button", { name: "Verify & connect" }).click();
  await expect(page.getByText(/Verified connections:.*opds/)).toBeVisible();
  await page.goto("/workbench");
  await page
    .getByLabel("Browse OPDS URL")
    .fill("https://opds-fixture.mochi.test/private");
  await page.getByRole("button", { name: "Browse OPDS", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Garden collection" }),
  ).toBeVisible();
});
test("spoiler protection, scoped discussions and subscriptions", async ({
  page,
  context,
}) => {
  await signIn(context);
  await page.goto("/community");
  const name = "Garden spoiler " + Date.now();
  const response = await page.request.post("/api/forum", {
    data: {
      title: name,
      body: "The secret flower blooms at midnight.",
      scope: "Chapter 12",
      spoiler: true,
      mediaId: "work:garden",
      mediaTitle: "Garden",
    },
  });
  expect(response.status()).toBe(201);
  await page.reload();
  await page.getByRole("button", { name, exact: true }).click();
  const dialog = page.getByRole("dialog", { name });
  await expect(dialog).toBeVisible();
  await expect(
    dialog.getByText("Chapter 12", { exact: true }),
  ).toBeVisible();
  await expect(
    dialog.getByText("The secret flower blooms at midnight.", {
      exact: true,
    }),
  ).toHaveCount(0);
  await dialog
    .getByRole("button", { name: "Reveal spoiler", exact: true })
    .click();
  await expect(
    dialog.getByText("The secret flower blooms at midnight.", {
      exact: true,
    }),
  ).toBeVisible();
  await dialog.getByRole("button", { name: "Follow discussion" }).click();
  await expect(
    dialog.getByRole("button", { name: "Unfollow discussion" }),
  ).toBeVisible();
});
test("citation import/export and invalid backups fail safely", async ({
  page,
}) => {
  await page.goto("/workbench");
  await page.getByLabel("Import citation file").setInputFiles({
    name: "paper.bib",
    mimeType: "text/plain",
    buffer: Buffer.from(
      "@article{garden,title={A {Garden} paper},author={Elfakir, Hamza},year={2026},doi={10.1234/garden}}",
    ),
  });
  await expect(page.getByText("1 references imported ♡")).toBeVisible();
  const d = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export RIS", exact: true }).click();
  expect((await d).suggestedFilename()).toBe("mochi-references.ris");
  await page.goto("/accounts");
  await page.getByRole("tab", { name: "Sync & backups", exact: true }).click();
  await page.getByLabel("Restore workspace backup").setInputFiles({
    name: "invalid.json",
    mimeType: "application/json",
    buffer: Buffer.from('{"schemaVersion":2,"entries":"bad"}'),
  });
  await expect(page.getByRole("alert")).toContainText(
    "Unsupported or oversized",
  );
});
test("video resume seconds, remembered speed and subtitle timing", async ({
  page,
}) => {
  await importFile(page, "little-video.mp4");
  await resume(page, "little-video");
  await page
    .getByRole("button", { name: "Player settings", exact: true })
    .click();
  await page.getByLabel("Playback speed").selectOption("1.5");
  await page.getByRole("button", { name: "Subtitles", exact: true }).click();
  await page.getByLabel("Subtitle timing offset").fill("2");
  await page.locator("video").evaluate((v: HTMLVideoElement) => {
    v.currentTime = 2;
    v.dispatchEvent(new Event("pause"));
  });
  await page.getByRole("button", { name: "Back to library" }).click();
  await resume(page, "little-video");
  await expect
    .poll(() =>
      page.locator("video").evaluate((v: HTMLVideoElement) => v.currentTime),
    )
    .toBeGreaterThan(1.5);
  await page
    .getByRole("button", { name: "Player settings", exact: true })
    .click();
  await expect(page.getByLabel("Playback speed")).toHaveValue("1.5");
  await page.getByRole("button", { name: "Subtitles", exact: true }).click();
  await expect(page.getByLabel("Subtitle timing offset")).toHaveValue("2");
});
test("reading history and optional daily goals are persisted", async ({
  page,
}) => {
  await importFile(page);
  await resume(page, "little-book");
  await expect(
    page.frameLocator(".epub-reader iframe").getByText("A tiny EPUB adventure"),
  ).toBeVisible();
  await page.waitForTimeout(1200);
  await page.getByRole("button", { name: "Back to library" }).click();
  await page.goto("/statistics");
  await expect(page.getByText("little-book", { exact: true })).toBeVisible();
  await page.getByLabel("Enable a reading goal").check();
  await page.getByLabel("Daily reading goal").fill("15");
  await page.reload();
  await expect(page.getByLabel("Daily reading goal")).toHaveValue("15");
});
test("universal search reports installed source results and opens a readable edition", async ({
  page,
}) => {
  test.setTimeout(60000);
  await page.goto("/workbench");
  await page
    .getByLabel("Manga addon manifest")
    .fill("https://addon-fixture.mochi.test/manifest.json");
  await page
    .getByRole("button", { name: "Install manga addon", exact: true })
    .click();
  await expect(page.getByText("QA Manga · v1.0.0")).toBeVisible();
  await page.goto("/search/Garden");
  const group = page.locator(".edition-groups article").filter({
    has: page.getByRole("heading", { name: "A Little Garden", exact: true }),
  });
  await expect(group).toBeVisible({ timeout: 30000 });
  await expect(
    group.getByText("Reader available", { exact: false }),
  ).toBeVisible();
  await group
    .getByRole("button", { name: "View chapters", exact: true })
    .click();
  await expect(page.locator(".chapter-row").first()).toBeVisible();
});
test("@live real DOI metadata resolves an open-access PDF and source checks are timestamped", async ({
  page,
}) => {
  test.setTimeout(60000);
  await page.goto("/workbench");
  await page
    .getByLabel("Find paper by DOI")
    .fill("10.1371/journal.pone.0280868");
  await page
    .getByRole("button", { name: "Find DOI & open-access PDF" })
    .click();
  await expect(
    page.getByRole("region", { name: "Edition details" }),
  ).toBeVisible({ timeout: 30000 });
  await expect(
    page.getByRole("heading", { name: /Metabolomics/ }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Read now", exact: true }).click();
  await expect(page.getByLabel("PDF page", { exact: true })).toBeEnabled({
    timeout: 30000,
  });
  await page.getByRole("button", { name: "Back to library" }).click();
  await page.goto("/workbench");
  await page
    .getByRole("button", { name: "Check source", exact: true })
    .last()
    .click();
  await expect(page.getByText(/healthy · ok ·/).first()).toBeVisible();
});
test("source health labels each checked source with a state and reason", async ({
  page,
}) => {
  await page.goto("/workbench");
  await page.route("**/api/source-health", (route) =>
    route.fulfill({
      json: {
        status: "unavailable",
        message: "Source returned 403. Try again later.",
        latencyMs: 42,
        checkedAt: "2026-10-13T09:10:00.000Z",
      },
    }),
  );
  const row = page
    .locator(".setting-row")
    .filter({ hasText: "MangaDex" })
    .first();
  await row.getByRole("button", { name: "Check source", exact: true }).click();
  await expect(row.getByText(/dead · refused ·/)).toBeVisible();
  await expect(row.getByText(/Source returned 403/)).toBeVisible();
  await expect(
    page.getByRole("status").filter({ hasText: /dead 1/ }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Export source health", exact: true }),
  ).toBeVisible();
  await page.unroute("**/api/source-health");
  await page.route("**/api/source-health", (route) =>
    route.fulfill({
      json: {
        status: "unavailable",
        message: "The operation was aborted due to timeout",
        latencyMs: 8000,
        checkedAt: "2026-10-13T09:14:00.000Z",
      },
    }),
  );
  const mangaRow = page
    .locator(".setting-row")
    .filter({ hasText: "MangaPill" })
    .first();
  await mangaRow.getByRole("button", { name: "Check source", exact: true }).click();
  await expect(mangaRow.getByText(/degraded · timeout ·/)).toBeVisible();
  await expect(
    page.getByRole("status").filter({ hasText: /degraded 1/ }),
  ).toBeVisible();
});
test("download queue pause, reload and resume keep partial work", async ({
  page,
}) => {
  await page.goto("/workbench");
  await page
    .getByLabel("Manga addon manifest")
    .fill("https://addon-fixture.mochi.test/manifest.json");
  await page
    .getByRole("button", { name: "Install manga addon", exact: true })
    .click();
  await expect(page.getByText("QA Manga · v1.0.0")).toBeVisible();
  await page.goto("/manga/title/org.mochi.qa/garden");
  await expect(page.locator(".chapter-row").first()).toBeVisible();
  await page.route("**/api/manga/image?**", async (route) => {
    await new Promise((r) => setTimeout(r, 1500));
    await route.continue().catch(() => {});
  });
  await page.getByRole("button", { name: "Download listed chapters" }).click();
  await nav(page, "Offline downloads");
  await page
    .getByRole("button", { name: "Pause", exact: true })
    .first()
    .click();
  await expect(
    page.locator(".download-queue .pill").filter({ hasText: "paused" }),
  ).toHaveCount(1);
  await page.reload();
  await expect(
    page.locator(".download-queue .pill").filter({ hasText: "paused" }),
  ).toHaveCount(1);
  await expect(
    page.locator(".download-queue .pill").filter({ hasText: "failed" }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Resume", exact: true }).click();
  await expect(
    page.locator(".download-queue .pill").filter({ hasText: "complete" }),
  ).toHaveCount(2, { timeout: 30000 });
});
test("offline automatic sync uploads queued appearance changes when online", async ({
  page,
  context,
}) => {
  await signIn(context);
  await importFile(page);
  await page.goto("/accounts");
  await page.getByRole("tab", { name: "Sync & backups", exact: true }).click();
  await page
    .getByRole("button", { name: "Sync workspace", exact: true })
    .click();
  const conflict = page.getByRole("button", {
    name: "Keep this device’s positions",
  });
  await expect(conflict.or(page.getByText(/Workspace synced/))).toBeVisible();
  if (await conflict.isVisible()) await conflict.click();
  await expect(page.getByText(/Workspace synced/)).toBeVisible();
  const before = (await (await page.request.get("/api/sync")).json()).version;
  await page.getByLabel("Automatically sync changes when online").check();
  await page.goto("/appearance");
  await context.setOffline(true);
  await page.getByLabel("Cover size", { exact: true }).selectOption("large");
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem("mochi.sync.pending")))
    .toBe("true");
  await context.setOffline(false);
  await expect
    .poll(
      async () => {
        const d = await (await page.request.get("/api/sync")).json();
        return (
          d.version > before && d.snapshot.preferences.cardSize === "large"
        );
      },
      { timeout: 30000 },
    )
    .toBe(true);
});
test("HLS audio selection and real subtitle cues respond without cumulative drift", async ({
  page,
}) => {
  const fs = await import("node:fs/promises");
  await mockDesktopCapability(page);
  await page.addInitScript(() => {
    localStorage.setItem("mochi.bundled.v2", "1");
    localStorage.setItem(
      "mochi.addons",
      JSON.stringify([
        {
          id: "qa.player",
          name: "Player QA",
          version: "1.0.0",
          types: ["movie"],
          resources: ["stream", "subtitles"],
          catalogs: [],
          endpoint: "https://player-fixture.mochi.test/manifest.json",
          enabled: true,
        },
      ]),
    );
    localStorage.setItem(
      "mochi.library",
      JSON.stringify([
        {
          media: {
            id: "imdb:tt0000001",
            sourceId: "tt0000001",
            title: "Player garden",
            kind: "movie",
            creator: "Mochi",
            cover: "",
            year: 2026,
            description: "Original player fixture",
            tags: [],
            source: "Player QA",
            total: 100,
            unit: "%",
          },
          progress: 0,
          shelf: "Planned",
          favorite: false,
          addedAt: new Date().toISOString(),
        },
      ]),
    );
  });
  await page.route("**/api/addons/resource", (route) => {
    const d = route.request().postDataJSON();
    // This provider's fixture must not impersonate other installed addons.
    if (d.endpoint !== "https://player-fixture.mochi.test/manifest.json")
      return route.fulfill({ json: { streams: [], subtitles: [] } });
    return route.fulfill({
      json:
        d.resource === "stream"
          ? {
              streams: [
                {
                  name: "Mochi HLS",
                  url: "https://player-fixture.mochi.test/hls/master.m3u8",
                },
              ],
            }
          : {
              subtitles: [
                {
                  id: "qa.en",
                  lang: "English",
                  url: "https://player-fixture.mochi.test/sub.vtt",
                },
              ],
            },
    });
  });
  await page.route("**/api/subtitle", (route) =>
    route.fulfill({
      json: {
        text: "WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nA little garden blooms.\n",
      },
    }),
  );
  await page.route("https://player-fixture.mochi.test/hls/*", async (route) => {
    const file = new URL(route.request().url()).pathname.split("/").pop()!;
    await route.fulfill({
      contentType: file.endsWith(".m3u8")
        ? "application/vnd.apple.mpegurl"
        : "video/mp2t",
      body: await fs.readFile("tests/fixtures/hls/" + file),
      headers: { "Access-Control-Allow-Origin": "*" },
    });
  });
  await page.goto("/read/imdb%3Att0000001");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await page.getByRole("button", { name: "Audio", exact: true }).click();
  await expect(
    page.getByRole("radiogroup", { name: "Audio track", exact: true }),
  ).toBeVisible();
  await expect(
    page
      .getByRole("radiogroup", { name: "Audio track", exact: true })
      .getByRole("radio"),
  ).toHaveCount(2);
  await page.getByRole("radio", { name: /Japanese/ }).click();
  await page.getByRole("button", { name: "Play video", exact: true }).click();
  await expect
    .poll(() =>
      page.locator("video").evaluate((v: HTMLVideoElement) => v.currentTime),
    )
    .toBeGreaterThan(0.1);
  await page.getByRole("button", { name: "Subtitles", exact: true }).click();
  await page.getByRole("radio", { name: /English/ }).click();
  await expect
    .poll(() =>
      page
        .locator("video")
        .evaluate((v: HTMLVideoElement) => v.textTracks[0]?.cues?.length || 0),
    )
    .toBe(1);
  await page.getByLabel("Subtitle timing offset").fill("3");
  await expect
    .poll(() =>
      page
        .locator("video")
        .evaluate((v: HTMLVideoElement) => v.textTracks[0].cues![0].startTime),
    )
    .toBe(4);
  await page.getByLabel("Subtitle timing offset").fill("1");
  await expect
    .poll(() =>
      page
        .locator("video")
        .evaluate((v: HTMLVideoElement) => v.textTracks[0].cues![0].startTime),
    )
    .toBe(2);
});

test("comic spreads adapt to the viewport and preserve zoom controls", async ({
  page,
}, info) => {
  await importFile(page, "little-comic.cbz");
  await resume(page, "little-comic");
  await expect(
    page.getByAltText("Comic page 1", { exact: true }),
  ).toBeVisible();
  await page.getByLabel("Double-page comic spreads on wide screens").check();
  await expect(page.locator(".comic-spread img")).toHaveCount(
    info.project.name === "desktop" ? 2 : 1,
  );
  await page.getByRole("button", { name: "Zoom in", exact: true }).click();
  await expect(page.getByRole("button", { name: "Reset zoom" })).toHaveText(
    "125%",
  );
});

test("large libraries keep a bounded grid and search beyond the visible page", async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem(
      "mochi.library",
      JSON.stringify(
        Array.from({ length: 10000 }, (_, i) => ({
          media: {
            id: "fixture:" + i,
            title: "Garden " + String(i).padStart(5, "0"),
            kind: "book",
            creator: "Mochi",
            cover: "",
            year: 2026,
            description: "Original library fixture",
            tags: [],
            source: "QA",
            total: 100,
            unit: "%",
          },
          progress: 0,
          shelf: "Planned",
          favorite: false,
          addedAt: "2026-10-11T00:00:00Z",
        })),
      ),
    ),
  );
  await page.goto("/library");
  await expect(page.locator(".selectable-card")).toHaveCount(60);
  await expect(
    page.getByText("Page 1 of 167 · 10000 titles", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Next shelf page", exact: true })
    .click();
  await expect(
    page.getByText("Page 2 of 167 · 10000 titles", { exact: true }),
  ).toBeVisible();
  await expect(page.locator(".selectable-card")).toHaveCount(60);
  await page.getByLabel("Search library", { exact: true }).fill("Garden 09999");
  await expect(page.locator(".selectable-card")).toHaveCount(1);
  await expect(
    page.getByRole("button", { name: "Find editions Garden 09999", exact: true }),
  ).toBeVisible();
});
