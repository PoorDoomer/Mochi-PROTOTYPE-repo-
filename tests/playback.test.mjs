import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
async function loadTs(path) {
  const bundle = await build({
    entryPoints: [path],
    bundle: true,
    write: false,
    format: "esm",
  });
  return import(
    "data:text/javascript;base64," +
      Buffer.from(bundle.outputFiles[0].text).toString("base64")
  );
}
const {
  clampSeek,
  mayRetryNetwork,
  protocolFor,
  playbackProfile,
  PlaybackMetricsTracker,
} = await loadTs("src/core/playback.ts");
const { torrentioBrowserStreams } = await loadTs(
  "src/providers/torrentioTransport.ts",
);
const { PlaybackSession } = await loadTs("src/features/PlaybackSession.ts");
import { SourceHttpError, remote } from "../server/security.mjs";
import worker from "../server/index.mjs";

const ranges = (pairs) => ({
  length: pairs.length,
  start: (i) => pairs[i][0],
  end: (i) => pairs[i][1],
});
test("seeking clamps live windows, unavailable gaps and finite media without accepting NaN", () => {
  const video = {
    duration: Infinity,
    seekable: ranges([
      [10, 20],
      [30, 40],
    ]),
  };
  assert.equal(clampSeek(video, 15), 15);
  assert.equal(clampSeek(video, -10), 10);
  assert.equal(clampSeek(video, 100), 39.99);
  assert.equal(clampSeek(video, 24), 19.99);
  assert.equal(clampSeek(video, 28), 30);
  assert.equal(clampSeek(video, NaN), null);
  assert.equal(clampSeek({ duration: 10, seekable: ranges([]) }, 30), 9.99);
  assert.equal(clampSeek({ duration: NaN, seekable: ranges([]) }, 5), null);
});

test("known VOD seeks beyond its currently buffered range without weakening live-window clamping", () => {
  const video = { duration: 24, seekable: ranges([[0, 4]]) };
  assert.equal(clampSeek(video, 18, "vod"), 18);
  assert.ok(clampSeek(video, 18, "live") < 4);
  assert.equal(clampSeek(video, 100, "vod"), 23.99);
});
test("bounded recovery never retries authorization, missing media or an exhausted budget", () => {
  for (const status of [0, 408, 429, 500, 503]) {
    assert.equal(mayRetryNetwork(status, 0), true);
    assert.equal(mayRetryNetwork(status, 2), false);
  }
  for (const status of [400, 401, 403, 404])
    assert.equal(mayRetryNetwork(status, 0), false);
  assert.equal(protocolFor("https://video.test/a.mpd?secret=x"), "dash");
  assert.equal(
    protocolFor("blob:test", "application/vnd.apple.mpegurl"),
    "hls",
  );
  assert.equal(playbackProfile("data-saver").height, 360);
  assert.ok(
    playbackProfile("stable").forward > playbackProfile("auto").forward,
  );
});
test("QoE separates startup, seeks, hidden/paused time from actual rebuffering and bounds exports", () => {
  let now = 0;
  const tracker = new PlaybackMetricsTracker("hls", () => now);
  tracker.play();
  now = 100;
  tracker.waiting(false, false, false);
  assert.equal(tracker.snapshot().rebufferCount, 0);
  now = 200;
  tracker.frame(0);
  tracker.playing();
  now = 1200;
  tracker.waiting(false, false, false);
  now = 1500;
  tracker.playing();
  assert.equal(tracker.snapshot().rebufferMs, 300);
  now = 1600;
  tracker.seek(10);
  tracker.waiting(false, true, false);
  now = 1700;
  tracker.frame(10.35);
  assert.equal(tracker.snapshot().lastSeekMs, 100);
  assert.equal(tracker.awaitingSeekFrame, false);
  tracker.waiting(true, false, false);
  tracker.waiting(false, false, true);
  assert.equal(tracker.snapshot().rebufferCount, 1);
  tracker.event("https://secret.test/token");
  for (let i = 0; i < 80; i++) tracker.event("quality-preference");
  const snapshot = tracker.snapshot();
  assert.equal(snapshot.events.length, 64);
  assert.ok(!JSON.stringify(snapshot).includes("secret"));
  snapshot.events.length = 0;
  assert.equal(tracker.snapshot().events.length, 64);
});
test("upstream HTTP rejection is typed, without leaking the configured URL", async () => {
  const previous = globalThis.fetch;
  globalThis.fetch = async () => new Response("refused", { status: 403 });
  try {
    await assert.rejects(
      remote("https://addon.test/private-key/manifest.json"),
      (e) =>
        e instanceof SourceHttpError &&
        e.status === 403 &&
        !e.message.includes("private-key"),
    );
  } finally {
    globalThis.fetch = previous;
  }
});
test("public addon errors retain status and CORS for native-mobile clients without opening private APIs", async () => {
  const previous = globalThis.fetch;
  globalThis.fetch = async () => new Response("denied", { status: 403 });
  try {
    const response = await worker.fetch(
      new Request("https://mochi.test/api/addons/resource", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://localhost",
        },
        body: JSON.stringify({
          endpoint: "https://addon.test/private-key/manifest.json",
          resource: "stream",
          type: "movie",
          id: "tt123",
        }),
      }),
      {},
    );
    assert.equal(response.status, 400);
    assert.equal(response.headers.get("access-control-allow-origin"), "*");
    const result = await response.json();
    assert.equal(result.upstreamStatus, 403);
    assert.ok(!JSON.stringify(result).includes("private-key"));
    const privateResponse = await worker.fetch(
      new Request("https://mochi.test/api/admin", {
        headers: { Origin: "https://localhost" },
      }),
      {},
    );
    assert.equal(
      privateResponse.headers.get("access-control-allow-origin"),
      null,
    );
  } finally {
    globalThis.fetch = previous;
  }
});
test("public Torrentio browser transport preserves selected episode, isolates credentials and validates data", async () => {
  const previous = globalThis.fetch;
  const seen = [];
  globalThis.fetch = async (url, options) => {
    seen.push({ url, options });
    return new Response(
      JSON.stringify({
        streams: [{ name: "fixture", infoHash: "a".repeat(40), fileIdx: 3 }],
      }),
    );
  };
  try {
    const data = await torrentioBrowserStreams(
      "https://torrentio.strem.fun/sort=seeders/manifest.json",
      "series",
      "tt123:2:3",
    );
    assert.equal(data.streams[0].fileIdx, 3);
    assert.equal(
      seen[0].url,
      "https://torrentio.strem.fun/sort=seeders/stream/series/tt123%3A2%3A3.json",
    );
    assert.equal(seen[0].options.credentials, "omit");
    assert.equal(seen[0].options.redirect, "error");
    assert.equal(seen[0].options.referrerPolicy, "no-referrer");
    await assert.rejects(
      torrentioBrowserStreams(
        "https://evil.test/manifest.json",
        "series",
        "tt123",
      ),
    );
    assert.equal(seen.length, 1);
    globalThis.fetch = async () => new Response("denied", { status: 403 });
    await assert.rejects(
      torrentioBrowserStreams(
        "https://torrentio.strem.fun/manifest.json",
        "movie",
        "tt123",
      ),
      /both.*403/,
    );
    globalThis.fetch = async () => new Response("<html>challenge</html>");
    await assert.rejects(
      torrentioBrowserStreams(
        "https://torrentio.strem.fun/manifest.json",
        "movie",
        "tt123",
      ),
      /page instead/,
    );
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ streams: "bad" }));
    await assert.rejects(
      torrentioBrowserStreams(
        "https://torrentio.strem.fun/manifest.json",
        "movie",
        "tt123",
      ),
      /invalid stream data/,
    );
  } finally {
    globalThis.fetch = previous;
  }
});

test("captured media teardown preserves a checkpoint through an unready reset and ignores a disposed start", async () => {
  const oldWindow = globalThis.window,
    oldDocument = globalThis.document;
  globalThis.window = new EventTarget();
  globalThis.document = Object.assign(new EventTarget(), { hidden: false });
  class Video extends EventTarget {
    currentTime = 0;
    duration = 40;
    readyState = 0;
    paused = true;
    error = null;
    seeking = false;
    src = "";
    videoHeight = 0;
    buffered = ranges([]);
    seekable = ranges([]);
    pause() {
      this.paused = true;
      this.dispatchEvent(new Event("pause"));
    }
    load() {
      this.currentTime = 0;
      this.readyState = 0;
    }
    removeAttribute() {
      this.src = "";
    }
  }
  try {
    const video = new Video(),
      positions = [];
    const owner = new PlaybackSession(video, "https://video.test/old.mp4", {
      quality: "auto",
      resumeSeconds: 12,
      resumeDuration: 40,
      onState: () => {},
      onPosition: (s, d) => positions.push([s, d]),
      onError: () => {},
    });
    await owner.dispose();
    assert.deepEqual(positions, [[12, 40]]);
    video.src = "https://video.test/new.mp4";
    await owner.start();
    assert.equal(video.src, "https://video.test/new.mp4");
    video.dispatchEvent(new Event("loadedmetadata"));
    assert.equal(positions.length, 1);
  } finally {
    globalThis.window = oldWindow;
    globalThis.document = oldDocument;
  }
});

test("a native network restart retains explicit playing or paused intent with finite retries", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const oldWindow = globalThis.window,
    oldDocument = globalThis.document;
  globalThis.window = new EventTarget();
  globalThis.document = Object.assign(new EventTarget(), { hidden: false });
  class Video extends EventTarget {
    currentTime = 12;
    duration = 40;
    readyState = 2;
    paused = true;
    error = null;
    seeking = false;
    src = "";
    videoHeight = 0;
    playCalls = 0;
    buffered = ranges([]);
    seekable = ranges([[0, 40]]);
    canPlayType() {
      return "";
    }
    play() {
      this.playCalls++;
      this.paused = false;
      this.dispatchEvent(new Event("play"));
      this.dispatchEvent(new Event("playing"));
      return Promise.resolve();
    }
    pause() {
      this.paused = true;
      this.dispatchEvent(new Event("pause"));
    }
    load() {
      this.pause();
      this.currentTime = 0;
      this.readyState = 0;
      this.error = null;
    }
    removeAttribute() {
      this.src = "";
    }
  }
  try {
    for (const explicitlyPause of [false, true]) {
      const video = new Video();
      const owner = new PlaybackSession(video, "https://video.test/a.mp4", {
        quality: "auto",
        resumeSeconds: 12,
        resumeDuration: 40,
        onState: () => {},
        onPosition: () => {},
        onError: () => {},
      });
      await owner.start();
      await owner.play();
      video.error = { code: 2 };
      video.dispatchEvent(new Event("error"));
      if (explicitlyPause) owner.pause();
      t.mock.timers.tick(500);
      video.readyState = 1;
      video.dispatchEvent(new Event("loadedmetadata"));
      video.readyState = 2;
      video.dispatchEvent(new Event("loadeddata"));
      video.readyState = 3;
      video.dispatchEvent(new Event("canplay"));
      assert.equal(video.currentTime, 12);
      assert.equal(video.playCalls, explicitlyPause ? 1 : 2);
      await owner.dispose();
    }
  } finally {
    globalThis.window = oldWindow;
    globalThis.document = oldDocument;
    t.mock.timers.reset();
  }
});

test("terminal native failure cancels media work, preserves its last checkpoint and rejects late readiness events", async () => {
  const oldWindow = globalThis.window,
    oldDocument = globalThis.document;
  globalThis.window = new EventTarget();
  globalThis.document = Object.assign(new EventTarget(), { hidden: false });
  class Video extends EventTarget {
    currentTime = 13;
    duration = 40;
    readyState = 2;
    paused = false;
    error = { code: 4 };
    seeking = false;
    src = "https://video.test/a.mp4";
    videoHeight = 0;
    buffered = ranges([]);
    seekable = ranges([[0, 40]]);
    pause() {
      this.paused = true;
      this.dispatchEvent(new Event("pause"));
    }
    load() {
      this.readyState = 0;
      this.currentTime = 0;
    }
    removeAttribute() {
      this.src = "";
    }
  }
  try {
    const video = new Video(),
      positions = [];
    const owner = new PlaybackSession(video, video.src, {
      quality: "auto",
      onState: () => {},
      onPosition: (seconds, duration) => positions.push([seconds, duration]),
      onError: () => {},
    });
    video.dispatchEvent(new Event("loadeddata"));
    video.dispatchEvent(new Event("error"));
    assert.equal(owner.state.phase, "error");
    assert.equal(video.src, "");
    assert.equal(video.paused, true);
    assert.deepEqual(positions[0], [13, 40]);
    video.dispatchEvent(new Event("loadeddata"));
    video.dispatchEvent(new Event("canplay"));
    video.dispatchEvent(new Event("seeked"));
    assert.equal(owner.state.phase, "error");
    await owner.dispose();
    assert.deepEqual(positions.at(-1), [13, 40]);
  } finally {
    globalThis.window = oldWindow;
    globalThis.document = oldDocument;
  }
});

test("obsolete metadata and queued play events cannot consume resume or reverse an explicit pause", async () => {
  const oldWindow = globalThis.window,
    oldDocument = globalThis.document;
  globalThis.window = new EventTarget();
  globalThis.document = Object.assign(new EventTarget(), { hidden: false });
  class Video extends EventTarget {
    currentTime = 0;
    duration = 40;
    readyState = 0;
    paused = true;
    error = null;
    seeking = false;
    src = "";
    videoHeight = 0;
    buffered = ranges([]);
    seekable = ranges([[0, 40]]);
    pause() {
      this.paused = true;
      this.dispatchEvent(new Event("pause"));
    }
    load() {
      this.readyState = 0;
      this.currentTime = 0;
    }
    removeAttribute() {
      this.src = "";
    }
  }
  try {
    const video = new Video(),
      positions = [],
      owner = new PlaybackSession(video, "https://video.test/a.mp4", {
        quality: "auto",
        resumeSeconds: 12,
        resumeDuration: 40,
        onState: () => {},
        onPosition: (seconds, duration) => positions.push([seconds, duration]),
        onError: () => {},
      });
    video.dispatchEvent(new Event("loadedmetadata"));
    assert.equal(video.currentTime, 0);
    video.readyState = 1;
    video.dispatchEvent(new Event("loadedmetadata"));
    assert.equal(video.currentTime, 12);
    owner.pause();
    video.dispatchEvent(new Event("play"));
    video.dispatchEvent(new Event("playing"));
    assert.equal(owner.intendedPlaying, false);
    assert.equal(owner.state.intendedPlaying, false);
    owner.seek(24);
    assert.deepEqual(positions.at(-1), [24, 40]);
    video.currentTime = 26;
    video.seeking = true;
    video.dispatchEvent(new Event("seeking"));
    assert.deepEqual(positions.at(-1), [26, 40]);
    video.load();
    await owner.dispose();
    assert.deepEqual(positions.at(-1), [26, 40]);
  } finally {
    globalThis.window = oldWindow;
    globalThis.document = oldDocument;
  }
});
