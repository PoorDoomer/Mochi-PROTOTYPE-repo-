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
const { PlaybackSession } = await loadTs("src/features/PlaybackSession.ts");

const ranges = (pairs) => ({
  length: pairs.length,
  start: (i) => pairs[i][0],
  end: (i) => pairs[i][1],
});
// Counts listeners on real EventTargets so a missing remover is visible.
function counted(target) {
  let live = 0;
  const add = target.addEventListener.bind(target);
  const remove = target.removeEventListener.bind(target);
  target.addEventListener = (...args) => {
    live++;
    return add(...args);
  };
  target.removeEventListener = (...args) => {
    live--;
    return remove(...args);
  };
  return { live: () => live };
}

test("four simulated hours of playback with stalls, seeks, audio/quality/source switches keep listeners, timers and checkpoints bounded", { timeout: 60000 }, async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const oldWindow = globalThis.window,
    oldDocument = globalThis.document;
  const windowTarget = new EventTarget(),
    documentTarget = Object.assign(new EventTarget(), { hidden: false });
  const windowListeners = counted(windowTarget),
    documentListeners = counted(documentTarget);
  globalThis.window = windowTarget;
  globalThis.document = documentTarget;
  let pendingTimers = 0,
    peakTimers = 0;
  const realSet = globalThis.setTimeout,
    realClear = globalThis.clearTimeout;
  globalThis.setTimeout = (...args) => {
    pendingTimers++;
    peakTimers = Math.max(peakTimers, pendingTimers);
    return realSet(...args);
  };
  globalThis.clearTimeout = (id) => {
    if (id !== undefined) pendingTimers--;
    return realClear(id);
  };
  const objectUrls = { created: 0, revoked: 0 };
  const createUrl = URL.createObjectURL,
    revokeUrl = URL.revokeObjectURL;
  URL.createObjectURL = (...args) => {
    objectUrls.created++;
    return createUrl.apply(URL, args);
  };
  URL.revokeObjectURL = (...args) => {
    objectUrls.revoked++;
    return revokeUrl.apply(URL, args);
  };
  const DURATION = 3600,
    HOURS = 4,
    ticks = (HOURS * 3600) / 5;
  class Video extends EventTarget {
    currentTime = 0;
    duration = DURATION;
    readyState = 3;
    paused = true;
    error = null;
    seeking = false;
    src = "";
    videoHeight = 1080;
    buffered = ranges([[0, DURATION]]);
    seekable = ranges([[0, DURATION]]);
    audioTracks = Object.assign(new EventTarget(), {
      0: { label: "English", language: "en", enabled: true },
      1: { label: "French", language: "fr", enabled: false },
      length: 2,
    });
    play() {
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
      this.currentTime = 0;
      this.readyState = 0;
      this.audioTracks[0].enabled = true;
      this.audioTracks[1].enabled = false;
    }
    removeAttribute() {
      this.src = "";
    }
  }
  try {
    const video = new Video();
    const videoListeners = counted(video),
      trackListeners = counted(video.audioTracks);
    let seconds = 0,
      sources = 0,
      saves = 0,
      lastPosition = null;
    const open = async (resume) => {
      const session = new PlaybackSession(
        video,
        "https://video.test/source-" + ++sources + ".mp4",
        {
          quality: "auto",
          timeline: "vod",
          ...(resume
            ? { resumeSeconds: resume[0], resumeDuration: resume[1] }
            : {}),
          onState: () => {},
          onPosition: (s, d) => {
            saves++;
            lastPosition = [s, d];
          },
          onError: () => {},
        },
      );
      await session.start();
      video.readyState = 1;
      video.dispatchEvent(new Event("loadedmetadata"));
      if (resume) assert.equal(video.currentTime, resume[0]);
      video.readyState = 3;
      await session.play();
      return session;
    };
    let owner = await open(null);
    const qualities = ["auto", "720p", "data-saver", "stable", "1080p"];
    const heapBefore = process.memoryUsage().heapUsed;
    for (let tick = 1; tick <= ticks; tick++) {
      seconds = Math.min(DURATION - 5, seconds + 5);
      video.currentTime = seconds;
      video.dispatchEvent(new Event("timeupdate"));
      if (tick % 37 === 0) {
        video.readyState = 2;
        video.dispatchEvent(new Event("waiting"));
        video.readyState = 3;
        video.dispatchEvent(new Event("playing"));
      }
      if (tick % 53 === 0) {
        seconds = (seconds + 300) % (DURATION - 60);
        video.seeking = true;
        video.currentTime = seconds;
        video.dispatchEvent(new Event("seeking"));
        video.seeking = false;
        video.dispatchEvent(new Event("seeked"));
      }
      if (tick % 61 === 0)
        owner.applyQuality(qualities[(tick / 61) % qualities.length | 0]);
      if (tick % 29 === 0) {
        owner.selectAudio(tick % 2);
        video.audioTracks.dispatchEvent(new Event("change"));
        assert.equal(
          video.audioTracks[tick % 2].enabled,
          true,
          "selected audio track stays enabled",
        );
      }
      if (tick % 600 === 0) {
        assert.deepEqual(lastPosition, [seconds, DURATION]);
        await owner.dispose();
        assert.equal(videoListeners.live(), 0, "video listeners released");
        assert.equal(trackListeners.live(), 0, "audio track listeners released");
        assert.equal(windowListeners.live(), 0, "window listeners released");
        assert.equal(documentListeners.live(), 0, "document listeners released");
        assert.equal(pendingTimers, 0, "no timer outlived the session");
        owner = await open(lastPosition);
      }
    }
    video.currentTime = seconds;
    video.readyState = 3;
    video.dispatchEvent(new Event("seeked"));
    assert.deepEqual(lastPosition, [seconds, DURATION]);
    await owner.dispose();
    assert.deepEqual(lastPosition, [seconds, DURATION]);
    assert.equal(videoListeners.live(), 0);
    assert.equal(trackListeners.live(), 0);
    assert.equal(windowListeners.live(), 0);
    assert.equal(documentListeners.live(), 0);
    assert.equal(pendingTimers, 0);
    assert.ok(peakTimers <= 4, "only watchdog/recovery timers may be armed");
    assert.equal(objectUrls.created, objectUrls.revoked, "no retained object URLs");
    assert.equal(objectUrls.created, 0, "playback sessions create no object URLs");
    assert.ok(saves > 600, "checkpoints were written through the session");
    assert.ok(
      process.memoryUsage().heapUsed - heapBefore < 64 * 1024 * 1024,
      "heap growth stayed bounded",
    );
    assert.ok(owner.metrics.snapshot().events.length <= 64);
  } finally {
    globalThis.setTimeout = realSet;
    globalThis.clearTimeout = realClear;
    URL.createObjectURL = createUrl;
    URL.revokeObjectURL = revokeUrl;
    globalThis.window = oldWindow;
    globalThis.document = oldDocument;
    t.mock.timers.reset();
  }
});
