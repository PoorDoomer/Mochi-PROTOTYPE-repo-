import { spawn } from "node:child_process";
import { mkdir, writeFile, readFile } from "node:fs/promises";
import path from "node:path";
const root = path.resolve("tests/fixtures/player-generated");
await mkdir(root, { recursive: true });
async function run(args) {
  await new Promise((resolve, reject) => {
    const child = spawn(
      "ffmpeg",
      ["-hide_banner", "-loglevel", "error", "-y", ...args],
      { stdio: "inherit" },
    );
    child.on("error", reject);
    child.on("exit", (code) =>
      code === 0 ? resolve() : reject(Error("ffmpeg failed: " + code)),
    );
  });
}
const variants = [
  { height: 180, width: 320, bitrate: 200000 },
  { height: 360, width: 640, bitrate: 500000 },
  { height: 720, width: 1280, bitrate: 1400000 },
];
for (const { height, width, bitrate } of variants) {
  const dir = path.join(root, String(height));
  await mkdir(dir, { recursive: true });
  await run([
    "-f",
    "lavfi",
    "-i",
    `testsrc2=size=${width}x${height}:rate=24`,
    "-t",
    "40",
    "-an",
    "-c:v",
    "libx264",
    "-preset",
    "ultrafast",
    "-profile:v",
    "baseline",
    "-pix_fmt",
    "yuv420p",
    "-b:v",
    String(bitrate),
    "-maxrate",
    String(bitrate),
    "-bufsize",
    String(bitrate * 2),
    "-g",
    "48",
    "-keyint_min",
    "48",
    "-sc_threshold",
    "0",
    "-f",
    "hls",
    "-hls_time",
    "2",
    "-hls_playlist_type",
    "vod",
    "-hls_segment_filename",
    path.join(dir, "%03d.ts"),
    path.join(dir, "index.m3u8"),
  ]);
}
await writeFile(
  path.join(root, "master.m3u8"),
  "#EXTM3U\n" +
    variants
      .map(
        (v) =>
          `#EXT-X-STREAM-INF:BANDWIDTH=${v.bitrate},RESOLUTION=${v.width}x${v.height},CODECS="avc1.42c01f"\n${v.height}/index.m3u8`,
      )
      .join("\n") +
    "\n",
);
await run([
  "-i",
  path.join(root, "360/index.m3u8"),
  "-c",
  "copy",
  "-movflags",
  "+faststart",
  path.join(root, "direct.mp4"),
]);
await run([
  "-i",
  path.join(root, "direct.mp4"),
  "-c",
  "copy",
  "-f",
  "dash",
  "-seg_duration",
  "2",
  "-use_template",
  "1",
  "-use_timeline",
  "1",
  path.join(root, "manifest.mpd"),
]);
await writeFile(
  path.join(root, "README.json"),
  JSON.stringify(
    {
      generator: "scripts/generate-player-fixtures.mjs",
      originalSyntheticContent: true,
      seconds: 40,
      fps: 24,
      variants,
    },
    null,
    2,
  ),
);
console.log("Generated original deterministic HLS/DASH/MP4 fixtures:", root);

await run(["-i", path.join(root, "direct.mp4"), "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=40", "-f", "lavfi", "-i", "sine=frequency=880:sample_rate=48000:duration=40", "-map", "0:v", "-map", "1:a", "-map", "2:a", "-c:v", "copy", "-c:a", "ac3", "-b:a", "128k", "-metadata:s:a:0", "language=eng", "-metadata:s:a:1", "language=fra", "-metadata:s:a:0", "title=Original", "-metadata:s:a:1", "title=Alternate", "-shortest", path.join(root, "audio-ac3.mkv")]);
