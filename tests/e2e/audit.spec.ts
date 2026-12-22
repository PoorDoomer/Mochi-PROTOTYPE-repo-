import { restoreAddons } from "../../shared/portable";
import { test, expect, type Request } from "@playwright/test";
import { readFile } from "node:fs/promises";

test("reviewed device restore keeps private sources local and restores saved searches without rewriting the cloud", async ({
  page,
  context,
}) => {
  await context.addCookies([
    { name: "mochi-dev-user", value: "1", url: "http://127.0.0.1:8787" },
  ]);
  await page.goto("/accounts");
  await page.getByRole("tab", { name: "Sync & backups", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Sync workspace", exact: true }),
  ).toBeVisible();
  const current = await (await context.request.get("/api/sync")).json();
  const local = await page.evaluate(() => ({
    addons: JSON.parse(localStorage.getItem("mochi.addons") || "[]"),
    manga: JSON.parse(localStorage.getItem("mochi.workspace") || "{}").mangaAddons || [],
  }));
  const remote = await page.evaluate(() => ({
    schemaVersion: 2,
    entries: JSON.parse(localStorage.getItem("mochi.library") || "[]"),
    preferences: {
      ...JSON.parse(localStorage.getItem("mochi.preferences") || "{}"),
      theme: "matcha",
    },
    addons: [],
    workspace: {
      ...JSON.parse(localStorage.getItem("mochi.workspace") || "{}"),
      savedSearches: [
        {
          id: "remote-search",
          name: "Travel books",
          query: "books",
          kind: "book",
          shelf: "",
          collection: "",
          tag: "",
          offline: false,
          favorite: false,
        },
      ],
      mangaAddons: [
        {
          schemaVersion: 1,
          id: "org.example.travel",
          name: "Travel manga",
          version: "1",
          enabled: true,
          endpoint: "https://travel.example.org/manifest.json",
          resources: ["search", "details", "chapters", "pages"],
          imageHosts: [{ host: "images.example.org", pathPrefix: "/" }],
        },
      ],
      goal: { enabled: true, minutes: 45 },
    },
    exportedAt: new Date().toISOString(),
  }));
  const written = await context.request.post("/api/sync", {
    data: { version: current.version, snapshot: remote },
  });
  expect(written.status()).toBe(200);
  const revision = (await written.json()).version;
  let cloudWrites = 0;
  page.on("request", (r) => {
    if (new URL(r.url()).pathname === "/api/sync" && r.method() === "POST")
      cloudWrites++;
  });
  await page
    .getByRole("button", { name: "Sync workspace", exact: true })
    .click();
  await page
    .getByRole("button", {
      name: "Restore the other device’s workspace",
      exact: true,
    })
    .click();
  await expect(page.getByRole("status")).toContainText(
    "Reviewed workspace restored",
  );
  const restored = await page.evaluate(() => ({
    workspace: JSON.parse(localStorage.getItem("mochi.workspace") || "{}"),
    prefs: JSON.parse(localStorage.getItem("mochi.preferences") || "{}"),
    addons: JSON.parse(localStorage.getItem("mochi.addons") || "[]"),
  }));
  expect(restored.workspace.savedSearches).toEqual(
    remote.workspace.savedSearches,
  );
  expect(restored.workspace.mangaAddons).toEqual(local.manga);
  expect(restored.workspace.mangaAddons).not.toContainEqual(remote.workspace.mangaAddons[0]);
  expect(restored.workspace.goal).toEqual(remote.workspace.goal);
  expect(restored.prefs.theme).toBe("matcha");
  expect(restored.addons).toEqual(restoreAddons([], local.addons));
  expect(cloudWrites).toBe(0);
  expect((await (await context.request.get("/api/sync")).json()).version).toBe(
    revision,
  );
});

test("search cancellation stops outstanding requests and caps provider fan-out", async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem("mochi.bundled.v2", "1");
    localStorage.setItem(
      "mochi.addons",
      JSON.stringify(
        Array.from({ length: 20 }, (_, i) => ({
          id: `addon:${i}`,
          name: `Catalog ${i}`,
          enabled: true,
          version: "1",
          endpoint: `https://catalog-${i}.example.org/manifest.json`,
          resources: ["catalog"],
          types: ["movie"],
          catalogs: [{ id: "all", type: "movie", extra: [{ name: "search" }] }],
        })),
      ),
    );
  });
  // Catalog POST requests share a URL but have independent cancellation.
  const outstanding = new Set<Request>();
  let peak = 0;
  page.on("requestfailed", (r) => outstanding.delete(r));
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (
      ![
        "/api/search",
        "/api/manga",
        "/api/books/public",
        "/api/addons/resource",
      ].includes(path)
    )
      return route.continue();
    outstanding.add(route.request());
    peak = Math.max(peak, outstanding.size);
    // A slow source stays pending until its client cancels; no provider requests.
  });
  await page.goto("/search");
  await page.getByLabel("Search all sources").fill("First title");
  await page
    .getByRole("button", { name: "Search everywhere", exact: true })
    .click();
  await expect.poll(() => peak).toBe(6);
  await page
    .getByRole("button", { name: "Cancel search", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Search everywhere", exact: true }),
  ).toBeVisible();
  await expect(page.getByText(/Cancelled/).first()).toBeVisible();
  await expect.poll(() => outstanding.size).toBe(0);
  expect(peak).toBeLessThanOrEqual(6);
  await page.getByLabel("Search all sources").fill("Second title");
  await page
    .getByRole("button", { name: "Search everywhere", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Cancel search", exact: true }),
  ).toBeVisible();
  await page.getByLabel("Search all sources").fill("   ");
  await page
    .getByRole("button", { name: "Search this instead", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Search everywhere", exact: true }),
  ).toBeVisible();
  await expect.poll(() => outstanding.size).toBe(0);
});

test("D1 sync grants one revision to identical concurrent writes and shows a concrete review", async ({
  page,
  context,
}) => {
  await context.addCookies([
    { name: "mochi-dev-user", value: "1", url: "http://127.0.0.1:8787" },
  ]);
  await page.goto("/accounts");
  await page.getByRole("tab", { name: "Sync & backups", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Sync workspace", exact: true }),
  ).toBeVisible();
  const current = await (await context.request.get("/api/sync")).json();
  const snapshot =
    current.snapshot ||
    (await page.evaluate(() => ({
      schemaVersion: 2,
      entries: JSON.parse(localStorage.getItem("mochi.library") || "[]"),
      preferences: JSON.parse(
        localStorage.getItem("mochi.preferences") || "{}",
      ),
      addons: JSON.parse(localStorage.getItem("mochi.addons") || "[]"),
      workspace: JSON.parse(localStorage.getItem("mochi.workspace") || "{}"),
      exportedAt: new Date().toISOString(),
    })));
  const responses = await Promise.all(
    Array.from({ length: 6 }, () =>
      context.request.post("/api/sync", {
        data: { version: current.version, snapshot },
      }),
    ),
  );
  expect(responses.filter((r) => r.status() === 200)).toHaveLength(1);
  expect(responses.filter((r) => r.status() === 409)).toHaveLength(5);
  await page
    .getByRole("button", { name: "Sync workspace", exact: true })
    .click();
  await expect(page.locator(".sync-change-summary")).toContainText(
    /titles? added/,
  );
  await expect(page.locator(".sync-change-summary")).toContainText(
    /reading positions? to choose/,
  );
});

test("legacy backup validation rejects the entire file before changing the library", async ({
  page,
}) => {
  await page.goto("/accounts");
  const entry = {
    media: {
      id: "valid",
      title: "Valid first title",
      kind: "book",
      creator: "Author",
      cover: "",
      year: 2026,
      description: "",
      tags: [],
      source: "Local",
      total: 100,
      unit: "%",
    },
    progress: 0,
    shelf: "Planned",
    favorite: false,
    addedAt: new Date().toISOString(),
  };
  await page
    .getByLabel("Restore library backup", { exact: true })
    .setInputFiles({
      name: "unsafe.json",
      mimeType: "application/json",
      buffer: Buffer.from(
        JSON.stringify({
          version: 1,
          entries: [
            entry,
            {
              ...entry,
              media: { ...entry.media, id: "broken", tags: "poison" },
            },
          ],
        }),
      ),
    });
  await expect(page.getByRole("status")).toContainText("Invalid");
  expect(
    await page.evaluate(
      () => JSON.parse(localStorage.getItem("mochi.library") || "[]").length,
    ),
  ).toBe(0);
  await page
    .getByLabel("Restore library backup", { exact: true })
    .setInputFiles({
      name: "safe.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify({ version: 1, entries: [entry] })),
    });
  await expect(page.getByRole("status")).toContainText(
    "1 library entries restored",
  );
});

test("oversized remote reading files fail inside the reader without allocating the body", async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem(
      "mochi.library",
      JSON.stringify([
        {
          media: {
            id: "huge",
            title: "Huge EPUB",
            creator: "Source",
            kind: "book",
            cover: "",
            year: 2026,
            description: "",
            tags: [],
            source: "Test",
            total: 100,
            unit: "%",
            fileType: "epub",
            textUrl: location.origin + "/huge.epub",
          },
          progress: 0,
          shelf: "Planned",
          favorite: false,
          addedAt: new Date().toISOString(),
        },
      ]),
    ),
  );
  await page.route("**/huge.epub", (route) =>
    route.fulfill({
      body: "tiny",
      headers: {
        "content-type": "application/epub+zip",
        "content-length": "104857601",
      },
    }),
  );
  await page.goto("/read/huge");
  await expect(page.getByText("Download exceeds 100 MB.")).toBeVisible();
  await page
    .getByRole("button", { name: "Back to library", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Open Huge EPUB", exact: true }),
  ).toBeVisible();
});

test("large library backups restore their own export without losing titles", async ({
  page,
}) => {
  await page.addInitScript(() => {
    if (localStorage.getItem("large-seeded")) return;
    localStorage.setItem("large-seeded", "1");
    localStorage.setItem(
      "mochi.library",
      JSON.stringify(
        Array.from({ length: 1000 }, (_, i) => ({
          media: {
            id: "large:" + i,
            title: "Large title " + i,
            creator: "Author",
            kind: "book",
            cover: "",
            year: 2026,
            description: "A".repeat(1200),
            tags: [],
            source: "Local",
            total: 100,
            unit: "%",
          },
          progress: 0,
          shelf: "Planned",
          favorite: false,
          addedAt: new Date().toISOString(),
        })),
      ),
    );
  });
  await page.goto("/accounts");
  await page.getByRole("tab", { name: "Sync & backups", exact: true }).click();
  const downloaded = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Export full backup", exact: true })
    .click();
  const download = await downloaded;
  const bytes = await readFile((await download.path())!);
  expect(bytes.length).toBeGreaterThan(1048576);
  await page.evaluate(() => localStorage.setItem("mochi.library", "[]"));
  await page.reload();
  await page.getByLabel("Restore workspace backup").setInputFiles({
    name: "large-backup.json",
    mimeType: "application/json",
    buffer: bytes,
  });
  await expect(
    page.getByText("1000 titles · 0 annotations · 0 files"),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Restore reviewed backup", exact: true })
    .click();
  await expect
    .poll(() =>
      page.evaluate(
        () => JSON.parse(localStorage.getItem("mochi.library") || "[]").length,
      ),
    )
    .toBe(1000);
});

test("offline navigation shares one cached shell and resumes a local reader", async ({
  page,
  context,
}) => {
  await page.goto("/library");
  await page.getByLabel("Import media files").setInputFiles({
    name: "journey.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("A story to carry everywhere."),
  });
  await page.getByRole("button", { name: "Open journey", exact: true }).click();
  await page
    .getByRole("button", { name: "Read / open edition", exact: true })
    .click();
  const route = new URL(page.url()).pathname;
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  for (const path of ["/guide", "/accounts", "/library"]) await page.goto(path);
  const navigations = await page.evaluate(async () => {
    const keys = (
      await Promise.all(
        (await caches.keys())
          .filter((k) => k.startsWith("mochi-"))
          .map(async (k) =>
            (await (await caches.open(k)).keys()).map(
              (r) => new URL(r.url).pathname,
            ),
          ),
      )
    ).flat();
    return keys.filter((p) =>
      ["/", "/guide", "/accounts", "/library"].includes(p),
    );
  });
  expect(navigations).toEqual(["/"]);
  await context.setOffline(true);
  await page.goto(route);
  await expect(
    page.getByText("A story to carry everywhere.", { exact: true }),
  ).toBeVisible();
});
