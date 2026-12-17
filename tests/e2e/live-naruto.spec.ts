import { test, expect } from "@playwright/test";

/**
 * Live streaming run (opt-in): MOCHI_LIVE=1 npx playwright test tests/e2e/live-naruto.spec.ts
 *
 * Opens the bundled Naruto Shippuden entry with the real network (no fixtures)
 * and records: the identifier chain, the number of streams Torrentio returns,
 * and how far the default playback path actually gets in Chromium.
 */
test.describe("live streaming for the bundled Naruto Shippuden entry", () => {
  test.skip(
    process.env.MOCHI_LIVE !== "1",
    "Set MOCHI_LIVE=1 to run the live streaming check.",
  );

  test("bundled Naruto Shippuden maps to tt0988824 and lists real streams", async ({
    page,
  }) => {
    test.setTimeout(120000);
    const requests: { url: string; status: number }[] = [];
    page.on("response", (response) => {
      const url = response.url();
      if (url.includes("/api/stream-ids") || url.includes("/api/addons/resource"))
        requests.push({ url: url.replace(/^https?:\/\/[^/]+/, ""), status: response.status() });
    });
    await page.goto("/title/mal%3Aanime%3A1735");
    await page.getByRole("button", { name: "Watch / find streams" }).click();
    // The mapping decides the stream id: the URL only carries an episode once
    // the catalogue id has been mapped to an id Torrentio accepts.
    await expect(page).toHaveURL(/\/read\/mal%3Aanime%3A1735\?episode=tt0988824%3A1%3A1/, {
      timeout: 60000,
    });
    await expect.poll(() => requests.some((r) => r.url.startsWith("/api/stream-ids?mal=1735"))).toBe(
      true,
    );
    const streams = page.locator(".stream");
    await expect(streams.first()).toBeVisible({ timeout: 90000 });
    const count = await streams.count();
    const first = await streams.first().innerText();
    console.log(`LIVE e2e: ${count} stream rows; first row = ${JSON.stringify(first.slice(0, 120))}`);
    console.log(
      "LIVE e2e: api calls = " +
        [...new Set(requests.map((r) => `${r.status} ${r.url}`))].join(" | "),
    );
    expect(count).toBeGreaterThan(0);

    // Playback: raw torrent results carry no direct HTTPS url by default.
    const torrentRows = page.locator(".stream", {
      has: page.getByRole("button", { name: "Watch in browser" }),
    });
    expect(await torrentRows.count()).toBeGreaterThan(0);
    const directButtons = await page.getByRole("button", { name: "Play", exact: true }).count();
    console.log(
      `LIVE e2e: rows with a direct HTTPS url = ${directButtons}; torrent-only rows = ${await torrentRows.count()}`,
    );
    await torrentRows.first().getByRole("button", { name: "Watch in browser" }).click();
    const player = page.locator(".browser-torrent-player");
    await expect(player).toBeVisible();
    const panel = (await player.innerText()).replace(/\s+/g, " ");
    const webtorTab = player.getByRole("link", { name: /Continue with Webtor in a tab/ });
    await expect(webtorTab).toBeVisible();
    const torrentUrl = await webtorTab.getAttribute("href");
    console.log(`LIVE e2e: player panel = ${JSON.stringify(panel.slice(0, 260))}`);
    console.log(`LIVE e2e: external player link = ${torrentUrl}`);
    // No <video> element can exist without a direct HTTPS url or an embed.
    const videos = await page.locator("video").count();
    console.log(`LIVE e2e: <video> elements on the page = ${videos}`);
    // Record whether the external browser service answers at all.
    const status = await page.request.get(torrentUrl!).then(
      (response) => response.status(),
      (error) => "error: " + error.message,
    );
    console.log(`LIVE e2e: ${torrentUrl} answered ${status}`);
  });

  test("a direct HTTPS stream really starts playing bytes in Chromium", async ({
    page,
  }) => {
    test.setTimeout(120000);
    // The bundled open film is the one catalogue title that ships a real
    // direct HTTPS stream, so it proves the <video> path with live bytes.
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
