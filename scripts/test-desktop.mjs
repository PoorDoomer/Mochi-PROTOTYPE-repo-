import { _electron as electron } from "playwright";
import WebTorrent from "webtorrent";
import { mkdtemp, mkdir, rm, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
const directory = await mkdtemp(path.join(os.tmpdir(), "mochi-electron-test-"));
let app;
const seeder = new WebTorrent({
  dht: false,
  tracker: false,
  lsd: false,
  utp: false,
  natUpnp: false,
  natPmp: false,
});
const bytes = await readFile("tests/fixtures/little-video.mp4");
const torrent = await new Promise((r, j) => {
  seeder.once("error", j);
  seeder.seed(
    bytes,
    { name: "garden.mp4", announce: [], pieceLength: 16384 },
    r,
  );
});
if (!seeder.listening) await new Promise((r) => seeder.once("listening", r));
try {
  app = await electron.launch({
    ...(process.env.MOCHI_ELECTRON_BINARY
      ? { executablePath: process.env.MOCHI_ELECTRON_BINARY }
      : {}),
    args: process.env.MOCHI_ELECTRON_BINARY
      ? ["--no-sandbox"]
      : ["desktop/main.mjs", "--no-sandbox"],
    env: {
      ...process.env,
      DISPLAY: process.env.DISPLAY || ":99",
      MOCHI_DESKTOP_TEST: "true",
      MOCHI_DATA_DIR: directory,
      MOCHI_TORRENT_TEST_PEER: "127.0.0.1:" + seeder.torrentPort,
      MOCHI_UPDATE_MOCK: JSON.stringify({
        available: true,
        currentVersion: "4.0.2",
        latestVersion: "9.9.9-test",
        releaseName: "Mochi test update",
        notes: "Update notification fixture.",
        pageUrl:
          "https://github.com/PoorDoomer/Mochi-PROTOTYPE-repo-/releases/tag/desktop-v9.9.9-test",
        downloadUrl:
          "https://github.com/PoorDoomer/Mochi-PROTOTYPE-repo-/releases/download/desktop-v9.9.9-test/Mochi-Setup-9.9.9-test.exe",
        assetName: "Mochi-Setup-9.9.9-test.exe",
        prerelease: true,
      }),
    },
  });
  const window = await app.firstWindow();
  window.on("pageerror", (error) => console.error("Renderer:", error.message));
  window.on("console", (message) => {
    if (message.type() === "error") console.error("Console:", message.text());
  });
  await window.waitForSelector("main");
  assert.equal(await window.title(), "Home — Mochi");
  assert.equal(await window.evaluate(() => typeof window.require), "undefined");
  assert.equal(
    await window.evaluate(() => typeof window.mochiDesktop.playExternal),
    "function",
  );
  assert.equal(
    await window.evaluate(() => typeof window.mochiDesktop.checkUpdate),
    "function",
  );
  assert.equal(
    await window.evaluate(() => typeof window.mochiDesktop.syncSubtitles),
    "function",
  );
  const update = await window.evaluate(() => window.mochiDesktop.checkUpdate());
  assert.equal(update.available, true);
  assert.equal(update.latestVersion, "9.9.9-test");
  await window.locator(".update-banner").waitFor();
  assert.match(
    await window.locator(".update-banner").innerText(),
    /Mochi 9\.9\.9-test is available/,
  );
  await window
    .getByRole("button", { name: "Dismiss update notification" })
    .click();
  const invalid = await window.evaluate(() =>
    window.mochiDesktop.playExternal({
      player: "sh",
      url: "https://example.com",
    }),
  );
  assert.equal(invalid.ok, false);
  await window
    .getByRole("button", { name: "Open profile menu", exact: true })
    .click();
  await window
    .getByRole("button", { name: /^Sources & addons$/ })
    .click();
  await window
    .getByRole("switch", { name: "Enable Mochi Open Cinema" })
    .waitFor();
  await window.getByRole("button", { name: "My library", exact: true }).click();
  await window
    .getByLabel("Import media files")
    .setInputFiles("tests/fixtures/little-video.mp4");
  await window
    .getByRole("button", { name: "Open little-video", exact: true })
    .click();
  await window.getByRole("button", { name: "Watch / find streams" }).click();
  await window.getByLabel("Play video", { exact: true }).click();
  await window.waitForFunction(
    () => document.querySelector("video")?.currentTime > 0,
  );
  await window
    .getByRole("button", { name: "Fullscreen video", exact: true })
    .click();
  await window.waitForFunction(() => !!document.fullscreenElement);
  await window
    .getByRole("button", { name: "Fullscreen video", exact: true })
    .click();
  await window.waitForFunction(() => !document.fullscreenElement);
  await mkdir("test-results", { recursive: true });
  await window.screenshot({
    path: "test-results/desktop-native.png",
    fullPage: true,
  });
  const preferences = await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences(),
  );
  assert.equal(preferences.contextIsolation, true);
  assert.equal(preferences.nodeIntegration, false);
  assert.equal(preferences.sandbox, true);
  const stream = await window.evaluate(
    (hash) => window.mochiDesktop.streamTorrent(hash),
    torrent.infoHash,
  );
  assert.ok(stream.files.length);
  const url =
    stream.base +
    "/api/native-torrent/stream?token=" +
    stream.token +
    "&index=" +
    stream.files[0].index;
  await window.locator("video").evaluate((v, url) => {
    v.pause();
    v.src = url;
    v.load();
  }, url);
  await window.locator("video").evaluate((v) => v.play());
  await window.waitForFunction(
    () => document.querySelector("video")?.currentTime > 0.1,
  );
  await window.evaluate(() => window.mochiDesktop.stopTorrent());
  console.log(
    "PASS: Actual local torrent → bundled Mochi Stream process → loopback range stream → HTML5 video playback.",
  );
  console.log(
    "PASS: Electron startup, sandbox config, isolated bridge, invalid IPC rejection, bundled addons and imported MP4 playback.",
  );
} finally {
  await app?.close();
  await new Promise((r) => seeder.destroy(r));
  await rm(directory, { recursive: true, force: true });
}
