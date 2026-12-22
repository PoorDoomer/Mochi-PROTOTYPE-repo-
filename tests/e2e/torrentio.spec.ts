import { test, expect, type Page } from "@playwright/test";

// Protocol fixtures must intercept requests before the app's PWA worker.
test.use({ serviceWorkers: "block" });

const torrentio = "https://torrentio.strem.fun/manifest.json";
const hash = "0123456789abcdef0123456789abcdef01234567";

async function seedMovie(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem(
      "mochi.library",
      JSON.stringify([
        {
          media: {
            id: "imdb:tt1254207",
            sourceId: "tt1254207",
            sourceType: "movie",
            title: "Big Buck Bunny",
            kind: "movie",
            creator: "Blender Foundation",
            cover: "",
            year: 2008,
            description: "Open film test fixture",
            tags: [],
            source: "Cinemeta",
            total: 1,
            unit: "episodes",
          },
          progress: 0,
          shelf: "Planned",
          favorite: false,
          addedAt: new Date().toISOString(),
        },
      ]),
    );
  });
  await page.goto("/library");
  await page
    .getByRole("button", { name: "Open Big Buck Bunny", exact: true })
    .click();
}

async function movie(page: Page) {
  await seedMovie(page);
  await page
    .getByRole("button", { name: /Watch in Mochi app|Watch \/ find streams/ })
    .click();
}

async function nativeShell(page: Page) {
  await page.addInitScript(() => {
    (window as any).mochiDesktop = {
      platform: "test-fixture",
      playExternal: async () => ({ ok: true }),
      openTorrent: async () => {},
      stopTorrent: async () => {},
      streamTorrent: async () => ({
        base: "http://127.0.0.1:9999",
        token: "fixture",
        files: [
          { index: 0, name: "sample.mp4", size: 10 },
          { index: 3, name: "episode.mkv", size: 100 },
        ],
      }),
    };
  });
}

test("Torrentio is bundled; returning users keep settings and removals", async ({
  page,
}) => {
  await page.addInitScript(() => {
    if (localStorage.getItem("qa.returning")) return;
    localStorage.setItem("qa.returning", "1");
    localStorage.setItem("mochi.bundled.v2", "1");
    localStorage.setItem(
      "mochi.addons",
      JSON.stringify([
        {
          id: "org.stremio.watchhub",
          name: "WatchHub",
          resources: ["stream"],
          types: ["movie", "series"],
          catalogs: [],
          endpoint: "https://watchhub.strem.io/manifest.json",
          version: "1.15.0",
          enabled: false,
        },
      ]),
    );
  });
  await page.goto("/sources");
  const enabled = page.getByRole("switch", {
    name: "Enable Torrentio",
    exact: true,
  });
  await expect(enabled).toHaveAttribute("aria-checked", "true");
  await expect(
    page.getByRole("switch", { name: "Enable WatchHub", exact: true }),
  ).toHaveAttribute("aria-checked", "false");
  await expect(
    page.getByRole("switch", { name: "Enable Cinemeta", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Configure Torrentio", exact: true }),
  ).toBeVisible();
  await enabled.click();
  await page.reload();
  await expect(enabled).toHaveAttribute("aria-checked", "false");
  await page
    .getByRole("button", { name: "Uninstall Torrentio", exact: true })
    .click();
  await page.reload();
  await expect(enabled).toHaveCount(0);
});

test("plain web hides movie pages and shows the reader-only notice without stream requests", async ({
  page,
}) => {
  const requests: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (
      url.pathname.startsWith("/api/addons/resource") ||
      url.pathname.startsWith("/api/torrent/browser") ||
      url.pathname.startsWith("/api/playback-service")
    )
      requests.push(url.pathname);
  });
  await page.addInitScript(() => {
    localStorage.setItem(
      "mochi.library",
      JSON.stringify([
        {
          media: {
            id: "imdb:tt1254207",
            sourceId: "tt1254207",
            sourceType: "movie",
            title: "Big Buck Bunny",
            kind: "movie",
            creator: "Blender Foundation",
            cover: "",
            year: 2008,
            description: "Open film test fixture",
            tags: [],
            source: "Cinemeta",
            total: 1,
            unit: "episodes",
          },
          progress: 0,
          shelf: "Planned",
          favorite: false,
          addedAt: new Date().toISOString(),
        },
      ]),
    );
  });
  await page.goto("/library");
  await expect(
    page.getByRole("button", { name: "Open Big Buck Bunny", exact: true }),
  ).toHaveCount(0);
  await page.goto("/explore");
  await expect(page.getByRole("tab", { name: "Movies", exact: true })).toHaveCount(0);
  await expect(page.getByRole("tab", { name: "Anime", exact: true })).toHaveCount(0);
  await page.goto("/title/imdb%3Att1254207");
  await expect(
    page.getByRole("heading", { name: "This page lives in the Mochi apps" }),
  ).toBeVisible();
  await expect(page.locator("video")).toHaveCount(0);
  await page.goto("/read/imdb%3Att1254207");
  const notice = page.locator(".reader-notice");
  await expect(notice).toBeVisible();
  await expect(notice).toContainText("Watch in the Mochi apps");
  await expect(notice).toContainText("Mochi Desktop");
  await expect(notice).toContainText("manga, books");
  await expect(page.locator("video")).toHaveCount(0);
  await expect(page.locator("iframe")).toHaveCount(0);
  await expect(page.locator(".stream-list")).toHaveCount(0);
  await page.waitForTimeout(300);
  expect(requests).toEqual([]);
  const original = page.url();
  await notice.getByRole("button", { name: "Read the guide" }).click();
  await expect(page).toHaveURL(/\/guide$/);
  await page.goto(original);
  await page
    .getByRole("button", { name: "Back to library", exact: true })
    .click();
  await expect(page).toHaveURL(/\/library$/);
});

test("bundled Naruto shows the app-only notice and never asks for streams", async ({
  page,
}) => {
  const requests: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (
      url.pathname.startsWith("/api/stream-ids") ||
      url.pathname.startsWith("/api/addons/resource") ||
      url.pathname.startsWith("/api/torrent/browser") ||
      url.pathname.startsWith("/api/playback-service")
    )
      requests.push(url.pathname);
  });
  await page.goto("/title/mal%3Aanime%3A1735");
  await expect(
    page.getByRole("heading", { name: "This page lives in the Mochi apps" }),
  ).toBeVisible();
  await page.goto("/read/mal%3Aanime%3A1735");
  await expect(page.locator(".reader-notice")).toContainText(
    "Watch in the Mochi apps",
  );
  await expect(page.locator("video")).toHaveCount(0);
  await expect(page.locator("iframe")).toHaveCount(0);
  await expect(page.locator(".stream-list")).toHaveCount(0);
  await page.waitForTimeout(300);
  expect(requests).toEqual([]);
});

test("native player handoff preserves the selected file and saves its returned checkpoint", async ({
  page,
}) => {
  await page.addInitScript(() => {
    (window as any).nativeCalls = [];
    (window as any).mochiDesktop = {
      platform: "native-fixture",
      streamTorrent: async () => ({
        base: "http://127.0.0.1:9999",
        token: "fixture-capability",
        files: [
          { index: 0, name: "sample.mp4", size: 100 },
          { index: 3, name: "episode.mkv", size: 200 },
        ],
      }),
      playTorrent: async (options: unknown) => {
        (window as any).nativeCalls.push(options);
        return { seconds: 12, duration: 30 };
      },
      stopTorrent: async () => {},
      openTorrent: async () => {},
    };
  });
  await page.route("**/api/addons/resource", (route) => {
    const p = route.request().postDataJSON();
    return route.fulfill({
      json: {
        streams:
          p.endpoint === torrentio && p.resource === "stream"
            ? [{ name: "Native handoff fixture", infoHash: hash, fileIdx: 3 }]
            : [],
        subtitles: [],
      },
    });
  });
  await movie(page);
  await page
    .getByRole("button", { name: "Stream in Mochi", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Continue in native player" }),
  ).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => (window as any).nativeCalls[0]?.index))
    .toBe(3);
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem("mochi.library")!)[0].position
            ?.seconds,
      ),
    )
    .toBe(12);
  await page.getByRole("button", { name: "Continue in native player" }).click();
  await expect
    .poll(() =>
      page.evaluate(() => (window as any).nativeCalls[1]?.resume),
    )
    .toBe(12);
  await page.getByRole("button", { name: "Stop torrent", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Continue in native player" }),
  ).toHaveCount(0);
});

test("Torrentio desktop handoff selects the declared file, not the first video", async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.mochiDesktop = {
      platform: "test-fixture",
      playExternal: async () => ({ ok: true }),
      openTorrent: async () => {},
      stopTorrent: async () => {},
      streamTorrent: async () => ({
        base: location.origin,
        token: "test-fixture-token",
        files: [
          { index: 0, name: "sample.mp4", size: 10 },
          { index: 3, name: "selected-episode.mp4", size: 100 },
        ],
      }),
    };
  });
  await page.route("**/api/addons/resource", (route) => {
    const p = route.request().postDataJSON();
    return route.fulfill({
      json: {
        streams:
          p.endpoint === torrentio
            ? [
                {
                  name: "Torrentio torrent fixture",
                  infoHash: hash,
                  fileIdx: 3,
                },
              ]
            : [],
      },
    });
  });
  await page.route("**/api/native-torrent/stream?**", (route) =>
    route.fulfill({
      path: "tests/fixtures/little-video.mp4",
      contentType: "video/mp4",
    }),
  );
  await movie(page);
  await page
    .getByRole("button", { name: "Stream in Mochi", exact: true })
    .click();
  await expect(page.locator("video")).toHaveAttribute(
    "src",
    /[?&]index=3(?:&|$)/,
  );
  await expect(page.getByLabel("Torrent video file")).toHaveValue(
    /[?&]index=3(?:&|$)/,
  );
  await expect
    .poll(() =>
      page.locator("video").evaluate((v: HTMLVideoElement) => v.readyState),
    )
    .toBeGreaterThanOrEqual(2);
});

test("Torrentio never plays a different file when its selected episode is unsupported", async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.mochiDesktop = {
      platform: "test-fixture",
      playExternal: async () => ({ ok: true }),
      openTorrent: async () => {},
      stopTorrent: async () => {},
      streamTorrent: async () => ({
        base: location.origin,
        token: "fixture",
        files: [{ index: 0, name: "sample.mp4", size: 1 }],
      }),
    };
  });
  await page.route("**/api/addons/resource", (route) => {
    const p = route.request().postDataJSON();
    return route.fulfill({
      json: {
        streams:
          p.endpoint === torrentio
            ? [
                {
                  name: "Torrentio unavailable-file fixture",
                  infoHash: hash,
                  fileIdx: 3,
                },
              ]
            : [],
      },
    });
  });
  await movie(page);
  await page
    .getByRole("button", { name: "Stream in Mochi", exact: true })
    .click();
  await expect(page.getByRole("alert")).toContainText(
    "requested episode file is unavailable in this release",
  );
  await expect(page.locator("video")).toHaveCount(0);
});

test("Torrentio failures stay visible beside working sources and can be retried", async ({
  page,
}) => {
  await nativeShell(page);
  let unavailable = true;
  await page.route("**/api/addons/resource", (route) => {
    const p = route.request().postDataJSON();
    if (p.endpoint === torrentio && unavailable)
      return route.fulfill({
        status: 503,
        json: { error: "Source returned 403. Try again later." },
      });
    return route.fulfill({
      json: {
        streams:
          p.resource === "stream"
            ? [
                {
                  name:
                    p.endpoint === torrentio
                      ? "Torrentio recovered fixture"
                      : "Other working fixture",
                  url: "https://media.mochi.test/open-film.mp4",
                },
              ]
            : [],
      },
    });
  });
  await movie(page);
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: "Torrentio: Source returned 403" }),
  ).toBeVisible();
  await expect(page.locator(".stream-list")).toContainText(
    "Other working fixture",
  );
  unavailable = false;
  await page
    .getByRole("button", { name: "Retry sources", exact: true })
    .click();
  await expect(page.locator(".stream-list")).toContainText(
    "Torrentio recovered fixture",
  );
  await expect(
    page.getByRole("button", { name: "Retry sources", exact: true }),
  ).toHaveCount(0);
});

test("Torrentio hosting 403 uses its public browser API without cookies or OS links", async ({
  page,
}) => {
  await nativeShell(page);
  await page.route("**/api/addons/resource", (route) => {
    const p = route.request().postDataJSON();
    return p.endpoint === torrentio && p.resource === "stream"
      ? route.fulfill({
          status: 400,
          json: { error: "Source returned 403.", upstreamStatus: 403 },
        })
      : route.fulfill({ json: { streams: [], subtitles: [] } });
  });
  let browserRequests = 0;
  await page.route(
    "https://torrentio.strem.fun/stream/movie/tt1254207.json",
    (route) => {
      browserRequests++;
      expect(route.request().headers()["cookie"]).toBeUndefined();
      expect(route.request().headers()["referer"]).toBeUndefined();
      return route.fulfill({
        json: {
          streams: [
            {
              name: "Public browser stream fixture",
              url: "https://media.mochi.test/open-film.mp4",
            },
          ],
        },
        headers: { "Access-Control-Allow-Origin": "*" },
      });
    },
  );
  await page.route("https://media.mochi.test/open-film.mp4", (route) =>
    route.fulfill({
      path: "tests/fixtures/little-video.mp4",
      contentType: "video/mp4",
    }),
  );
  await movie(page);
  await expect(page.locator(".stream-list")).toContainText(
    "Public browser stream fixture",
  );
  expect(browserRequests).toBe(1);
  await expect(page.locator(".error-box")).toHaveCount(0);
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect
    .poll(() =>
      page.locator("video").evaluate((v: HTMLVideoElement) => v.readyState),
    )
    .toBeGreaterThanOrEqual(2);
});

test("Torrentio refuses both transports: one truthful recovery panel and internal configuration", async ({
  page,
}) => {
  await nativeShell(page);
  await page.route("**/api/addons/resource", (route) => {
    const p = route.request().postDataJSON();
    return p.endpoint === torrentio && p.resource === "stream"
      ? route.fulfill({
          status: 400,
          json: { error: "Source returned 403.", upstreamStatus: 403 },
        })
      : route.fulfill({ json: { streams: [], subtitles: [] } });
  });
  await page.route("https://torrentio.strem.fun/stream/**", (route) =>
    route.fulfill({
      status: 403,
      body: "Access denied",
      headers: { "Access-Control-Allow-Origin": "*" },
    }),
  );
  await movie(page);
  await expect(
    page.getByRole("status").filter({ hasText: "Couldn’t load streams" }),
  ).toContainText("refused both");
  await expect(
    page.getByRole("button", { name: "Retry sources", exact: true }),
  ).toHaveCount(1);
  await expect(
    page.getByRole("button", { name: "Retry loading", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByText("Notes & bookmarks", { exact: false }),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: "Configure Torrentio", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toContainText(
    "Configure Torrentio in Mochi",
  );
});

test("direct Torrentio service setup requires a key and saves privately without an external install", async ({
  page,
  context,
}) => {
  await page.goto("/sources?configure=torrentio");
  const dialog = page.getByRole("dialog", {
    name: "Configure Torrentio in Mochi",
  });
  await expect(dialog).toBeVisible();
  await page.getByLabel("Torrentio playback service").selectOption("torbox");
  await dialog
    .getByRole("button", { name: "Save in Mochi", exact: true })
    .click();
  await expect(dialog.getByRole("alert")).toContainText(
    "Enter your streaming service key",
  );
  const key = page.getByLabel("Torrentio streaming service key");
  await expect(key).toHaveAttribute("type", "password");
  await key.fill("qa-placeholder-not-a-real-key");
  await dialog
    .getByRole("button", { name: "Save in Mochi", exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  await page.goto("/sources");
  await page
    .getByRole("button", { name: "Configure Torrentio", exact: true })
    .click();
  await expect(page.getByLabel("Torrentio playback service")).toHaveValue(
    "torbox",
  );
  await expect(key).toHaveValue("qa-placeholder-not-a-real-key");
  expect(context.pages()).toHaveLength(1);
  await page.getByLabel("Torrentio playback service").selectOption("");
  await dialog
    .getByRole("button", { name: "Save in Mochi", exact: true })
    .click();
  expect(
    await page.evaluate(
      () =>
        JSON.parse(localStorage.getItem("mochi.addons") || "[]").find(
          (a: { id: string }) => a.id === "com.stremio.torrentio.addon",
        ).endpoint,
    ),
  ).toBe(torrentio);
});

test("Torrentio configured install replaces its default and survives reload", async ({
  page,
}) => {
  const configured =
    "https://torrentio.strem.fun/providers=yts|sort=qualitysize/manifest.json";
  await page.route("**/api/addons/manifest", (route) => {
    expect(route.request().postDataJSON().endpoint).toBe(configured);
    return route.fulfill({
      json: {
        id: "com.stremio.torrentio.addon",
        name: "Torrentio",
        version: "0.0.15",
        types: ["movie", "series"],
        resources: ["stream"],
        catalogs: [],
        endpoint: configured,
        enabled: true,
      },
    });
  });
  await page.goto("/sources");
  await page
    .getByRole("button", { name: "Install addon", exact: true })
    .click();
  await page.getByLabel("Manifest URL", { exact: true }).fill(configured);
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Install addon", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(
    page.getByRole("switch", { name: "Enable Torrentio", exact: true }),
  ).toHaveCount(1);
  await page.reload();
  const saved = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("mochi.addons") || "[]"),
  );
  expect(
    saved.filter((a: { id: string }) => a.id === "com.stremio.torrentio.addon"),
  ).toEqual([expect.objectContaining({ endpoint: configured, enabled: true })]);
});

test("Safari-safe Torrentio setup saves without leaving Mochi or requiring a protocol handler", async ({
  page,
  context,
}) => {
  let manifests = 0;
  await page.route("**/api/addons/manifest", (route) => {
    manifests++;
    return route.fulfill({
      status: 400,
      json: { error: "Source returned 403." },
    });
  });
  await page.goto("/sources");
  const original = page.url();
  await page
    .getByRole("button", { name: "Configure Torrentio", exact: true })
    .click();
  const dialog = page.getByRole("dialog", {
    name: "Configure Torrentio in Mochi",
  });
  await expect(dialog).toBeVisible();
  await page.getByLabel("Torrentio stream order").selectOption("qualitysize");
  await page.getByLabel("Torrentio result limit").fill("3");
  await page.getByLabel("Hide camera recordings and screeners").check();
  await dialog
    .getByRole("button", { name: "Save in Mochi", exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  expect(context.pages()).toHaveLength(1);
  expect(page.url()).toBe(original);
  expect(manifests).toBe(0);
  await page.reload();
  const saved = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("mochi.addons") || "[]"),
  );
  expect(
    saved.find((a: { id: string }) => a.id === "com.stremio.torrentio.addon")
      .endpoint,
  ).toBe(
    "https://torrentio.strem.fun/sort=qualitysize|limit=3|qualityfilter=cam,scr/manifest.json",
  );
  await page
    .getByRole("button", { name: "Configure Torrentio", exact: true })
    .click();
  await expect(page.getByLabel("Torrentio result limit")).toHaveValue("3");
  await dialog.locator("summary").click();
  await page
    .getByLabel("Copied Torrentio link")
    .fill(
      "stremio://torrentio.strem.fun/providers=yts|sort=seeders/manifest.json",
    );
  await dialog
    .getByRole("button", { name: "Save in Mochi", exact: true })
    .click();
  const endpoint = await page.evaluate(
    () =>
      JSON.parse(localStorage.getItem("mochi.addons") || "[]").find(
        (a: { id: string }) => a.id === "com.stremio.torrentio.addon",
      ).endpoint,
  );
  expect(endpoint).toBe(
    "https://torrentio.strem.fun/providers=yts|sort=seeders/manifest.json",
  );
  expect(context.pages()).toHaveLength(1);
});
