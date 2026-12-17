import { _electron as electron } from "playwright";
import WebTorrent from "webtorrent";
import { mkdtemp, rm, readFile, mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
const dataDir = await mkdtemp(path.join(os.tmpdir(), "mochi-audio-qa-"));
const seeder = new WebTorrent({
  dht: false,
  tracker: false,
  lsd: false,
  utp: false,
  natUpnp: false,
  natPmp: false,
});
const bytes = await readFile("tests/fixtures/player-generated/audio-ac3.mkv");
const torrent = await new Promise((r, j) => {
  seeder.once("error", j);
  seeder.seed(
    bytes,
    { name: "audio-ac3.mkv", announce: [], pieceLength: 16384 },
    r,
  );
});
if (!seeder.listening) await new Promise((r) => seeder.once("listening", r));
let app;
const report = {
  fixture:
    "Original H.264/AC-3 Matroska, 40 seconds, two synthetic language tracks at 440/880 Hz",
  platform: "Linux Electron, local TCP seed, software display",
  checks: [],
};
try {
  app = await electron.launch({
    args: ["desktop/main.mjs", "--no-sandbox"],
    env: {
      ...process.env,
      DISPLAY: process.env.DISPLAY || ":99",
      MOCHI_DESKTOP_TEST: "true",
      MOCHI_DATA_DIR: dataDir,
      MOCHI_TORRENT_TEST_PEER: "127.0.0.1:" + seeder.torrentPort,
    },
  });
  const page = await app.firstWindow();
  page.setDefaultTimeout(20000);
  await page.waitForSelector("main");
  await page.getByRole("button", { name: "My library", exact: true }).click();
  console.log("Desktop launched, starting owned torrent.");
  page.on("pageerror", (e) => console.error("Renderer:", e.message));
  const stream = await page.evaluate(
    (hash) => window.mochiDesktop.streamTorrent(hash),
    torrent.infoHash,
  );
  const source =
    stream.base +
    "/api/native-torrent/stream?token=" +
    stream.token +
    "&index=" +
    stream.files[0].index;
  // Actual default Chromium behavior before the compatibility path.
  await page.evaluate(async (url) => {
    const v = document.createElement("video");
    v.id = "qa-baseline";
    v.src = url;
    v.style.width = "160px";
    document.body.append(v);
    const ctx = new AudioContext();
    await ctx.resume();
    const analyser = ctx.createAnalyser();
    ctx.createMediaElementSource(v).connect(analyser);
    analyser.connect(ctx.destination);
    window.qaBaseline = { v, ctx, analyser };
    await v.play();
  }, source);
  await page.waitForFunction(() => window.qaBaseline.v.currentTime > 0.3);
  const before = await page.evaluate(() => {
    const { v, ctx, analyser } = window.qaBaseline;
    const data = new Float32Array(analyser.fftSize);
    analyser.getFloatTimeDomainData(data);
    const rms = Math.sqrt(
      data.reduce((sum, x) => sum + x * x, 0) / data.length,
    );
    v.pause();
    v.removeAttribute("src");
    v.load();
    v.remove();
    void ctx.close();
    return { rms };
  });
  report.before = before;
  console.log("Raw AC-3 baseline:", JSON.stringify(before));
  await page.route("**/sw.js", (route) => route.abort());
  await page.evaluate(async () => {
    for (const r of await navigator.serviceWorker.getRegistrations())
      await r.unregister();
  });
  await page.route("**/api/addons/resource", (route) => {
    const d = route.request().postDataJSON();
    return route.fulfill({
      json:
        d.resource === "stream"
          ? {
              streams: [
                {
                  name: "Local AC-3 fixture",
                  infoHash: torrent.infoHash,
                  fileIdx: stream.files[0].index,
                },
              ],
            }
          : {
              subtitles: [
                { lang: "eng", url: "https://audio.mochi.test/sub.vtt" },
              ],
            },
    });
  });
  await page.route("**/api/subtitle", (route) =>
    route.fulfill({
      json: {
        text: "WEBVTT\n\n00:00:16.500 --> 00:00:19.000\nAligned subtitle\n",
      },
    }),
  );
  await page.evaluate(() => {
    localStorage.setItem("mochi.bundled.v2", "1");
    localStorage.setItem(
      "mochi.addons",
      JSON.stringify([
        {
          id: "qa.audio",
          name: "Audio QA",
          version: "1",
          types: ["movie"],
          resources: ["stream", "subtitles"],
          catalogs: [],
          endpoint: "https://audio.mochi.test/manifest.json",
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
            sourceType: "movie",
            title: "Audio garden",
            kind: "movie",
            creator: "Mochi",
            cover: "",
            year: 2026,
            description: "Original two-language codec fixture",
            tags: [],
            source: "Audio QA",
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
  await page.goto(stream.base + "/read/imdb%3Att0000001");
  await page.screenshot({
    path: "/workspace/desktop-audio-debug.png",
    fullPage: true,
  });
  console.log(
    "Reader:",
    (await page.locator("main").innerText()).slice(0, 1300),
  );
  await page
    .getByRole("button", { name: "Stream in Mochi", exact: true })
    .click();
  await page.waitForFunction(
    () => document.querySelector("video")?.readyState >= 2,
  );
  await page.getByRole("button", { name: "Play video", exact: true }).click();
  await page.evaluate(async () => {
    const ctx = new AudioContext();
    await ctx.resume();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 4096;
    ctx
      .createMediaElementSource(document.querySelector("video"))
      .connect(analyser);
    analyser.connect(ctx.destination);
    window.qaAudio = { ctx, analyser };
  });
  await page.waitForFunction(
    () => document.querySelector("video").currentTime > 0.3,
  );
  const sample = () =>
    page.evaluate(() => {
      const { ctx, analyser } = window.qaAudio;
      const samples = new Float32Array(analyser.fftSize);
      analyser.getFloatTimeDomainData(samples);
      const bins = new Float32Array(analyser.frequencyBinCount);
      analyser.getFloatFrequencyData(bins);
      let peak = 0;
      for (let i = 1; i < bins.length; i++) if (bins[i] > bins[peak]) peak = i;
      return {
        rms: Math.sqrt(
          samples.reduce((sum, x) => sum + x * x, 0) / samples.length,
        ),
        frequency: (peak * ctx.sampleRate) / analyser.fftSize,
      };
    });
  console.log("Compatibility playback ready.");
  const after = await sample();
  assert.ok(after.rms > 0.01, JSON.stringify(after));
  assert.ok(Math.abs(after.frequency - 440) < 20, JSON.stringify(after));
  report.after = after;
  await page.getByRole("button", { name: "Audio", exact: true }).click();
  await page.getByRole("radio", { name: /French/ }).click();
  await page.waitForFunction(
    () =>
      document.querySelector("video").currentTime > 0.5 &&
      !document.querySelector(".player-loading"),
  );
  await page.waitForFunction(() => {
    const { ctx, analyser } = window.qaAudio;
    const bins = new Float32Array(analyser.frequencyBinCount);
    analyser.getFloatFrequencyData(bins);
    let peak = 0;
    for (let i = 1; i < bins.length; i++) if (bins[i] > bins[peak]) peak = i;
    return Math.abs((peak * ctx.sampleRate) / analyser.fftSize - 880) < 20;
  });
  report.alternate = await sample();
  const ahead = await page
    .locator("video")
    .evaluate((v) => v.buffered.end(v.buffered.length - 1) - v.currentTime);
  assert.ok(ahead < 23, String(ahead));
  report.bufferAheadSeconds = ahead;
  await page.getByRole("button", { name: "Close player options" }).click();
  await page.getByRole("button", { name: "Pause video", exact: true }).click();
  console.log("Checking a 35-second pause with bounded buffering…");
  await new Promise((r) => setTimeout(r, 35000));
  const pausedAhead = await page
    .locator("video")
    .evaluate((v) => v.buffered.end(v.buffered.length - 1) - v.currentTime);
  assert.ok(pausedAhead < 23, String(pausedAhead));
  report.pausedBufferAheadSeconds = pausedAhead;
  await page.getByRole("button", { name: "Play video", exact: true }).click();
  await page.waitForFunction(
    () =>
      !document.querySelector("video").paused &&
      document.querySelector("video").currentTime > 1,
  );
  await page.waitForFunction(() => {
    const { analyser } = window.qaAudio;
    const data = new Float32Array(analyser.fftSize);
    analyser.getFloatTimeDomainData(data);
    return data.reduce((sum, v) => sum + v * v, 0) / data.length > 0.0001;
  });
  assert.ok((await sample()).rms > 0.01);
  report.longPauseSeconds = 35;
  await page.getByRole("button", { name: "Audio", exact: true }).click();
  console.log("Alternate audio:", JSON.stringify(report.alternate));
  await page.getByRole("button", { name: "Close player options" }).click();
  await page.getByRole("button", { name: "Subtitles", exact: true }).click();
  await page.getByRole("radio", { name: /English/ }).click();
  await page.waitForFunction(
    () => document.querySelector("video").textTracks[0]?.cues?.length > 0,
  );
  await page.getByRole("button", { name: "Close player options" }).click();
  await page.getByLabel("Video position", { exact: true }).fill("33");
  await page.getByLabel("Video position", { exact: true }).fill("17");
  await page.waitForFunction(
    () =>
      Number(document.querySelector(".player-seek").value) >= 16.8 &&
      !document.querySelector(".player-loading"),
  );
  await page.waitForFunction(() => !document.querySelector("video").paused);
  assert.equal(await page.locator("video").count(), 1);
  await page.getByRole("button", { name: "Pause video", exact: true }).click();
  await page.waitForFunction(
    () =>
      JSON.parse(localStorage.getItem("mochi.library"))[0].position?.seconds >=
      16.8,
  );
  const saved = await page.evaluate(
    () => JSON.parse(localStorage.getItem("mochi.library"))[0].position,
  );
  assert.ok(
    saved.seconds >= 16.8 && saved.duration > 39,
    JSON.stringify(saved),
  );
  const cueStart = await page
    .locator("video")
    .evaluate((v) => v.textTracks[0].cues[0].startTime);
  assert.ok(cueStart >= 0 && cueStart < 1, String(cueStart));
  report.subtitleClipStart = cueStart;
  report.saved = saved;
  console.log("Saved:", JSON.stringify(saved));
  await page.getByRole("button", { name: "Audio", exact: true }).click();
  await mkdir("test-results", { recursive: true });
  await page.screenshot({
    path: "test-results/desktop-audio-options.png",
  });
  await page
    .getByLabel("Mochi video player", { exact: true })
    .screenshot({ path: "test-results/desktop-player-panel.png" });
  await page.reload();
  await page
    .getByRole("button", { name: "Stream in Mochi", exact: true })
    .click();
  await page.waitForFunction(
    () =>
      Number(document.querySelector(".player-seek")?.value) >= 16.8 &&
      !document.querySelector(".player-loading"),
  );
  await page.getByRole("button", { name: "Audio", exact: true }).click();
  assert.equal(
    await page
      .getByRole("radio", { name: /French/ })
      .getAttribute("aria-checked"),
    "true",
  );
  await page.getByRole("button", { name: "Close player options" }).click();
  let failNext = true;
  await page.route("**/api/native-media/play?**", (route) => {
    if (failNext) {
      failNext = false;
      return route.fulfill({
        status: 503,
        body: "Synthetic interrupted stream",
      });
    }
    return route.continue();
  });
  await page.getByRole("button", { name: "Audio", exact: true }).click();
  await page.getByRole("radio", { name: /English/ }).click();
  await page.locator(".player-error").waitFor();
  await page
    .getByRole("button", { name: "Retry playback", exact: true })
    .click();
  await page.waitForFunction(
    () =>
      Number(document.querySelector(".player-seek")?.value) >= 16.8 &&
      !document.querySelector(".player-loading") &&
      !document.querySelector(".player-error"),
  );
  report.recoveryAtSavedPosition = true;
  const malicious = await page.evaluate(() =>
    window.mochiDesktop
      .prepareMedia({ url: "http://127.0.0.1:1/", seconds: 0 })
      .then(
        () => false,
        () => true,
      ),
  );
  assert.equal(malicious, true);
  await page.getByRole("button", { name: /Back to/ }).click();
  assert.equal(await page.locator("video").count(), 0);
  report.checks = [
    "decoded PCM at 440Hz",
    "alternate-language PCM at 880Hz",
    "seek resumes intended playback",
    "one media element",
    "full-timeline checkpoint",
    "refresh restores position",
    "remembered audio language",
    "rapid seek cancellation",
    "subtitle timeline rebased after seek",
    "35-second pause recovery",
    "stream failure and fresh-ticket retry at saved position",
    "private URL rejection",
    "navigation teardown",
  ];
  await writeFile(
    "test-results/desktop-audio-report.json",
    JSON.stringify(report, null, 2) + "\n",
  );
  console.log(
    "PASS: real Electron → on-device torrent → H.264 copy / selected AC-3 to AAC → decoded audio, track switching, seeking, saved progress and refresh.",
  );
  console.log(JSON.stringify(report));
} catch (e) {
  if (app) {
    const page = await app.firstWindow();
    console.error("Failed state:", await page.locator("main").innerText());
    console.error(
      await page
        .locator("video")
        .evaluate((v) => ({
          time: v.currentTime,
          duration: v.duration,
          paused: v.paused,
          ready: v.readyState,
          error: v.error?.code,
          buffered: Array.from({ length: v.buffered.length }, (_, i) => [
            v.buffered.start(i),
            v.buffered.end(i),
          ]),
          seekable: Array.from({ length: v.seekable.length }, (_, i) => [
            v.seekable.start(i),
            v.seekable.end(i),
          ]),
        }))
        .catch(() => ({})),
    );
    await page.screenshot({
      path: "/workspace/desktop-audio-failed.png",
      fullPage: true,
    });
  }
  throw e;
} finally {
  await app?.close();
  await new Promise((r) => seeder.destroy(r));
  await rm(dataDir, { recursive: true, force: true });
}
