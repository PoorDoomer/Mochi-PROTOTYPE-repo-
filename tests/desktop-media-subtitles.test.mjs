import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { desktopMedia } from "../server/native/media.mjs";

function findTool(name) {
  for (const candidate of [
    name,
    `desktop/native/win/x64/ffmpeg/bin/${name}.exe`,
    `desktop/native/linux/x64/ffmpeg/bin/${name}`,
    `desktop/native/mac/arm64/ffmpeg/bin/${name}`,
  ]) {
    try {
      if (spawnSync(candidate, ["-version"], { stdio: "ignore" }).status === 0)
        return candidate;
    } catch {}
  }
  return "";
}

test("desktop media exposes embedded subtitle tracks and streams WebVTT extraction", async (t) => {
  const ffmpeg = findTool("ffmpeg");
  const ffprobe = findTool("ffprobe");
  if (!ffmpeg || !ffprobe) {
    t.skip("ffmpeg/ffprobe unavailable.");
    return;
  }
  const dir = await mkdtemp(path.join(tmpdir(), "mochi-sub-"));
  const fixture = path.join(dir, "subs.mkv");
  const subtitlePath = path.join(dir, "captions.srt");
  await writeFile(
    subtitlePath,
    "1\n00:00:00,200 --> 00:00:01,500\nHello embedded subtitle\n\n",
  );
  const created = spawnSync(
    ffmpeg,
    [
      "-hide_banner",
      "-loglevel",
      "error",
      "-y",
      "-f",
      "lavfi",
      "-i",
      "testsrc2=size=160x120:rate=10:duration=3",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=440:duration=3",
      "-i",
      subtitlePath,
      "-map",
      "0:v",
      "-map",
      "1:a",
      "-map",
      "2:s",
      "-c:v",
      "libx264",
      "-preset",
      "ultrafast",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "aac",
      "-c:s",
      "srt",
      "-metadata:s:a:0",
      "language=jpn",
      "-metadata:s:s:0",
      "language=eng",
      "-metadata:s:s:0",
      "title=English",
      "-f",
      "matroska",
      fixture,
    ],
    { stdio: "ignore" },
  );
  if (created.status !== 0) {
    await rm(dir, { recursive: true, force: true });
    t.skip("ffmpeg build cannot generate an MKV subtitle fixture.");
    return;
  }
  const bytes = await readFile(fixture);
  const server = http.createServer((req, res) => {
    const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range || "");
    const start = range ? Number(range[1]) : 0;
    const end = range?.[2]
      ? Math.min(Number(range[2]), bytes.length - 1)
      : bytes.length - 1;
    res.writeHead(range ? 206 : 200, {
      "Content-Type": "video/x-matroska",
      "Content-Length": end - start + 1,
      "Accept-Ranges": "bytes",
      ...(range
        ? { "Content-Range": `bytes ${start}-${end}/${bytes.length}` }
        : {}),
    });
    res.end(bytes.subarray(start, end + 1));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const media = desktopMedia({
    ffmpeg,
    ffprobe,
    resolveInput: () => ({
      url: `http://127.0.0.1:${server.address().port}`,
      headers: "x-mochi-native-token: test\r\n",
    }),
  });
  try {
    const prepared = await media.prepare({ url: "owned-torrent" });
    assert.ok(prepared.duration > 2);
    assert.ok(Array.isArray(prepared.chapters));
    assert.equal(prepared.subtitles.length, 1);
    assert.equal(prepared.subtitles[0].language, "eng");
    assert.equal(prepared.subtitles[0].title, "English");
    assert.equal(prepared.subtitles[0].codec, "subrip");
    const ticket = new URL(prepared.path, "http://127.0.0.1").searchParams.get("ticket");
    const subtitleUrl = `http://127.0.0.1:9/api/native-media/subtitle?ticket=${ticket}&index=${prepared.subtitles[0].id}`;
    const denied = await media.handle(
      new Request(subtitleUrl.replace(ticket, "wrong")),
    );
    assert.equal(denied.status, 403);
    const unknown = await media.handle(
      new Request(subtitleUrl.replace(`index=${prepared.subtitles[0].id}`, "index=999")),
    );
    assert.equal(unknown.status, 404);
    const response = await media.handle(new Request(subtitleUrl));
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type") || "", /text\/vtt/);
    const vtt = await response.text();
    assert.match(vtt, /^WEBVTT/);
    assert.match(vtt, /Hello embedded subtitle/);
  } finally {
    media.stop();
    await new Promise((resolve) => server.close(resolve));
    await rm(dir, { recursive: true, force: true });
  }
});
