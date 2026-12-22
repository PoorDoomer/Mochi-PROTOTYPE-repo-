import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parseRelease,
  releaseFingerprint,
  releaseMatchScore,
  pickBestRelease,
  createPlaybackMachine,
  transitionPlayback,
  canRecover,
  networkRetryDelay,
  playbackProfile,
  playbackRatio,
  mayRetryNetwork,
  nextQueueItem,
} from "../packages/player-core/src/index.ts";

test("release parser extracts resolution, codec, HDR, audio, group, size and badges", () => {
  const info = parseRelease({
    name: "Torrentio\n1080p",
    title:
      "[SubsPlease] Jujutsu Kaisen - 12 (1080p) [HEVC 10bit][Dual Audio].mkv\n👤 201 💾 262.85 MB",
    infoHash: "a".repeat(40),
    behaviorHints: {
      filename:
        "[SubsPlease] Jujutsu Kaisen - 12 (1080p) [HEVC 10bit][Dual Audio].mkv",
    },
  });
  assert.equal(info.resolution, 1080);
  assert.equal(info.resolutionLabel, "1080p");
  assert.equal(info.codec, "hevc");
  assert.equal(info.codecLabel, "HEVC");
  assert.equal(info.tenBit, true);
  assert.equal(info.dualAudio, true);
  assert.equal(info.releaseGroup, "SubsPlease");
  assert.equal(info.peers, 201);
  assert.equal(info.sizeLabel, "262.85 MB");
  assert.equal(info.sizeBytes, Math.round(262.85 * 1024 * 1024));
  assert.equal(info.tier, "torrent");
  assert.equal(info.source, "");
  assert.ok(info.badges.includes("1080p"));
  assert.ok(info.badges.includes("HEVC 10-bit"));
  assert.ok(info.badges.includes("Dual Audio"));
  assert.ok(info.badges.includes("SubsPlease"));
  assert.ok(info.badges.includes("Torrent"));
});

test("release parser handles 4K HDR, Dolby Vision, Atmos, TRUEHD and direct links", () => {
  const info = parseRelease({
    name: "Direct 4K",
    title:
      "Movie 2025 2160p REMUX Dolby Vision HDR10+ HEVC 10bit TRUEHD 7.1 Atmos WEB-DL",
    url: "https://cdn.example/movie.mkv",
  });
  assert.equal(info.resolution, 2160);
  assert.equal(info.hdr, "dv");
  assert.equal(info.codec, "hevc");
  assert.equal(info.tenBit, true);
  assert.equal(info.audio, "TRUEHD");
  assert.equal(info.audioCodec, "truehd");
  assert.equal(info.channels, 8);
  assert.equal(info.atmos, true);
  assert.equal(info.source, "remux");
  assert.equal(info.direct, true);
  assert.equal(info.tier, "direct");
  assert.ok(info.badges.includes("4K"));
  assert.ok(info.badges.includes("Dolby Vision"));
  assert.ok(info.badges.includes("Direct"));
});

test("release parser stays conservative for plain x264 and unknown streams", () => {
  const h264 = parseRelease({
    name: "Apex 1080p",
    title: "Movie 1080p BluRay x264 DDP5.1",
    url: "https://x.test/a.mp4",
  });
  assert.equal(h264.codec, "h264");
  assert.equal(h264.tenBit, false);
  assert.equal(h264.source, "bluray");
  assert.equal(h264.audio, "DDP");
  assert.equal(h264.channels, 6);
  const empty = parseRelease({});
  assert.equal(empty.resolution, 0);
  assert.equal(empty.codec, "");
  assert.equal(empty.releaseGroup, "");
  assert.equal(empty.tier, "external");
  assert.equal(empty.peers, 0);
});

test("release fingerprint matches the same release group and quality for next-episode continuity", () => {
  const preferred = parseRelease({
    name: "[SubsPlease] Show - 01 (1080p) [HEVC 10bit].mkv",
    infoHash: "1".repeat(40),
  });
  const same = parseRelease({
    name: "[SubsPlease] Show - 02 (1080p) [HEVC 10bit].mkv",
    infoHash: "2".repeat(40),
  });
  const other = parseRelease({
    name: "[Erai-raws] Show - 02 (720p) [AAC].mkv",
    infoHash: "3".repeat(40),
  });
  assert.equal(
    releaseFingerprint(preferred),
    "subsplease|1080|hevc|||single",
  );
  assert.equal(releaseFingerprint(preferred), releaseFingerprint(same));
  assert.equal(releaseMatchScore(same, preferred), 100);
  assert.ok(releaseMatchScore(other, preferred) < 40);
  assert.equal(releaseMatchScore(same, ""), 0);
  assert.equal(
    pickBestRelease([other, same], {
      preferredFingerprint: releaseFingerprint(preferred),
    }),
    same,
  );
});

test("playback state machine models intent, seeking, recovery budget and safe checkpoints", () => {
  let state = createPlaybackMachine();
  state = transitionPlayback(state, { type: "load", at: 10 });
  assert.equal(state.phase, "loading");
  state = transitionPlayback(state, { type: "play" });
  assert.equal(state.intendedPlaying, true);
  state = transitionPlayback(state, { type: "playing", at: 120 });
  assert.equal(state.phase, "playing");
  assert.equal(state.firstFrameAt, 120);
  state = transitionPlayback(state, { type: "time", time: 12.5, duration: 100, readyState: 3 });
  assert.equal(state.checkpoint.seconds, 12.5);
  assert.equal(playbackRatio(state), 0.125);
  state = transitionPlayback(state, { type: "seeking", time: 40 });
  assert.equal(state.phase, "seeking");
  assert.equal(state.seeks, 1);
  state = transitionPlayback(state, { type: "waiting", seeking: true });
  assert.equal(state.phase, "seeking");
  state = transitionPlayback(state, { type: "seeked", time: 40 });
  assert.equal(state.phase, "playing");
  state = transitionPlayback(state, { type: "waiting", seeking: false });
  assert.equal(state.phase, "buffering");
  state = transitionPlayback(state, { type: "error", message: "boom" });
  assert.equal(state.phase, "error");
  state = transitionPlayback(state, { type: "recover", delayMs: 500 });
  assert.equal(state.phase, "recovering");
  assert.equal(state.retries, 1);
  assert.equal(canRecover(state, 503), true);
  assert.equal(canRecover(state, 403), false);
  assert.equal(networkRetryDelay(0), 500);
  assert.equal(networkRetryDelay(1), 1500);
  state = transitionPlayback(state, { type: "retry" });
  assert.equal(state.phase, "loading");
  assert.equal(state.retries, 0);
  state = transitionPlayback(state, { type: "time", time: 100, duration: 100 });
  state = transitionPlayback(state, { type: "ended", duration: 100 });
  assert.equal(state.phase, "ended");
  assert.equal(state.ended, true);
  assert.equal(state.checkpoint.seconds, 100);
  assert.equal(mayRetryNetwork(429, 0), true);
  assert.equal(mayRetryNetwork(429, 2), false);
  assert.equal(playbackProfile("data-saver").height, 360);
  assert.ok(playbackProfile("stable").forward > playbackProfile("auto").forward);
});

test("playback queue advances episodes deterministically without mutating input", () => {
  const queue = [
    { id: "ep1", title: "One" },
    { id: "ep2", title: "Two" },
  ];
  assert.equal(nextQueueItem(queue, "ep1")?.id, "ep2");
  assert.equal(nextQueueItem(queue, "ep2"), null);
  assert.equal(nextQueueItem(queue, "ep2", { wrap: true })?.id, "ep1");
  assert.equal(nextQueueItem(queue, "missing")?.id, "ep1");
  assert.equal(nextQueueItem([], null), null);
  assert.deepEqual(queue.map((item) => item.id), ["ep1", "ep2"]);
});
