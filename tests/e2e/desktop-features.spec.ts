import { test, expect } from "@playwright/test";

test.use({ serviceWorkers: "block" });

test("desktop update banner, bell notice and release actions", async ({
  page,
}, info) => {
  test.skip(info.project.name === "mobile", "Desktop bridge fixture");
  const downloadUrl =
    "https://github.com/PoorDoomer/Mochi-PROTOTYPE-repo-/releases/download/desktop-v4.0.3-test/Mochi-Setup-4.0.3.exe";
  const pageUrl =
    "https://github.com/PoorDoomer/Mochi-PROTOTYPE-repo-/releases/tag/desktop-v4.0.3-test";
  await page.addInitScript(
    ({ downloadUrl, pageUrl }) => {
      const state = {
        mode: "update",
        calls: [] as (boolean | undefined)[],
        opened: [] as string[],
      };
      (window as any).__updateState = state;
      window.mochiDesktop = {
        platform: "win32",
        async streamTorrent() {
          throw Error("No torrent source in this fixture.");
        },
        async stopTorrent() {},
        async openTorrent() {},
        async playExternal() {
          return { ok: false };
        },
        async checkUpdate(options) {
          state.calls.push(options?.force);
          if (state.mode === "error")
            return {
              available: false,
              currentVersion: "4.0.2",
              error: "Update check failed (503).",
            };
          if (state.mode === "latest")
            return { available: false, currentVersion: "4.0.2" };
          return {
            available: true,
            currentVersion: "4.0.2",
            latestVersion: "4.0.3-test",
            tagName: "desktop-v4.0.3-test",
            releaseName: "Mochi Desktop 4.0.3 · Test update",
            notes: "Fresh subtitle sync and update notifications.\nWindows installer included.",
            prerelease: true,
            pageUrl,
            downloadUrl,
            assetName: "Mochi-Setup-4.0.3.exe",
          };
        },
        async openUpdate(url) {
          state.opened.push(url);
          return { ok: true };
        },
      };
    },
    { downloadUrl, pageUrl },
  );
  await page.goto("/");
  const banner = page.locator(".update-banner");
  await expect(banner).toContainText("Mochi 4.0.3-test is available");
  await expect(
    page.getByRole("button", { name: /What's new, update 4\.0\.3-test available/ }),
  ).toBeVisible();
  await expect(page.locator(".bell-dot")).toBeVisible();
  await page.getByRole("button", { name: "Get update", exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => (window as any).__updateState.opened))
    .toEqual([downloadUrl]);
  await page
    .getByRole("button", { name: /What's new, update 4\.0\.3-test available/ })
    .click();
  const dialog = page.getByRole("dialog", { name: "Fresh from the Mochi garden" });
  await expect(dialog).toContainText("Mochi 4.0.3-test is ready");
  await expect(dialog).toContainText("Fresh subtitle sync and update notifications.");
  await expect(dialog).toContainText("Installer: Mochi-Setup-4.0.3.exe");
  await dialog.getByRole("button", { name: "Check for updates" }).click();
  await expect
    .poll(() =>
      page.evaluate(() => (window as any).__updateState.calls as boolean[]),
    )
    .toContain(true);
  await dialog.getByRole("button", { name: /View release/ }).click();
  await expect
    .poll(() => page.evaluate(() => (window as any).__updateState.opened))
    .toContain(pageUrl);
  await dialog.getByRole("button", { name: "Close dialog" }).click();
  await page.getByRole("button", { name: "Dismiss update notification" }).click();
  await expect(banner).toHaveCount(0);
  await page.reload();
  await expect(page.locator(".update-banner")).toHaveCount(0);
  await page
    .getByRole("button", { name: /What's new, update 4\.0\.3-test available/ })
    .click();
  const reopened = page.getByRole("dialog", { name: "Fresh from the Mochi garden" });
  await page.evaluate(() => {
    (window as any).__updateState.mode = "latest";
  });
  await reopened.getByRole("button", { name: "Check for updates" }).click();
  await expect(reopened.getByRole("status")).toContainText(
    "You're on the latest version (4.0.2).",
  );
  await page.evaluate(() => {
    (window as any).__updateState.mode = "error";
  });
  await reopened.getByRole("button", { name: "Check for updates" }).click();
  await expect(reopened.getByRole("alert")).toContainText(
    "Update check failed (503).",
  );
});

test("OpenSubtitles Sync controls appear for desktop subtitle tracks", async ({
  page,
}, info) => {
  test.skip(info.project.name === "mobile", "Desktop bridge fixture");
  const fs = await import("node:fs/promises");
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
    const state: any = {
      options: null,
      progressSubscribed: false,
      finish: null,
      fail: null,
    };
    (window as any).__syncState = state;
    window.mochiDesktop = {
      platform: "win32",
      async streamTorrent() {
        throw Error("No torrent source in this fixture.");
      },
      async stopTorrent() {},
      async openTorrent() {},
      async playExternal() {
        return { ok: false };
      },
      onSubtitleSyncProgress: (callback) => {
        state.progressSubscribed = true;
        state.progressCallback = callback;
      },
      async syncSubtitles(options) {
        state.options = {
          requestId: options.requestId,
          source: options.source,
          uploadId: options.uploadId,
          hasSubtitleText: options.subtitleText.includes(
            "A little garden blooms.",
          ),
        };
        state.progressCallback?.({
          requestId: options.requestId,
          stage: "listening",
          progress: 0.5,
        });
        return await new Promise((resolve, reject) => {
          state.finish = () =>
            resolve({
              requestId: options.requestId,
              text: "WEBVTT\n\n00:00:05.000 --> 00:00:06.000\nSynced line\n",
              format: "vtt",
              transform: {
                type: "linear",
                offset_ms: -1500,
                scale: 1,
                anchors: null,
                confidence: 0.95,
              },
              confidence: 0.95,
              shiftMs: -1500,
              engine: "correlate",
              warnings: [],
            });
          state.fail = (message: string) => reject(Error(message));
        });
      },
      async cancelSubtitleSync() {
        return { ok: true };
      },
    };
  });
  await page.route("**/api/addons/resource", (route) => {
    const d = route.request().postDataJSON();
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
  await page.getByRole("button", { name: "Subtitles", exact: true }).click();
  const panel = page.getByRole("dialog", { name: "Subtitle options" });
  await panel.getByRole("radio", { name: /English/ }).click();
  await expect(
    panel.getByRole("button", { name: "Sync with OpenSubtitles" }),
  ).toBeVisible();
  await expect
    .poll(() =>
      page
        .locator("video")
        .evaluate(
          (v: HTMLVideoElement) =>
            v.textTracks[0]?.cues?.[0]?.startTime ?? 0,
        ),
    )
    .toBe(1);
  await panel.getByLabel("Subtitle timing offset").fill("2");
  await panel.getByRole("button", { name: "Sync with OpenSubtitles" }).click();
  await expect(
    panel.getByText("Listening for speech… 50%"),
  ).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(() => (window as any).__syncState.options),
    )
    .toEqual({
      requestId: expect.any(String),
      source: "https://player-fixture.mochi.test/hls/master.m3u8",
      uploadId: undefined,
      hasSubtitleText: true,
    });
  await page.evaluate(() => (window as any).__syncState.finish());
  await expect(panel.getByText("Synced with OpenSubtitles")).toBeVisible();
  await expect(panel.getByText(/1\.5s shift/)).toBeVisible();
  await expect(panel.getByText(/95% match/)).toBeVisible();
  await expect(panel.getByLabel("Subtitle timing offset")).toHaveValue("0");
  await expect
    .poll(() =>
      page
        .locator("video")
        .evaluate(
          (v: HTMLVideoElement) =>
            v.textTracks[0]?.cues?.[0]?.startTime ?? 0,
        ),
    )
    .toBe(5);
  await expect(
    page.getByRole("button", { name: "Subtitles", exact: true }),
  ).toContainText("Synced");
  await panel
    .getByRole("button", { name: "Revert to original timing" })
    .click();
  await expect(
    panel.getByRole("button", { name: "Sync with OpenSubtitles" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Subtitles", exact: true }),
  ).not.toContainText("Synced");
  await expect
    .poll(() =>
      page
        .locator("video")
        .evaluate(
          (v: HTMLVideoElement) =>
            v.textTracks[0]?.cues?.[0]?.startTime ?? 0,
        ),
    )
    .toBe(1);
  await panel.getByRole("button", { name: "Sync with OpenSubtitles" }).click();
  await expect(panel.getByText("Listening for speech… 50%")).toBeVisible();
  await page.evaluate(() =>
    (window as any).__syncState.fail(
      "OpenSubtitles Sync is busy right now. Wait a moment and try again.",
    ),
  );
  await expect(panel.getByRole("alert")).toContainText(
    "OpenSubtitles Sync is busy right now.",
  );
  await expect(
    panel.getByRole("button", { name: /Try again/ }),
  ).toBeVisible();
  expect(await page.evaluate(() => (window as any).__syncState.progressSubscribed)).toBe(
    true,
  );
});
