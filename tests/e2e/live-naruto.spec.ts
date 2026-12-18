import { test, expect } from "@playwright/test";

/**
 * Live streaming run (opt-in): MOCHI_LIVE=1 npx playwright test tests/e2e/live-naruto.spec.ts
 *
 * Opens the bundled Naruto Shippuden entry with the real network (no fixtures)
 * and records the identifier chain, the number of real streams and the native
 * handoff. The plain web app is reader-only, so playback lives in the apps.
 */
test.describe("live streaming for the bundled Naruto Shippuden entry", () => {
  test.skip(
    process.env.MOCHI_LIVE !== "1",
    "Set MOCHI_LIVE=1 to run the live streaming check.",
  );

  test("plain web shows the reader notice for Naruto and asks for no streams", async ({
    page,
  }) => {
    test.setTimeout(120000);
    const requests: string[] = [];
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (
        url.pathname.startsWith("/api/stream-ids") ||
        url.pathname.startsWith("/api/addons/resource") ||
        url.pathname.startsWith("/api/playback-service") ||
        url.pathname.startsWith("/api/torrent/browser")
      )
        requests.push(url.pathname);
    });
    await page.goto("/title/mal%3Aanime%3A1735");
    await page
      .getByRole("button", { name: "Watch in Mochi app", exact: true })
      .click();
    await expect(page.getByLabel("Search user guide")).toHaveValue("watch");
    await page.goto("/read/mal%3Aanime%3A1735");
    await expect(
      page.getByRole("region", { name: "Watch in the Mochi apps" }),
    ).toBeVisible();
    await page.waitForTimeout(500);
    expect(requests).toEqual([]);
  });

  test("bundled Naruto Shippuden maps to tt0988824 and lists real streams in the native app", async ({
    page,
  }) => {
    test.setTimeout(120000);
    await page.addInitScript(() => {
      window.mochiDesktop = {
        platform: "live-native-fixture",
        playExternal: async () => ({ ok: true }),
        openTorrent: async () => {},
        stopTorrent: async () => {},
        streamTorrent: async () => ({
          base: location.origin,
          token: "fixture",
          files: [{ index: 0, name: "episode.mkv", size: 100 }],
        }),
      };
    });
    const requests: { url: string; status: number }[] = [];
    page.on("response", (response) => {
      const url = response.url();
      if (
        url.includes("/api/stream-ids") ||
        url.includes("/api/addons/resource")
      )
        requests.push({
          url: url.replace(/^https?:\/\/[^/]+/, ""),
          status: response.status(),
        });
    });
    await page.goto("/title/mal%3Aanime%3A1735");
    await page.getByRole("button", { name: "Watch / find streams" }).click();
    // The mapping decides the stream id: the URL only carries an episode once
    // the catalogue id has been mapped to an id Torrentio accepts.
    await expect(page).toHaveURL(
      /\/read\/mal%3Aanime%3A1735\?episode=tt0988824%3A1%3A1/,
      { timeout: 60000 },
    );
    await expect
      .poll(() =>
        requests.some((r) => r.url.startsWith("/api/stream-ids?mal=1735")),
      )
      .toBe(true);
    const streams = page.locator(".stream");
    await expect(streams.first()).toBeVisible({ timeout: 90000 });
    const count = await streams.count();
    const first = await streams.first().innerText();
    console.log(
      `LIVE e2e: ${count} stream rows; first row = ${JSON.stringify(first.slice(0, 120))}`,
    );
    console.log(
      "LIVE e2e: api calls = " +
        [...new Set(requests.map((r) => `${r.status} ${r.url}`))].join(" | "),
    );
    expect(count).toBeGreaterThan(0);
  });

  test("a native bridge plays a direct HTTPS stream in Chromium with live bytes", async ({
    page,
  }) => {
    test.setTimeout(120000);
    await page.addInitScript(() => {
      window.mochiDesktop = {
        platform: "live-native-fixture",
        playExternal: async () => ({ ok: true }),
        openTorrent: async () => {},
        stopTorrent: async () => {},
        streamTorrent: async () => ({
          base: location.origin,
          token: "fixture",
          files: [{ index: 0, name: "film.mp4", size: 1 }],
        }),
      };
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
              description: "Open film",
              tags: [],
              source: "Mochi Open Cinema",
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
    await page.goto("/library");
    await page
      .getByRole("button", { name: "Open Big Buck Bunny", exact: true })
      .click();
    await page.getByRole("button", { name: "Watch / find streams" }).click();
    const play = page.getByRole("button", { name: "Play", exact: true }).first();
    await expect(play).toBeVisible({ timeout: 60000 });
    await play.click();
    const video = page.locator("video");
    await expect(video).toBeVisible({ timeout: 30000 });
    const source = await video.getAttribute("src");
    await video.evaluate(async (v: HTMLVideoElement) => {
      await v.play().catch(() => {});
    });
    await expect
      .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime), {
        timeout: 45000,
      })
      .toBeGreaterThan(0.2);
    const state = await video.evaluate((v: HTMLVideoElement) => ({
      time: v.currentTime,
      ready: v.readyState,
      height: v.videoHeight,
      paused: v.paused,
    }));
    console.log(
      `LIVE e2e open film: src=${source} state=${JSON.stringify(state)}`,
    );
    expect(state.ready).toBeGreaterThan(1);
  });
});
