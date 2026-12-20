import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { spawn, execFileSync, spawnSync } from "node:child_process";
import { desktopMedia } from "../server/native/media.mjs";

import { tmpdir } from "node:os";
import { join } from "node:path";
const mediaFixture = "tests/fixtures/player-generated/audio-ac3.mkv";

async function sourceServer(bytes = null) {
  bytes ??= await readFile(mediaFixture);
  const server = http.createServer((req, res) => {
    const r = /bytes=(\d+)-(\d*)/.exec(req.headers.range || "");
    const start = r ? Number(r[1]) : 0,
      end = r?.[2]
        ? Math.min(Number(r[2]), bytes.length - 1)
        : bytes.length - 1;
    res.writeHead(r ? 206 : 200, {
      "Content-Type": "video/x-matroska",
      "Content-Length": end - start + 1,
      "Accept-Ranges": "bytes",
      ...(r
        ? { "Content-Range": `bytes ${start}-${end}/${bytes.length}` }
        : {}),
    });
    res.end(bytes.subarray(start, end + 1));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((r) => server.close(r)),
  };
}
function findMediaTool(name) {
  const ext = process.platform === "win32" ? ".exe" : "";
  return [
    name,
    `desktop/native/win/x64/ffmpeg/bin/${name}.exe`,
    `desktop/native/linux/x64/ffmpeg/bin/${name}`,
    `desktop/native/mac/arm64/ffmpeg/bin/${name}`,
    `desktop/native/mac/x64/ffmpeg/bin/${name}`,
  ].find((candidate) => {
    try {
      return spawnSync(candidate, ["-version"], { stdio: "ignore" }).status === 0;
    } catch {
      return false;
    }
  });
}

async function decode(bytes, ffmpeg = findMediaTool("ffmpeg") || "ffmpeg") {
  const p = spawn(
    ffmpeg,
    [
      "-v",
      "error",
      "-i",
      "pipe:0",
      "-map",
      "0:a:0",
      "-t",
      "1",
      "-ac",
      "1",
      "-ar",
      "8000",
      "-f",
      "f32le",
      "pipe:1",
    ],
    { stdio: ["pipe", "pipe", "ignore"] },
  );
  const chunks = [];
  p.stdout.on("data", (c) => chunks.push(c));
  p.stdin.on("error", () => {});
  p.stdin.end(bytes);
  await new Promise((r, j) => {
    p.on("error", j);
    p.on("close", (c) => (c === 0 ? r() : j(Error("decode failed"))));
  });
  const data = Buffer.concat(chunks);
  let energy = 0,
    crossings = 0,
    previous = 0;
  for (let i = 0; i + 4 <= data.length; i += 4) {
    const v = data.readFloatLE(i);
    energy += v * v;
    if (v >= 0 && previous < 0) crossings++;
    previous = v;
  }
  return {
    rms: Math.sqrt(energy / (data.length / 4)),
    frequency: crossings / (data.length / 4 / 8000),
  };
}

test("desktop converts real AC-3 tracks to audible AAC, selects languages and seeks at a keyframe", async (t) => {
  try {
    await readFile("tests/fixtures/player-generated/audio-ac3.mkv");
  } catch {
    t.skip("Generate original player fixtures first.");
    return;
  }
  const ffmpeg = findMediaTool("ffmpeg");
  const ffprobe = findMediaTool("ffprobe");
  if (!ffmpeg || !ffprobe) {
    t.skip("ffmpeg/ffprobe unavailable.");
    return;
  }
  const server = await sourceServer();
  const media = desktopMedia({
    ffmpeg,
    ffprobe,
    resolveInput: (url) => {
      assert.equal(url, "owned-torrent");
      return { url: server.url, headers: "x-mochi-native-token: test\r\n" };
    },
  });
  try {
    const first = await media.prepare({ url: "owned-torrent" });
    assert.deepEqual(
      first.audio.map((t) => t.language),
      ["eng", "fra"],
    );
    assert.equal(first.converted, true);
    assert.equal(first.videoCodec, "h264");
    assert.ok(first.duration >= 39);
    const denied = await media.handle(
      new Request(server.url + first.path, {
        headers: { origin: "https://untrusted.example" },
      }),
    );
    assert.equal(denied.status, 403);
    const response = await media.handle(new Request(server.url + first.path));
    assert.equal(response.headers.get("content-type"), "video/mp4");
    const audio = await decode(Buffer.from(await response.arrayBuffer()));
    assert.ok(audio.rms > 0.02, JSON.stringify(audio));
    assert.ok(Math.abs(audio.frequency - 440) < 10, JSON.stringify(audio));
    const second = await media.prepare({
      url: "owned-torrent",
      audioId: first.audio[1].id,
      seconds: 17,
    });
    assert.ok(
      second.offset >= 14 && second.offset <= 18,
      JSON.stringify(second),
    );
    assert.equal(second.audioId, first.audio[1].id);
    assert.equal(
      (await media.handle(new Request(server.url + first.path))).status,
      403,
    );
    const next = await media.handle(new Request(server.url + second.path));
    const alternate = await decode(Buffer.from(await next.arrayBuffer()));
    assert.ok(alternate.rms > 0.02);
    assert.ok(
      Math.abs(alternate.frequency - 880) < 15,
      JSON.stringify(alternate),
    );
    await assert.rejects(
      media.prepare({ url: "owned-torrent", audioId: 999 }),
      /Unknown audio/,
    );
    await assert.rejects(
      media.prepare({ url: "owned-torrent", seconds: Infinity }),
      /Invalid playback/,
    );
    assert.equal(
      (await media.handle(new Request(server.url + second.path))).status,
      403,
    );
  } finally {
    media.stop();
    await server.close();
  }
});

test("superseded media preparation cannot resurrect its capability", async (t) => {
  try {
    await readFile("tests/fixtures/player-generated/audio-ac3.mkv");
  } catch {
    t.skip("Generate fixtures first.");
    return;
  }
  const ffmpeg = findMediaTool("ffmpeg");
  const ffprobe = findMediaTool("ffprobe");
  if (!ffmpeg || !ffprobe) {
    t.skip("ffmpeg/ffprobe unavailable.");
    return;
  }
  const server = await sourceServer();
  const media = desktopMedia({
    ffmpeg,
    ffprobe,
    resolveInput: () => ({ url: server.url, headers: "" }),
  });
  try {
    const old = media.prepare({ url: "first" });
    media.stop();
    await assert.rejects(old, /cancelled|superseded/);
    assert.equal(
      (
        await media.handle(
          new Request(server.url + "/api/native-media/play?ticket=anything"),
        )
      ).status,
      403,
    );
  } finally {
    media.stop();
    await server.close();
  }
});

test("media inspection retries a cold swarm's first range read", async (t) => {
  const ffprobe = [
    "ffprobe",
    "desktop/native/win/x64/ffmpeg/bin/ffprobe.exe",
    "desktop/native/linux/x64/ffmpeg/bin/ffprobe",
    "desktop/native/mac/arm64/ffmpeg/bin/ffprobe",
  ].find((candidate) => {
    try {
      return spawnSync(candidate, ["-version"], { stdio: "ignore" }).status === 0;
    } catch {
      return false;
    }
  });
  if (!ffprobe) {
    t.skip("ffprobe unavailable.");
    return;
  }
  let bytes;
  try {
    bytes = await readFile("tests/fixtures/player-generated/audio-ac3.mkv");
  } catch {
    t.skip("Generate fixtures first.");
    return;
  }
  let failures = 1;
  const server = http.createServer((req, res) => {
    if (failures > 0) {
      failures--;
      res.writeHead(503, { "Content-Type": "text/plain" });
      res.end("torrent peers did not supply the selected file");
      return;
    }
    const r = /bytes=(\d+)-(\d*)/.exec(req.headers.range || "");
    const start = r ? Number(r[1]) : 0,
      end = r?.[2]
        ? Math.min(Number(r[2]), bytes.length - 1)
        : bytes.length - 1;
    res.writeHead(r ? 206 : 200, {
      "Content-Type": "video/x-matroska",
      "Content-Length": end - start + 1,
      "Accept-Ranges": "bytes",
      ...(r
        ? { "Content-Range": `bytes ${start}-${end}/${bytes.length}` }
        : {}),
    });
    res.end(bytes.subarray(start, end + 1));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const media = desktopMedia({
    ffmpeg: "ffmpeg",
    ffprobe,
    resolveInput: () => ({
      url: `http://127.0.0.1:${server.address().port}`,
      headers: "x-mochi-native-token: test\r\n",
    }),
  });
  try {
    const info = await media.prepare({ url: "owned-torrent" });
    assert.equal(info.videoCodec, "h264");
    assert.deepEqual(
      info.audio.map((track) => track.language),
      ["eng", "fra"],
    );
    assert.equal(failures, 0);
  } finally {
    media.stop();
    await new Promise((r) => server.close(r));
  }
});

test("source codec descriptors preserve actual AVC/HEVC/AV1 profiles and reject guessed configurations", async () => {
  const { codecIdentity } = await import("../server/native/codecs.mjs");
  assert.equal(
    codecIdentity({
      codec_name: "h264",
      extradata: "00000000: 0164 0028 ffe1 0000                      .d.(....",
    }),
    "avc1.640028",
  );
  assert.equal(
    codecIdentity({
      codec_name: "hevc",
      extradata:
        "00000000: 0102 2000 0000 b000 0000 0000 9900 0000  .. .............",
    }),
    "hvc1.2.4.L153.B0",
  );
  assert.equal(
    codecIdentity({
      codec_name: "av1",
      extradata: "00000000: 8108 0000                                ....",
    }),
    "av01.0.08M.08",
  );
  assert.throws(
    () => codecIdentity({ codec_name: "h264", extradata: "" }),
    /configuration/,
  );
});

test("desktop inspects MKV audio and video without dumping a large font attachment", async (t) => {
  try {
    await readFile(mediaFixture);
  } catch {
    t.skip("Generate original player fixtures first.");
    return;
  }
  const ffmpeg = findMediaTool("ffmpeg");
  const ffprobe = findMediaTool("ffprobe");
  if (!ffmpeg || !ffprobe) {
    t.skip("ffmpeg/ffprobe unavailable.");
    return;
  }
  const dir = await mkdtemp(join(tmpdir(), "mochi-media-font-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const font = join(dir, "fixture.ttf");
  // FFprobe only inspects attachment bytes. An opaque dummy blob is enough.
  await writeFile(font, Buffer.alloc(220000, 1));
  const file = join(dir, "attached.mkv");
  execFileSync(ffmpeg, [
    "-v",
    "error",
    "-i",
    mediaFixture,
    "-map",
    "0",
    "-c",
    "copy",
    "-attach",
    font,
    "-metadata:s:t",
    "mimetype=application/x-truetype-font",
    file,
  ]);
  const server = await sourceServer(await readFile(file));
  t.after(() => server.close());
  const desktop = desktopMedia({
    ffmpeg,
    ffprobe,
    resolveInput: () => ({
      url: server.url,
      headers: "x-mochi-native-token: test\r\n",
    }),
  });
  t.after(() => desktop.stop());
  const info = await desktop.prepare({ url: "fixture" });
  assert.equal(info.videoCodec, "h264");
  assert.deepEqual(
    info.audio.map((track) => track.language),
    ["eng", "fra"],
  );
});
