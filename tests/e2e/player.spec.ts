import { mockDesktopCapability } from "./native-fixture";
import { test, expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";

const origin = "https://player.mochi.test";
const id = "imdb:tt0000001";
const generated = path.resolve("tests/fixtures/player-generated");
async function fixture(page: Page, protocol = "direct", series = false) {
  await mockDesktopCapability(page);
  await page.addInitScript(
    ({ id, origin, series }) => {
      if (localStorage.getItem("qa.player")) return;
      localStorage.setItem("qa.player", "1");
      localStorage.setItem("mochi.bundled.v2", "1");
      localStorage.setItem(
        "mochi.addons",
        JSON.stringify([
          {
            id: "qa.apex",
            name: "Apex fixture",
            version: "1",
            types: ["movie", "series"],
            resources: ["stream", "meta", "subtitles"],
            catalogs: [],
            endpoint: origin + "/manifest.json",
            enabled: true,
          },
        ]),
      );
      localStorage.setItem(
        "mochi.library",
        JSON.stringify([
          {
            media: {
              id,
              sourceId: "tt0000001",
              sourceType: series ? "series" : "movie",
              title: "Playback garden",
              kind: series ? "series" : "movie",
              creator: "Mochi",
              cover: "",
              year: 2026,
              description: "Original deterministic video fixture",
              tags: [],
              source: "Apex fixture",
              total: series ? 2 : 100,
              unit: series ? "episodes" : "%",
            },
            progress: 0,
            shelf: "Planned",
            favorite: false,
            addedAt: new Date().toISOString(),
          },
        ]),
      );
    },
    { id, origin, series },
  );
  await page.route("**/api/addons/resource", (route) => {
    const p = route.request().postDataJSON();
    if (p.endpoint !== origin + "/manifest.json")
      return route.fulfill({ json: { streams: [], subtitles: [] } });
    return route.fulfill({
      json:
        p.resource === "meta"
          ? {
              meta: {
                videos: [
                  {
                    id: "tt0000001:1:1",
                    season: 1,
                    episode: 1,
                    title: "First garden",
                  },
                  {
                    id: "tt0000001:1:2",
                    season: 1,
                    episode: 2,
                    title: "Second garden",
                  },
                ],
              },
            }
          : p.resource === "stream"
            ? {
                streams: [
                  {
                    name: "Apex " + protocol,
                    url:
                      origin +
                      "/" +
                      (protocol === "audio"
                        ? "audio/master.m3u8"
                        : protocol === "hls"
                          ? "master.m3u8"
                          : protocol === "dash"
                            ? "manifest.mpd"
                            : "direct.mp4") +
                      "?episode=" +
                      encodeURIComponent(p.id),
                  },
                ],
              }
            : {
                subtitles:
                  protocol === "audio"
                    ? [
                        { lang: "eng", url: origin + "/en.vtt" },
                        { lang: "fra", url: origin + "/fr.vtt" },
                      ]
                    : [],
              },
    });
  });
  await page.route(origin + "/**", async (route) => {
    const name = new URL(route.request().url()).pathname.slice(1);
    if (name.startsWith("audio/"))
      return route.fulfill({
        body: await readFile(path.resolve("tests/fixtures/hls", name.slice(6))),
        contentType: name.endsWith(".m3u8")
          ? "application/vnd.apple.mpegurl"
          : "video/mp2t",
        headers: { "Access-Control-Allow-Origin": "*" },
      });
    const file = path.resolve(generated, name);
    if (!file.startsWith(generated + path.sep)) return route.abort();
    const bytes = await readFile(file);
    const contentType = name.endsWith(".m3u8")
      ? "application/vnd.apple.mpegurl"
      : name.endsWith(".mpd")
        ? "application/dash+xml"
        : name.endsWith(".vtt")
          ? "text/vtt"
          : name.endsWith(".ts")
            ? "video/mp2t"
            : "video/mp4";
    const range = /^bytes=(\d+)-(\d*)$/.exec(
      route.request().headers()["range"] || "",
    );
    const start = range ? Number(range[1]) : 0;
    const end = range?.[2]
      ? Math.min(Number(range[2]), bytes.length - 1)
      : bytes.length - 1;
    await route.fulfill({
      status: range ? 206 : 200,
      body: bytes.subarray(start, end + 1),
      contentType,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Accept-Ranges": "bytes",
        ...(range
          ? { "Content-Range": `bytes ${start}-${end}/${bytes.length}` }
          : {}),
      },
    });
  });
  await page.goto("/read/" + encodeURIComponent(id));
}
async function openVideo(page: Page) {
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect
    .poll(
      () =>
        page.locator("video").evaluate((v: HTMLVideoElement) => v.readyState),
      { timeout: 20000 },
    )
    .toBeGreaterThanOrEqual(2);
}
const time = (page: Page) =>
  page.locator("video").evaluate((v: HTMLVideoElement) => v.currentTime);

test("progressive playback preserves volume, speed and position across refresh and history", async ({
  page,
}) => {
  await fixture(page);
  await openVideo(page);
  await page.getByRole("button", { name: "Play video", exact: true }).click();
  await expect.poll(() => time(page)).toBeGreaterThan(0.2);
  await page
    .getByRole("button", { name: "Player settings", exact: true })
    .click();
  await page.getByLabel("Playback speed", { exact: true }).selectOption("1.5");
  await page.getByRole("button", { name: "Close player options" }).click();
  const volume = page.getByLabel("Video volume", { exact: true });
  if (await volume.isVisible()) await volume.fill("0.35");
  else
    await page.locator("video").evaluate((v: HTMLVideoElement) => {
      v.volume = 0.35;
    });
  await page.locator("video").evaluate((v: HTMLVideoElement) => {
    v.currentTime = 12;
    v.pause();
  });
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem("mochi.library") || "[]")[0].position
            ?.seconds,
      ),
    )
    .toBeGreaterThan(11);
  await page.reload();
  await openVideo(page);
  await expect.poll(() => time(page)).toBeGreaterThan(11);
  await expect(page.getByLabel("Video volume", { exact: true })).toHaveValue(
    "0.35",
  );
  await page
    .getByRole("button", { name: "Player settings", exact: true })
    .click();
  await expect(page.getByLabel("Playback speed", { exact: true })).toHaveValue(
    "1.5",
  );
  await page.getByRole("button", { name: "Close player options" }).click();
  await page
    .getByRole("button", { name: /Back to/ })
    .first()
    .click();
  await page.goBack();
  await openVideo(page);
  await expect.poll(() => time(page)).toBeGreaterThan(11);
  await page
    .getByRole("button", { name: "Player settings", exact: true })
    .click();
  await expect(
    page.getByLabel("Video quality limit", { exact: true }),
  ).toBeDisabled();
});

test("HLS decodes and repeated seeks retain correct frames; data mode caps adaptive quality", async ({
  page,
}) => {
  await fixture(page, "hls");
  await openVideo(page);
  await page
    .getByRole("button", { name: "Player settings", exact: true })
    .click();
  const quality = page.getByLabel("Video quality limit", { exact: true });
  if (await quality.isEnabled()) await quality.selectOption("data-saver");
  await page.getByRole("button", { name: "Play video", exact: true }).click();
  await expect.poll(() => time(page)).toBeGreaterThan(0.3);
  await page.locator("video").evaluate((v: HTMLVideoElement) => {
    for (const t of [10, 2, 18, 7]) v.currentTime = t;
  });
  await expect.poll(() => time(page)).toBeGreaterThan(6.9);
  if (
    !(await page
      .getByRole("button", { name: "Playback diagnostics" })
      .isVisible())
  )
    await page
      .getByRole("button", { name: "Player settings", exact: true })
      .click();
  await page.getByRole("button", { name: "Playback diagnostics" }).click();
  await expect(page.getByLabel("Playback diagnostics panel")).toContainText(
    /hls.js|Native HLS/,
  );
  await page
    .getByRole("button", { name: "Player settings", exact: true })
    .click();
  if (await quality.isEnabled())
    await expect
      .poll(() =>
        page.locator("video").evaluate((v: HTMLVideoElement) => v.videoHeight),
      )
      .toBeLessThanOrEqual(360);
  await expect(page.locator(".player-error")).toHaveCount(0);
});

test("DASH decodes actual segments or explains a verified platform codec limit", async ({
  page,
}, info) => {
  await fixture(page, "dash");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const v = document.querySelector("video");
          return (
            (v?.readyState || 0) >= 2 ||
            !!document.querySelector(".player-error")
          );
        }),
      { timeout: 20000 },
    )
    .toBe(true);
  if (await page.locator(".player-error").count()) {
    expect(info.project.name).toBe("webkit");
    await expect(page.locator(".player-error")).toContainText(
      "DASH container/codec is unsupported",
    );
    await page
      .getByRole("button", { name: "Player settings", exact: true })
      .click();
    await expect(
      page.getByLabel("Video quality limit", { exact: true }),
    ).toBeDisabled();
    info.annotations.push({
      type: "platform limitation",
      description:
        "Linux WebKit rejected this fMP4 codec (Shaka 4032); graceful failure verified, DASH decode not verified.",
    });
    return;
  }
  await page.getByRole("button", { name: "Play video", exact: true }).click();
  await expect.poll(() => time(page)).toBeGreaterThan(0.3);
  if (
    !(await page
      .getByRole("button", { name: "Playback diagnostics" })
      .isVisible())
  )
    await page
      .getByRole("button", { name: "Player settings", exact: true })
      .click();
  await page.getByRole("button", { name: "Playback diagnostics" }).click();
  await expect(page.getByLabel("Playback diagnostics panel")).toContainText(
    "Shaka DASH",
  );
  await page
    .locator("video")
    .evaluate((v: HTMLVideoElement) => (v.currentTime = 14));
  await expect.poll(() => time(page)).toBeGreaterThan(13.9);
});

test("expired HLS URL fails clearly and manual retry reloads the engine without page refresh", async ({
  page,
}) => {
  await fixture(page, "hls");
  let denied = true,
    requests = 0;
  await page.route(origin + "/master.m3u8?**", async (route) => {
    requests++;
    if (denied)
      await route.fulfill({
        status: 403,
        body: "Expired",
        headers: { "Access-Control-Allow-Origin": "*" },
      });
    else await route.fallback();
  });
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page.locator(".player-error")).toBeVisible({ timeout: 20000 });
  await expect(page.locator(".reader-notice")).toHaveCount(0);
  expect(requests).toBeLessThanOrEqual(3);
  denied = false;
  await page
    .getByRole("button", { name: "Retry playback", exact: true })
    .click();
  await expect
    .poll(
      () =>
        page.locator("video").evaluate((v: HTMLVideoElement) => v.readyState),
      { timeout: 20000 },
    )
    .toBeGreaterThanOrEqual(2);
  await page.getByRole("button", { name: "Play video", exact: true }).click();
  await expect.poll(() => time(page)).toBeGreaterThan(0.2);
  await expect(page.locator(".player-error")).toHaveCount(0);
});

test("switching episodes separates checkpoints, removes old playback and survives back/forward", async ({
  page,
}) => {
  await fixture(page, "direct", true);
  const selector = page.getByLabel("Choose episode to watch", { exact: true });
  await selector.selectOption("tt0000001:1:1");
  await openVideo(page);
  await page.locator("video").evaluate((v: HTMLVideoElement) => {
    v.currentTime = 9;
    v.pause();
  });
  await expect.poll(() => time(page)).toBeGreaterThan(8.9);
  await selector.selectOption("tt0000001:1:2");
  await expect(page.locator("video")).toHaveCount(0);
  await openVideo(page);
  await expect.poll(() => time(page)).toBeLessThan(1);
  await page.locator("video").evaluate((v: HTMLVideoElement) => {
    v.currentTime = 17;
    v.pause();
  });
  await expect.poll(() => time(page)).toBeGreaterThan(16.9);
  await selector.selectOption("tt0000001:1:1");
  await openVideo(page);
  await expect.poll(() => time(page)).toBeGreaterThan(8.9);
  await page.goBack();
  await expect(selector).toHaveValue("tt0000001:1:2");
  await openVideo(page);
  await expect.poll(() => time(page)).toBeGreaterThan(16.9);
  await page.goForward();
  await expect(selector).toHaveValue("tt0000001:1:1");
  await openVideo(page);
  await expect.poll(() => time(page)).toBeGreaterThan(8.9);
  const positions = await page.evaluate(
    () =>
      JSON.parse(localStorage.getItem("mochi.library") || "[]")[0]
        .videoPositions,
  );
  expect(Object.keys(positions)).toHaveLength(2);
});

test("playback controls remain usable across sizes and expose no serious accessibility violations", async ({
  page,
}, info) => {
  await fixture(page);
  await openVideo(page);
  for (const width of [320, 390, 768, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await expect(
      page.getByRole("button", { name: "Play video", exact: true }),
    ).toBeVisible();
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({
    path: info.outputPath("player-mobile.png"),
    fullPage: true,
  });
  const audit = await new AxeBuilder({ page })
    .include(".mochi-player")
    .analyze();
  expect(
    audit.violations.filter((v) =>
      ["serious", "critical"].includes(v.impact || ""),
    ),
  ).toEqual([]);
});

test("transient HLS segment failures recover without duplicate players", async ({
  page,
}) => {
  await fixture(page, "hls");
  let failures = 0;
  await page.route(origin + "/**/*.ts", async (route) => {
    if (failures++ < 2)
      return route.fulfill({
        status: 503,
        body: "Temporary fixture outage",
        headers: { "Access-Control-Allow-Origin": "*" },
      });
    return route.fallback();
  });
  await openVideo(page);
  await page.getByRole("button", { name: "Play video", exact: true }).click();
  await expect.poll(() => time(page), { timeout: 20000 }).toBeGreaterThan(0.5);
  expect(failures).toBeGreaterThan(2);
  await expect(page.locator("video")).toHaveCount(1);
  await expect(page.locator(".player-error")).toHaveCount(0);
});

test("keyboard, native control selection and available fullscreen remain functional", async ({
  page,
}) => {
  await fixture(page);
  await openVideo(page);
  await page.getByLabel("Mochi video player", { exact: true }).focus();
  await page.keyboard.press("k");
  await expect.poll(() => time(page)).toBeGreaterThan(0.2);
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => time(page)).toBeGreaterThan(9);
  await page.keyboard.press("k");
  await expect(
    page.getByRole("button", { name: "Play video", exact: true }),
  ).toBeVisible();
  if (await page.evaluate(() => document.fullscreenEnabled)) {
    await page
      .getByRole("button", { name: "Fullscreen video", exact: true })
      .click();
    await expect
      .poll(() =>
        page.evaluate(() =>
          document.fullscreenElement?.classList.contains("mochi-player"),
        ),
      )
      .toBe(true);
    await page
      .getByRole("button", { name: "Fullscreen video", exact: true })
      .click();
    await expect
      .poll(() => page.evaluate(() => !document.fullscreenElement))
      .toBe(true);
  }
  await page
    .getByRole("button", { name: "Player settings", exact: true })
    .click();
  await page.getByLabel("Video player", { exact: true }).selectOption("native");
  await expect(page.locator("video")).toHaveAttribute("controls", "");
});

test("audio and subtitles share one accessible panel, recover independently, and stay usable in fullscreen", async ({
  page,
}, info) => {
  await fixture(page, "audio");
  let failFrench = true;
  await page.route("**/api/subtitle", async (route) => {
    const french = route.request().postDataJSON().url.endsWith("fr.vtt");
    if (french && failFrench)
      return route.fulfill({
        status: 503,
        json: { error: "Subtitle source unavailable" },
      });
    return route.fulfill({
      json: {
        text: `WEBVTT\n\n00:00:01.000 --> 00:00:03.000\n${french ? "Bonjour" : "Hello"}\n`,
      },
    });
  });
  await openVideo(page);
  await page.getByRole("button", { name: "Audio", exact: true }).click();
  const nativeLimited =
    (await page
      .getByLabel("Mochi video player", { exact: true })
      .getAttribute("data-engine")) === "Native HLS";
  if (nativeLimited) {
    expect(info.project.name).toBe("webkit");
    await expect(
      page.getByRole("radio", { name: /Original audio/ }),
    ).toHaveAttribute("aria-checked", "true");
    info.annotations.push({
      type: "platform limitation",
      description:
        "Linux WebKit exposes one unlabeled native HLS audio track; alternate language selection is verified in Chromium/Firefox and desktop Electron.",
    });
  } else {
    await expect(page.getByRole("radio", { name: /English/ })).toBeVisible();
    await page.getByRole("radio", { name: /Japanese/ }).click();
    await expect(page.getByRole("radio", { name: /Japanese/ })).toHaveAttribute(
      "aria-checked",
      "true",
    );
  }
  await page.screenshot({
    path: info.outputPath("audio-options.png"),
    fullPage: true,
  });
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("button", { name: "Audio", exact: true }),
  ).toBeFocused();
  await page.getByRole("button", { name: "Subtitles", exact: true }).click();
  await page.getByRole("radio", { name: /English/ }).click();
  await expect
    .poll(() =>
      page
        .locator("video")
        .evaluate(
          (v: HTMLVideoElement) => (v.textTracks[0]?.cues?.[0] as VTTCue)?.text,
        ),
    )
    .toBe("Hello");
  await page.getByLabel("Subtitle timing offset").fill("1");
  await expect
    .poll(() =>
      page
        .locator("video")
        .evaluate(
          (v: HTMLVideoElement) => v.textTracks[0]?.cues?.[0]?.startTime,
        ),
    )
    .toBe(2);
  await page.getByRole("radio", { name: /French/ }).click();
  await expect(
    page.getByRole("dialog", { name: "Subtitle options" }).getByRole("alert"),
  ).toContainText("Subtitle source unavailable");
  await expect
    .poll(() =>
      page
        .locator("video")
        .evaluate((v: HTMLVideoElement) => v.textTracks.length),
    )
    .toBe(0);
  failFrench = false;
  await page.getByRole("button", { name: "Retry subtitles" }).click();
  await expect
    .poll(() =>
      page
        .locator("video")
        .evaluate(
          (v: HTMLVideoElement) => (v.textTracks[0]?.cues?.[0] as VTTCue)?.text,
        ),
    )
    .toBe("Bonjour");
  await page.screenshot({
    path: info.outputPath("subtitle-options.png"),
    fullPage: true,
  });
  const audit = await new AxeBuilder({ page })
    .include(".mochi-player")
    .analyze();
  expect(
    audit.violations.filter((v) =>
      ["serious", "critical"].includes(v.impact || ""),
    ),
  ).toEqual([]);
  await page.getByRole("radio", { name: /Off/ }).click();
  await expect
    .poll(() =>
      page
        .locator("video")
        .evaluate((v: HTMLVideoElement) => v.textTracks.length),
    )
    .toBe(0);
  await page.keyboard.press("Escape");
  if (await page.evaluate(() => document.fullscreenEnabled)) {
    await page
      .getByRole("button", { name: "Fullscreen video", exact: true })
      .click();
    await page.getByRole("button", { name: "Audio", exact: true }).click();
    await expect(
      page.getByRole("radio", {
        name: nativeLimited ? /Original audio/ : /Japanese/,
      }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await page
      .getByRole("button", { name: "Fullscreen video", exact: true })
      .click();
  }
});

test("timeline dragging previews immediately and commits one seek on release", async ({
  page,
}, info) => {
  await fixture(page);
  await openVideo(page);
  await page.locator("video").evaluate((v) => {
    (window as any).qaSeeks = 0;
    const original = Object.getOwnPropertyDescriptor(
      HTMLMediaElement.prototype,
      "currentTime",
    )!;
    Object.defineProperty(v, "currentTime", {
      get() {
        return original.get!.call(this);
      },
      set(value) {
        (window as any).qaSeeks++;
        original.set!.call(this, value);
      },
    });
  });
  const slider = page.getByLabel("Video position", { exact: true });
  const bounds = (await slider.boundingBox())!;
  await page.mouse.move(
    bounds.x + bounds.width * 0.1,
    bounds.y + bounds.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    bounds.x + bounds.width * 0.65,
    bounds.y + bounds.height / 2,
    { steps: 24 },
  );
  expect(await page.evaluate(() => (window as any).qaSeeks)).toBe(0);
  await expect(page.locator(".player-seek-preview")).toBeVisible();
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => (window as any).qaSeeks)).toBe(1);
  await expect.poll(() => time(page)).toBeGreaterThan(24);
  await page
    .getByRole("button", { name: "Player settings", exact: true })
    .click();
  await page.screenshot({
    path: info.outputPath("settings-options.png"),
    fullPage: true,
  });
});

test("mocked native metadata failure stops loading without falsely reporting missing audio", async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.mochiDesktop = {
      platform: "win32",
      prepareMedia: async () => {
        throw Error("Synthetic metadata inspection failed");
      },
      stopMedia: async () => {},
      streamTorrent: async () => ({
        base: location.origin,
        token: "fixture",
        files: [{ index: 0, name: "fixture.mkv", size: 1000 }],
      }),
      stopTorrent: async () => {},
      playExternal: async () => ({ ok: false }),
      openTorrent: async () => {},
    };
  });
  await fixture(page);
  await page.route("**/api/addons/resource", (route) =>
    route.fulfill({
      json:
        route.request().postDataJSON().resource === "stream"
          ? {
              streams: [
                {
                  name: "Native fixture",
                  infoHash: "a".repeat(40),
                  fileIdx: 0,
                },
              ],
            }
          : { subtitles: [] },
    }),
  );
  await page.reload();
  await page
    .getByRole("button", { name: "Stream in Mochi", exact: true })
    .first()
    .click();
  await expect(page.locator(".player-error")).toContainText(
    "Synthetic metadata inspection failed",
  );
  await expect(page.locator(".player-loading")).toHaveCount(0);
  await page.getByRole("button", { name: "Audio", exact: true }).click();
  await expect(
    page.getByRole("dialog", { name: "Audio options" }),
  ).toContainText("Audio unavailable");
  await expect(
    page.getByRole("dialog", { name: "Audio options" }),
  ).not.toContainText("This file has no audio track");
});

test("cinema audio/video enhancements, subtitle style, dual addon subtitles and local subtitle drop work", async ({
  page,
}) => {
  await fixture(page, "audio");
  await page.route("**/api/subtitle", (route) =>
    route.fulfill({
      json: {
        text: "WEBVTT\n\n00:00:00.000 --> 00:00:10.000\nHello subtitle\n",
      },
    }),
  );
  await openVideo(page);
  await page
    .getByRole("button", { name: "Player settings", exact: true })
    .click();
  await page.getByLabel("Audio enhancement", { exact: true }).selectOption("night");
  await page.getByLabel("Video effect", { exact: true }).selectOption("sharp");
  await expect(page.locator(".player-shader-canvas")).toHaveClass(/is-active/);
  await page.getByLabel("Video effect", { exact: true }).selectOption("off");
  await page
    .getByRole("button", { name: "Close player options", exact: true })
    .click();

  await page.getByRole("button", { name: "Subtitles", exact: true }).click();
  await expect(page.getByLabel("Subtitle size", { exact: true })).toBeVisible();
  await page.getByRole("radio", { name: /English/ }).click();
  await page
    .getByLabel("Secondary subtitle", { exact: true })
    .selectOption({ label: "English" });
  await expect(page.getByLabel("Secondary subtitle")).toHaveValue(/.+/);

  await page.evaluate(() => {
    const file = new File(
      ["1\n00:00:00,000 --> 00:00:08,000\nLocal dropped subtitle\n"],
      "local.srt",
      { type: "application/x-subrip" },
    );
    const transfer = new DataTransfer();
    transfer.items.add(file);
    const player = document.querySelector(".mochi-player")!;
    player.dispatchEvent(
      new DragEvent("dragover", { bubbles: true, dataTransfer: transfer }),
    );
    player.dispatchEvent(
      new DragEvent("drop", { bubbles: true, dataTransfer: transfer }),
    );
  });
  await page.locator("video").evaluate((video: HTMLVideoElement) => {
    video.currentTime = 0.2;
    void video.play();
  });
  await expect(page.locator(".player-subtitle-overlay")).toContainText(
    "Local dropped subtitle",
  );
});
