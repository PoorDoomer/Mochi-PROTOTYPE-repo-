import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";
import WebTorrent from "webtorrent";
import { createMediaService } from "../server/media/service.mjs";
import { torrentBridge } from "../server/native/torrent.mjs";
import {
  torrentRequest,
  selectFile,
  mediaInfo,
  vodPlaylist,
  directCompatible,
  renditionSize,
  segmentCount,
} from "../server/media/policy.mjs";
import { mediaRelay } from "../server/media-relay.mjs";

const key = "qa-placeholder-media-service-key-not-secret";
const hash = "a".repeat(40);
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function listen(service) {
  await new Promise((resolve) =>
    service.server.listen(0, "127.0.0.1", resolve),
  );
  const base = "http://127.0.0.1:" + service.server.address().port;
  return {
    base,
    async post(route, payload) {
      const r = await fetch(base + route, {
        method: "POST",
        headers: {
          Authorization: "Bearer " + key,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });
      return { status: r.status, data: await r.json() };
    },
  };
}
async function ready(post, data) {
  for (let i = 0; i < 150; i++) {
    const response = await post("/v1/session", {
      id: data.id,
      token: data.token,
      operation: "status",
    });
    if (
      response.data.state === "ready" ||
      response.data.state === "error" ||
      response.data.state === "choose-file"
    )
      return response.data;
    await pause(100);
  }
  throw Error("Session did not settle.");
}

test("media service policy preserves original file indices, finite timelines and browser compatibility", () => {
  const files = [
    { index: 0, name: "sample.mp4" },
    { index: 3, name: "episode.mkv" },
  ];
  assert.equal(selectFile(files, { fileIdx: 3 }), files[1]);
  assert.throws(() => selectFile(files, { fileIdx: 2 }));
  assert.equal(selectFile(files, {}), null);
  assert.equal(selectFile([files[0]], { filename: "episode.mkv" }), null);
  for (const value of [
    { infoHash: "../secret" },
    { infoHash: hash, fileIdx: -1 },
    { infoHash: hash, fileIdx: "3" },
  ])
    assert.throws(() => torrentRequest(value));
  assert.throws(() => mediaInfo({ format: { duration: "NaN" }, streams: [] }));
  assert.deepEqual(renditionSize({ width: 1920, height: 1080 }, 720), {
    width: 1280,
    height: 720,
  });
  assert.deepEqual(renditionSize({ width: 320, height: 241 }, 360), {
    width: 320,
    height: 240,
  });
  assert.equal(
    directCompatible(
      { name: "movie.mp4" },
      {
        video: { codec_name: "h264", pix_fmt: "yuv420p" },
        audio: [{ index: 1 }],
        audioCodecs: ["ac3"],
      },
    ),
    false,
  );
  const av1 = {
    video: { codec_name: "av1", pix_fmt: "yuv420p" },
    audio: [{ index: 1 }],
    audioCodecs: ["aac"],
    container: "mov,mp4,m4a,3gp,3g2,mj2",
  };
  assert.equal(
    directCompatible({ name: "movie.mp4" }, av1, ["mp4-av1-aac"]),
    true,
  );
  assert.equal(directCompatible({ name: "movie.mp4" }, av1), false);
  const playlist = vodPlaylist(10, (i) => "segment-" + i);
  assert.equal((playlist.match(/#EXTINF/g) || []).length, 3);
  assert.match(playlist, /#EXTINF:2.000000/);
  assert.match(playlist, /#EXT-X-DISCONTINUITY/);
  assert.equal(segmentCount(24.021), 6);
  assert.match(
    vodPlaylist(24.021, (i) => "segment-" + i),
    /#EXTINF:4.021000/,
  );
});

test("service API enforces server key, isolated capabilities, capacity and explicit file selection", async () => {
  let probes = 0,
    stops = 0;
  const service = createMediaService({
    key,
    maxSessions: 1,
    origins: ["https://mochi.test"],
    bridgeFactory: () => ({
      start: async () => ({
        token: "fixture",
        files: [
          { index: 0, name: "sample.mp4" },
          { index: 3, name: "episode.mkv" },
        ],
      }),
      input: () => ({}),
      stop: () => stops++,
    }),
    probe: async () => {
      probes++;
      return {
        duration: 12,
        video: {
          width: 1280,
          height: 720,
          codec_name: "h264",
          pix_fmt: "yuv420p",
        },
        audio: [],
        audioCodecs: [],
      };
    },
  });
  const { base, post } = await listen(service);
  try {
    assert.equal((await fetch(base + "/v1/status")).status, 401);
    const created = await post("/v1/sessions", { infoHash: hash });
    assert.equal(created.status, 201);
    const session = await ready(post, created.data);
    assert.equal(session.state, "choose-file");
    assert.equal(probes, 0);
    assert.equal((await post("/v1/sessions", { infoHash: hash })).status, 429);
    assert.equal(
      (
        await post("/v1/session", {
          ...session,
          operation: "status",
          token: "wrong",
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await post("/v1/session", {
          ...session,
          operation: "select",
          fileIdx: 2,
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await post("/v1/session", {
          ...session,
          operation: "select",
          fileIdx: 3,
        })
      ).status,
      200,
    );
    const selected = await ready(post, session);
    assert.equal(selected.selectedIndex, 3);
    assert.equal(probes, 1);
    assert.notEqual(
      new URL(selected.source).searchParams.get("token"),
      selected.token,
    );
    assert.equal(
      (
        await post("/v1/session", {
          id: selected.id,
          token: new URL(selected.source).searchParams.get("token"),
          operation: "delete",
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await fetch(
          selected.source.replace(
            new URL(selected.source).searchParams.get("token"),
            "wrong",
          ),
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await fetch(selected.source, {
          headers: { Origin: "https://attacker.test" },
        })
      ).status,
      403,
    );
    const manifest = await fetch(selected.source, {
      headers: { Origin: "https://mochi.test" },
    });
    assert.equal(
      manifest.headers.get("access-control-allow-origin"),
      "https://mochi.test",
    );
    assert.match(await manifest.text(), /720-none\.m3u8/);
    await post("/v1/session", { ...selected, operation: "delete" });
    assert.equal(service.stats().sessions, 0);
    assert.equal(stops, 1);
    const lease = { id: "b".repeat(48), token: "c".repeat(64) };
    assert.equal(
      (await post("/v1/session", { ...lease, operation: "delete" })).status,
      200,
    );
    assert.equal(
      (await post("/v1/sessions", { ...lease, infoHash: hash })).status,
      409,
    );
    assert.equal(service.stats().sessions, 0);
  } finally {
    await service.close();
  }
});

test("status waits wake on a real state change and deleting a lease cancels queued or active encoding", async () => {
  let resolveMetadata,
    resolveProbe,
    started = 0,
    cancelled = 0;
  const service = createMediaService({
    key,
    bridgeFactory: () => ({
      start: () => new Promise((resolve) => (resolveMetadata = resolve)),
      input: () => ({}),
      stop: () => {},
    }),
    probe: () => new Promise((resolve) => (resolveProbe = resolve)),
    encode: (_input, _info, { signal }) =>
      new Promise((resolve, reject) => {
        started++;
        signal.addEventListener(
          "abort",
          () => {
            cancelled++;
            reject(Error("cancelled"));
          },
          { once: true },
        );
      }),
  });
  const { post } = await listen(service);
  try {
    const created = (await post("/v1/sessions", { infoHash: hash, fileIdx: 0 }))
      .data;
    const metadata = post("/v1/session", {
      ...created,
      operation: "status",
      wait: true,
      state: "metadata",
    });
    resolveMetadata({
      token: "fixture",
      files: [{ index: 0, name: "movie.mkv", size: 100 }],
    });
    assert.equal((await metadata).data.state, "probing");
    const preparation = post("/v1/session", {
      ...created,
      operation: "status",
      wait: true,
      state: "probing",
    });
    resolveProbe({
      duration: 12,
      video: { width: 1280, height: 720 },
      audio: [],
      audioCodecs: [],
    });
    const ready = (await preparation).data;
    assert.equal(ready.state, "ready");
    const playlist = await (await fetch(ready.source)).text(),
      variant = playlist.split("\n").find((line) => line.startsWith("http"));
    const video = await (await fetch(variant)).text(),
      url = video.split("\n").find((line) => line.startsWith("http"));
    const request = fetch(url).catch(() => {});
    for (let i = 0; i < 100 && !started; i++) await pause(5);
    assert.equal(started, 1);
    await post("/v1/session", { ...ready, operation: "delete" });
    await request;
    assert.equal(cancelled, 1);
    assert.equal(service.stats().encoders, 0);
    assert.equal(service.stats().queued, 0);
  } finally {
    await service.close();
  }
});

test(
  "actual seeded MKV becomes on-demand HLS; concurrent requests share encoding and random seek skips earlier segments",
  { timeout: 60000 },
  async () => {
    const directory = await mkdtemp(
      path.join(os.tmpdir(), "mochi-service-test-"),
    );
    const file = path.join(directory, "episode.mkv");
    execFileSync("ffmpeg", [
      "-hide_banner",
      "-loglevel",
      "error",
      "-y",
      "-f",
      "lavfi",
      "-i",
      "testsrc2=size=1280x720:rate=30",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=440:sample_rate=48000",
      "-t",
      "12",
      "-c:v",
      "libx264",
      "-preset",
      "ultrafast",
      "-threads",
      "2",
      "-c:a",
      "aac",
      file,
    ]);
    const seed = new WebTorrent({
      dht: false,
      tracker: false,
      lsd: false,
      utp: false,
      natUpnp: false,
      natPmp: false,
    });
    const torrent = await new Promise((resolve, reject) => {
      seed.once("error", reject);
      seed.seed(file, { announce: [], pieceLength: 16384 }, resolve);
    });
    if (!seed.listening)
      await new Promise((resolve) => seed.once("listening", resolve));
    const service = createMediaService({
      key,
      bridgeFactory: () => {
        const bridge = torrentBridge({ workerProfile: "media-service" });
        return {
          ...bridge,
          start: (hash) => bridge.start(hash, "127.0.0.1:" + seed.torrentPort),
        };
      },
    });
    const { post } = await listen(service);
    try {
      const created = await post("/v1/sessions", {
        infoHash: torrent.infoHash,
        fileIdx: 0,
      });
      const session = await ready(post, created.data);
      assert.equal(session.state, "ready", session.message);
      assert.equal(session.audio.length, 1);
      assert.ok(session.duration >= 12 && session.duration < 12.2);
      const master = await (await fetch(session.source)).text();
      const variants = master
        .split("\n")
        .filter((line) => line.startsWith("http"));
      assert.equal(variants.length, 2);
      const playlist = await (await fetch(variants[0])).text();
      const segments = playlist
        .split("\n")
        .filter((line) => line.startsWith("http"));
      const requests = await Promise.all([
        fetch(segments[2]),
        fetch(segments[2]),
      ]);
      const bytes = await Promise.all(
        requests.map(async (response) => {
          assert.equal(response.status, 200);
          return Buffer.from(await response.arrayBuffer());
        }),
      );
      assert.deepEqual(bytes[0], bytes[1]);
      assert.equal(service.stats().encoded, 1);
      assert.equal(service.stats().deduplicated, 1);
      const ts = path.join(directory, "segment.ts");
      await writeFile(ts, bytes[0]);
      const probe = JSON.parse(
        execFileSync("ffprobe", [
          "-v",
          "error",
          "-show_entries",
          "format=duration:stream=codec_name,width,height",
          "-of",
          "json",
          ts,
        ]).toString(),
      );
      assert.ok(
        probe.streams.some((s) => s.codec_name === "h264" && s.height === 360),
      );
      assert.ok(probe.streams.some((s) => s.codec_name === "aac"));
      assert.ok(
        Number(probe.format.duration) > 3.8 &&
          Number(probe.format.duration) < 4.3,
      );
      const cached = await fetch(segments[2]);
      assert.equal(cached.status, 200);
      await cached.arrayBuffer();
      assert.equal(service.stats().encoded, 1);
      assert.ok((await fetch(segments[0])).ok);
      assert.equal(service.stats().encoded, 2);
      await post("/v1/session", { ...session, operation: "delete" });
      assert.equal(service.stats().sessions, 0);
      assert.equal(service.stats().encoders, 0);
    } finally {
      await service.close();
      await new Promise((resolve) => seed.destroy(resolve));
      await rm(directory, { recursive: true, force: true });
    }
  },
);

test("a new seek request waits for cancelled encoding cleanup instead of joining a doomed job", async () => {
  let started = 0,
    aborted = false,
    rejectOld;
  const service = createMediaService({
    key,
    bridgeFactory: () => ({
      start: async () => ({
        token: "fixture",
        files: [{ index: 0, name: "movie.mkv", size: 100 }],
      }),
      input: () => ({}),
      stop: () => {},
    }),
    probe: async () => ({
      duration: 12,
      video: { width: 1280, height: 720 },
      audio: [],
    }),
    encode: async (_input, _info, { signal, output }) => {
      if (++started === 1)
        return new Promise((resolve, reject) => {
          rejectOld = reject;
          signal.addEventListener(
            "abort",
            () => {
              aborted = true;
            },
            { once: true },
          );
        });
      await writeFile(output, new Uint8Array(188));
    },
  });
  const { post } = await listen(service);
  try {
    const created = (await post("/v1/sessions", { infoHash: hash, fileIdx: 0 }))
        .data,
      session = await ready(post, created);
    const master = await (await fetch(session.source)).text(),
      variant = master.split("\n").find((line) => line.startsWith("http"));
    const manifest = await (await fetch(variant)).text(),
      url = manifest.split("\n").find((line) => line.startsWith("http"));
    const controller = new AbortController(),
      first = fetch(url, { signal: controller.signal }).catch(() => {});
    for (let i = 0; i < 100 && !started; i++) await pause(5);
    controller.abort();
    await first;
    for (let i = 0; i < 100 && !aborted; i++) await pause(5);
    assert.equal(aborted, true);
    const second = fetch(url);
    await pause(10);
    rejectOld(Error("cancelled"));
    const response = await second;
    assert.equal(response.status, 200);
    await response.arrayBuffer();
    assert.equal(started, 2);
  } finally {
    rejectOld?.(Error("cleanup"));
    await service.close();
  }
});

test("media relay never exposes the control key and rejects arbitrary playback origins", async () => {
  const configRequest = new Request("https://mochi.test/api/playback-service");
  assert.deepEqual(await (await mediaRelay(configRequest, {})).json(), {
    configured: false,
    service: null,
  });
  const previous = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    assert.equal(url, "https://media.mochi.test/v1/sessions");
    assert.equal(options.headers.Authorization, "Bearer " + key);
    return new Response(
      JSON.stringify({ state: "ready", source: "https://evil.test/media.mp4" }),
    );
  };
  try {
    await assert.rejects(
      () =>
        mediaRelay(
          new Request("https://mochi.test/api/playback-service/session", {
            method: "POST",
            body: JSON.stringify({ operation: "create", infoHash: hash }),
          }),
          {
            MOCHI_MEDIA_SERVICE_URL: "https://media.mochi.test",
            MOCHI_MEDIA_SERVICE_KEY: key,
          },
        ),
      /invalid playback origin/,
    );
  } finally {
    globalThis.fetch = previous;
  }
});

test("media relay preserves bounded state waits instead of creating a busy status poll", async () => {
  const previous = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    assert.equal(url, "https://media.mochi.test/v1/session");
    const payload = JSON.parse(options.body);
    assert.equal(payload.operation, "status");
    assert.equal(payload.wait, true);
    assert.equal(payload.state, "probing");
    return new Response(JSON.stringify({ state: "ready" }));
  };
  try {
    const response = await mediaRelay(
      new Request("https://mochi.test/api/playback-service/session", {
        method: "POST",
        body: JSON.stringify({
          operation: "status",
          wait: true,
          state: "probing",
        }),
      }),
      {
        MOCHI_MEDIA_SERVICE_URL: "https://media.mochi.test",
        MOCHI_MEDIA_SERVICE_KEY: key,
      },
    );
    assert.equal(response.status, 200);
  } finally {
    globalThis.fetch = previous;
  }
});
