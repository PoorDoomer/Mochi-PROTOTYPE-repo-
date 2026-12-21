import { test, expect, type Page } from "@playwright/test";
import { mockDesktopCapability } from "./native-fixture";

test.use({ serviceWorkers: "block" });

const addonOrigin = "https://art-addon.mochi.test";
const logoUrl = "https://art.mochi.test/star-logo.png";
const backdropUrl = "https://art.mochi.test/star-bg.png";

async function artworkRoutes(page: Page) {
  await page.route("https://art.mochi.test/**", (route) =>
    route.fulfill({
      path: "public/icon-192.png",
      contentType: "image/png",
    }),
  );
}

async function seedArtworkMovie(page: Page) {
  await mockDesktopCapability(page);
  await page.addInitScript(
    ({ addonOrigin }) => {
      if (localStorage.getItem("qa.artmovie")) return;
      localStorage.setItem("qa.artmovie", "1");
      localStorage.setItem("mochi.bundled.v3", "1");
      localStorage.setItem(
        "mochi.addons",
        JSON.stringify([
          {
            id: "qa.art",
            name: "Art fixture",
            version: "1",
            types: ["movie"],
            resources: ["meta", "stream", "subtitles"],
            catalogs: [],
            endpoint: addonOrigin + "/manifest.json",
            enabled: true,
          },
        ]),
      );
      localStorage.setItem(
        "mochi.library",
        JSON.stringify([
          {
            media: {
              id: "imdb:tt7700001",
              sourceId: "tt7700001",
              sourceType: "movie",
              title: "Star Garden",
              kind: "movie",
              creator: "Mochi",
              cover: "/assets/tt1254207.jpg",
              year: 2026,
              description: "Original deterministic artwork fixture",
              tags: [],
              source: "Art fixture",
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
    },
    { addonOrigin },
  );
  await artworkRoutes(page);
}

async function metaAndStreamRoutes(
  page: Page,
  streams: unknown[],
  streamDelay = 900,
) {
  await page.route("**/api/addons/resource", async (route) => {
    const p = route.request().postDataJSON();
    if (p.endpoint !== addonOrigin + "/manifest.json")
      return route.fulfill({ json: { streams: [], subtitles: [] } });
    if (p.resource === "meta") {
      await new Promise((resolve) => setTimeout(resolve, 60));
      return route.fulfill({
        json: {
          meta: {
            id: "tt7700001",
            type: "movie",
            name: "Star Garden",
            logo: logoUrl,
            background: backdropUrl,
          },
        },
      });
    }
    if (p.resource === "stream") {
      await new Promise((resolve) => setTimeout(resolve, streamDelay));
      return route.fulfill({ json: { streams } });
    }
    return route.fulfill({ json: { subtitles: [] } });
  });
}

test("slow book opens behind logo and backdrop artwork until the text arrives", async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      "mochi.library",
      JSON.stringify([
        {
          media: {
            id: "local:lantern-book",
            title: "Lantern Book",
            kind: "book",
            creator: "QA",
            cover: "/assets/alice.jpg",
            logo: "https://art.mochi.test/lantern-logo.png",
            background: "https://art.mochi.test/lantern-bg.png",
            year: 2026,
            description: "QA fixture",
            tags: [],
            source: "Imported",
            total: 1,
            unit: "pages",
            fileType: "txt",
            textUrl: "https://books.mochi.test/slow.txt",
          },
          progress: 0,
          shelf: "Planned",
          favorite: false,
          addedAt: new Date().toISOString(),
        },
      ]),
    );
  });
  await artworkRoutes(page);
  await page.route("https://books.mochi.test/slow.txt", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 650));
    await route.fulfill({
      body: "A quiet lantern waits beside the window.",
      contentType: "text/plain",
      headers: { "Access-Control-Allow-Origin": "*" },
    });
  });
  await page.goto("/read/" + encodeURIComponent("local:lantern-book"));
  const loader = page.locator(".media-loading-screen");
  await expect(loader).toBeVisible();
  await expect(
    page.getByRole("status", { name: "Preparing your reading file…" }),
  ).toBeVisible();
  await expect(loader.locator(".media-loading-logo")).toHaveAttribute(
    "src",
    "https://art.mochi.test/lantern-logo.png",
  );
  await expect(loader.locator(".media-loading-backdrop img")).toHaveAttribute(
    "src",
    "https://art.mochi.test/lantern-bg.png",
  );
  await expect(page.locator(".media-loading-title")).toHaveCount(0);
  await expect(page.locator(".text-reader")).toContainText(
    "A quiet lantern waits beside the window.",
  );
  await expect(loader).toHaveCount(0);
});

test("streaming watch resolves a title logo and keeps it on the player while loading", async ({
  page,
}) => {
  await seedArtworkMovie(page);
  await metaAndStreamRoutes(page, [
    { name: "Garden stream", url: "https://media.mochi.test/star.mp4" },
  ]);
  await page.route("https://media.mochi.test/star.mp4", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 800));
    await route.fulfill({
      path: "tests/fixtures/little-video.mp4",
      contentType: "video/mp4",
      headers: {
        "Accept-Ranges": "bytes",
        "Access-Control-Allow-Origin": "*",
      },
    });
  });
  await page.goto("/title/imdb%3Att7700001");
  await expect(
    page.getByRole("button", { name: "Watch / find streams" }),
  ).toBeVisible();
  // Details resolves the addon meta artwork before opening the watch screen.
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem("mochi.library") || "[]")[0]?.media
            ?.logo,
      ),
    )
    .toBe(logoUrl);
  await page.getByRole("button", { name: "Watch / find streams" }).click();
  const streamLoader = page.locator(".file-reader .media-loading-screen");
  await expect(
    page.getByRole("status", { name: "Finding streams…" }),
  ).toBeVisible();
  await expect(streamLoader.locator(".media-loading-logo")).toHaveAttribute(
    "src",
    logoUrl,
  );
  await expect(streamLoader.locator(".media-loading-backdrop img")).toHaveAttribute(
    "src",
    backdropUrl,
  );
  await expect(streamLoader).toHaveAttribute("data-has-logo", "true");
  await expect(page.locator(".stream-list")).toContainText("Garden stream");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  const playerLoader = page.locator(".media-loading-screen.player-loading");
  await expect(playerLoader).toBeVisible();
  await expect(playerLoader).toContainText("Preparing playback…");
  await expect(playerLoader.locator(".media-loading-logo")).toHaveAttribute(
    "src",
    logoUrl,
  );
  await expect
    .poll(
      () =>
        page
          .locator("video")
          .evaluate((video: HTMLVideoElement) => video.readyState),
      { timeout: 15000 },
    )
    .toBeGreaterThanOrEqual(2);
  await expect(page.locator(".player-loading")).toHaveCount(0);
});

test("native torrent handoff shows the artwork loader with a working cancel", async ({
  page,
}) => {
  await seedArtworkMovie(page);
  await page.addInitScript(() => {
    window.mochiDesktop = {
      platform: "test-fixture",
      playExternal: async () => ({ ok: true }),
      openTorrent: async () => {},
      stopTorrent: async () => {},
      streamTorrent: () => new Promise(() => {}),
    };
  });
  await metaAndStreamRoutes(
    page,
    [
      {
        name: "Native artwork fixture",
        infoHash: "b".repeat(40),
        fileIdx: 0,
      },
    ],
    100,
  );
  await page.goto("/read/" + encodeURIComponent("imdb:tt7700001"));
  await expect(page.locator(".stream-list")).toContainText(
    "Native artwork fixture",
  );
  await page
    .getByRole("button", { name: "Stream in Mochi", exact: true })
    .click();
  const overlay = page.locator(".stream-loading-overlay");
  await expect(overlay).toBeVisible();
  await expect(
    overlay.getByRole("status", { name: "Finding torrent metadata…" }),
  ).toBeVisible();
  await expect(overlay.locator(".media-loading-logo")).toHaveAttribute(
    "src",
    logoUrl,
  );
  await overlay.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(overlay).toHaveCount(0);
});

test("manga chapter loading shows cover and title artwork until pages arrive", async ({
  page,
  context,
}) => {
  await context.route("**/api/manga?**", async (route) => {
    const params = new URL(route.request().url()).searchParams;
    const action = params.get("action");
    if (action === "details")
      return route.fulfill({
        json: {
          media: {
            id: "asura:art-qa",
            sourceId: "art-qa",
            mangaSource: "asura",
            title: "Loader Art QA",
            kind: "manga",
            creator: "QA",
            source: "Asura",
            cover: "https://art.mochi.test/manga-cover.png",
            year: 2026,
            description: "",
            tags: [],
            total: 100,
            unit: "%",
          },
        },
      });
    if (action === "chapters")
      return route.fulfill({
        json: {
          chapters: [
            { id: "one", number: "1", title: "", language: "en", group: "QA" },
          ],
          next: null,
        },
      });
    await new Promise((resolve) => setTimeout(resolve, 650));
    return route.fulfill({
      json: {
        pages: [
          {
            url: "https://cdn.asurascans.com/asura-images/chapters/art-0.png",
            index: 0,
            width: 192,
            height: 192,
          },
        ],
      },
    });
  });
  await context.route("**/api/manga/image?**", (route) =>
    route.fulfill({
      path: "public/icon-192.png",
      contentType: "image/png",
    }),
  );
  await artworkRoutes(page);
  await page.goto("/read/manga/asura/art-qa/one");
  const loader = page.locator(".media-loading-screen");
  await expect(loader).toBeVisible();
  await expect(
    page.getByRole("status", { name: "Preparing this chapter’s pages…" }),
  ).toBeVisible();
  await expect(loader.locator(".media-loading-title")).toHaveText(
    "Loader Art QA",
  );
  await expect(loader.locator(".media-loading-poster")).toHaveAttribute(
    "src",
    "https://art.mochi.test/manga-cover.png",
  );
  await expect(page.locator(".manga-page img").first()).toBeVisible();
  await expect(loader).toHaveCount(0);
});
