import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
const root = path.resolve("tests/fixtures/player-generated");
await mkdir(root, { recursive: true });
await writeFile(
  path.join(root, "en.vtt"),
  "WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nHello\n",
);
await writeFile(
  path.join(root, "fr.vtt"),
  "WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nBonjour\n",
);
async function run(args, cwd = process.cwd()) {
  await new Promise((resolve, reject) => {
    const child = spawn(
      "ffmpeg",
      ["-hide_banner", "-loglevel", "error", "-y", ...args],
      { stdio: "inherit", cwd },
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
// DASH writes its init/media segments beside the MPD through cwd; run from
// the fixture directory so generated files never leak into the repo root.
await run(
  [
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
    "manifest.mpd",
  ],
  root,
);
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

// Multi-track MKV with AC-3 audio, ASS + SRT subtitles and chapter markers.
// This is the deterministic matrix fixture for the desktop media pipeline.
const temp = await mkdtemp(path.join(tmpdir(), "mochi-player-fixture-"));
try {
  const srt = path.join(temp, "captions.srt");
  const ass = path.join(temp, "signs.ass");
  const chapters = path.join(temp, "chapters.ffmetadata");
  await writeFile(
    srt,
    "1\n00:00:00,200 --> 00:00:02,200\nSpanish subtitle fixture\n\n",
  );
  await writeFile(
    ass,
    "[Script Info]\nScriptType: v4.00+\nPlayResX: 1280\nPlayResY: 720\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: Default,DejaVu Sans,28,&H00FFFFFF,&H000000FF,&H00000000,&H64000000,0,0,0,0,100,100,0,0,1,2,0,2,10,10,10,1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:00.20,0:00:02.50,Default,,0,0,0,,{\\an8}Anime sign fixture\n",
  );
  await writeFile(
    chapters,
    ";FFMETADATA1\n[CHAPTER]\nTIMEBASE=1/1000\nSTART=0\nEND=5000\ntitle=Opening\n[CHAPTER]\nTIMEBASE=1/1000\nSTART=5000\nEND=12000\ntitle=Main\n[CHAPTER]\nTIMEBASE=1/1000\nSTART=12000\nEND=16000\ntitle=Ending\n",
  );
  await run([
    "-i",
    path.join(root, "direct.mp4"),
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=440:sample_rate=48000:duration=40",
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=880:sample_rate=48000:duration=40",
    "-i",
    srt,
    "-i",
    ass,
    "-i",
    chapters,
    "-map",
    "0:v:0",
    "-map",
    "1:a:0",
    "-map",
    "2:a:0",
    "-map",
    "3:s:0",
    "-map",
    "4:s:0",
    "-map_metadata",
    "5",
    "-map_chapters",
    "5",
    "-c:v",
    "copy",
    "-c:a",
    "ac3",
    "-b:a",
    "128k",
    "-c:s",
    "ass",
    "-metadata:s:a:0",
    "language=jpn",
    "-metadata:s:a:0",
    "title=Japanese",
    "-metadata:s:a:1",
    "language=eng",
    "-metadata:s:a:1",
    "title=English",
    "-metadata:s:s:0",
    "language=spa",
    "-metadata:s:s:0",
    "title=Spanish SRT",
    "-metadata:s:s:1",
    "language=eng",
    "-metadata:s:s:1",
    "title=English ASS",
    "-t",
    "40",
    path.join(root, "multitrack-fixture.mkv"),
  ]);
} finally {
  await rm(temp, { recursive: true, force: true });
}
