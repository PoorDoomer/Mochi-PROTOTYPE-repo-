import { test, expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import AxeBuilder from "@axe-core/playwright";

const leases = new WeakMap<Page, { id: string; token: string }[]>();
test.beforeEach(async ({ page }) => {
  const owned: { id: string; token: string }[] = [];
  leases.set(page, owned);
  page.on("request", (request) => {
    if (request.url().endsWith("/api/playback-service/session")) {
      const payload = request.postDataJSON();
      if (payload.operation === "create")
        owned.push({ id: payload.id, token: payload.token });
    }
  });
});
test.afterEach(async ({ page }) => {
  if (
    test.info().status !== test.info().expectedStatus &&
    (await page.locator("video").count())
  )
    console.log(
      "Failed playback state",
      await page.locator("video").evaluate((video: HTMLVideoElement) => ({
        time: video.currentTime,
        duration: video.duration,
        ready: video.readyState,
        paused: video.paused,
        seeking: video.seeking,
        error: video.error?.code,
        buffered: Array.from({ length: video.buffered.length }, (_, i) => [
          video.buffered.start(i),
          video.buffered.end(i),
        ]),
      })),
    );
  // Automation can terminate a browser without dispatching pagehide (equivalent to a crash).
  // Clean up fixture leases explicitly; real crash recovery uses the server's idle expiry.
  for (const lease of leases.get(page) || [])
    await page.request.post("/api/playback-service/session", {
      data: { operation: "delete", ...lease },
    });
});

async function openMovie(page: Page) {
  const fixture = JSON.parse(
    await readFile("tests/fixtures/player-generated/service-qa.json", "utf8"),
  );
  await page.addInitScript(() => {
    if (localStorage.getItem("qa.media-library")) return;
    localStorage.setItem("qa.media-library", "1");
    localStorage.setItem(
      "mochi.library",
      JSON.stringify([
        {
          media: {
            id: "imdb:tt1254207",
            sourceId: "tt1254207",
            sourceType: "movie",
            title: "Mochi service original",
            kind: "movie",
            creator: "Generated QA film",
            cover: "",
            year: 2026,
            description: "Original deterministic test content",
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
  // Catalog metadata is deterministic; session creation, torrent bytes, FFmpeg and video decode are real.
  await page.route("**/api/addons/resource", (route) => {
    const p = route.request().postDataJSON();
    return route.fulfill({
      json: {
        streams:
          p.endpoint === "https://torrentio.strem.fun/manifest.json" &&
          p.resource === "stream"
            ? [
                {
                  name: "Original seeded MKV",
                  infoHash: fixture.infoHash,
                  fileIdx: 0,
                  behaviorHints: { filename: fixture.filename },
                },
              ]
            : [],
        subtitles: [],
      },
    });
  });
  await page.goto("/library");
  await page
    .getByRole("button", { name: "Open Mochi service original", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Watch / find streams", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Play in Mochi", exact: true })
    .click();
}
async function seek(page: Page, seconds: number) {
  await page.evaluate((target) => {
    const video = document.querySelector("video")!;
    (window as any).__seekPresented = false;
    const frame = (_now: number, info: VideoFrameCallbackMetadata) => {
      if (
        info.mediaTime >= target - 0.5 &&
        Math.abs(info.mediaTime - video.currentTime) < 0.5 &&
        !video.seeking
      )
        (window as any).__seekPresented = true;
      else video.requestVideoFrameCallback(frame);
    };
    video.requestVideoFrameCallback(frame);
  }, seconds);
  const input = page.getByLabel("Video position");
  await input.focus();
  const bounds = await input.boundingBox();
  if (!bounds) throw Error("Timeline unavailable.");
  const maximum = Number(await input.getAttribute("max"));
  await page.mouse.click(
    bounds.x + 8 + ((bounds.width - 16) * seconds) / maximum,
    bounds.y + bounds.height / 2,
  );
  await expect
    .poll(() => page.evaluate(() => (window as any).__seekPresented), {
      timeout: 20000,
    })
    .toBe(true);
}
async function play(page: Page) {
  await expect
    .poll(() => page.locator("video").count(), { timeout: 15000 })
    .toBe(1);
  await page.getByRole("button", { name: "Play video", exact: true }).click();
  await expect
    .poll(
      () =>
        page
          .locator("video")
          .evaluate((video: HTMLVideoElement) => video.currentTime),
      { timeout: 20000 },
    )
    .toBeGreaterThan(1);
}

test("real Worker → private media service → seeded MKV → FFmpeg → HLS decode, seeking, responsive controls and cleanup", async ({
  page,
}) => {
  const deletes: string[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/api/playback-service/session")) {
      const p = request.postDataJSON();
      if (p.operation === "delete") deletes.push(p.id);
    }
  });
  await openMovie(page);
  await play(page);
  await expect(page.locator("iframe")).toHaveCount(0);
  await page
    .getByRole("button", { name: "Player settings", exact: true })
    .click();
  await page.getByLabel("Video quality limit").selectOption("data-saver");
  await expect
    .poll(
      () =>
        page
          .locator("video")
          .evaluate((video: HTMLVideoElement) => video.videoHeight),
      { timeout: 15000 },
    )
    .toBe(360);
  await seek(page, 18);
  expect(
    await page.evaluate(
      () =>
        JSON.parse(localStorage.getItem("mochi.library") || "[]")[0]?.progress,
    ),
  ).toBe(0);
  await expect
    .poll(
      () =>
        page
          .locator("video")
          .evaluate((video: HTMLVideoElement) => video.currentTime),
      { timeout: 15000 },
    )
    .toBeGreaterThan(17);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  const axe = await new AxeBuilder({ page })
    .include(".mochi-service-player")
    .analyze();
  expect(
    axe.violations.filter(
      (v) => v.impact === "serious" || v.impact === "critical",
    ),
  ).toEqual([]);
  await page.locator(".file-reader").screenshot({
    path: `media-results/mochi-service-${test.info().project.name}.png`,
  });
  await page
    .getByRole("button", { name: "Change stream", exact: true })
    .click();
  await expect(page.locator("video")).toHaveCount(0);
  await expect.poll(() => deletes.length).toBe(1);
});

test("switching service audio retains the playhead and playback intent", async ({
  page,
}) => {
  const audioRequests: number[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/api/playback-service/session")) {
      const p = request.postDataJSON();
      if (p.operation === "audio") audioRequests.push(p.audioIndex);
    }
  });
  // Switching the service audio loads another HLS variant, so wait for that
  // variant before inspecting the element the player reuses for it.
  const variants: string[] = [];
  page.on("request", (request) => {
    const variant = /master-[a-z0-9]+\.m3u8/i.exec(request.url());
    if (variant) variants.push(variant[0]);
  });
  const waitForVariant = async (name: string, count: number) => {
    await expect
      .poll(() => variants.filter((entry) => entry === name).length, {
        timeout: 20000,
      })
      .toBeGreaterThanOrEqual(count);
  };
  await openMovie(page);
  await play(page);
  await seek(page, 9);
  await expect
    .poll(() =>
      page
        .locator("video")
        .evaluate((video: HTMLVideoElement) => video.currentTime),
    )
    .toBeGreaterThan(8);
  await page.getByLabel("Mochi service audio").selectOption("2");
  await expect.poll(() => audioRequests).toEqual([2]);
  await waitForVariant("master-2.m3u8", 1);
  await expect
    .poll(
      () =>
        page
          .locator("video")
          .evaluate(
            (video: HTMLVideoElement) => video.currentTime > 8 && !video.paused,
          ),
      { timeout: 15000 },
    )
    .toBe(true);
  await page.getByRole("button", { name: "Pause video", exact: true }).click();
  const time = await page
    .locator("video")
    .evaluate((video: HTMLVideoElement) => video.currentTime);
  await page.getByLabel("Mochi service audio").selectOption("1");
  await waitForVariant("master-1.m3u8", 1);
  await expect
    .poll(
      () =>
        page.locator("video").evaluate(
          (video: HTMLVideoElement) =>
            video.readyState >= 2 && video.paused && video.currentTime > 8,
        ),
      { timeout: 15000 },
    )
    .toBe(true);
  expect(
    await page
      .locator("video")
      .evaluate((video: HTMLVideoElement) => video.currentTime),
  ).toBeGreaterThan(time - 1);
  await seek(page, 18);
  await page
    .getByRole("button", { name: "Back to library", exact: true })
    .click();
  await expect(page.locator("video")).toHaveCount(0);
  expect(
    await page.evaluate(
      () =>
        JSON.parse(localStorage.getItem("mochi.library") || "[]")[0]?.progress,
    ),
  ).toBe(0);
});

test("a failed on-demand segment recovers without refresh or a second decoder", async ({
  page,
}) => {
  let failures = 0;
  await page.route("**/api/playback-service/media/**.ts?*", (route) => {
    if (failures++ === 0)
      return route.fulfill({
        status: 503,
        body: "Deterministic network interruption",
      });
    return route.continue();
  });
  await openMovie(page);
  await play(page);
  expect(failures).toBeGreaterThan(1);
  await expect(page.locator("video")).toHaveCount(1);
  await expect(page.locator(".player-error")).toHaveCount(0);
});

test("refresh restores the correct media and saved position through a new private session", async ({
  page,
}) => {
  await openMovie(page);
  await play(page);
  await seek(page, 10);
  await expect
    .poll(() =>
      page
        .locator("video")
        .evaluate((video: HTMLVideoElement) => video.currentTime),
    )
    .toBeGreaterThan(9);
  await page.getByRole("button", { name: "Pause video", exact: true }).click();
  await page.reload();
  await page
    .getByRole("button", { name: "Play in Mochi", exact: true })
    .click();
  await expect
    .poll(() => page.locator("video").count(), { timeout: 15000 })
    .toBe(1);
  await expect
    .poll(
      () =>
        page
          .locator("video")
          .evaluate((video: HTMLVideoElement) => video.currentTime),
      { timeout: 15000 },
    )
    .toBeGreaterThan(9);
});
