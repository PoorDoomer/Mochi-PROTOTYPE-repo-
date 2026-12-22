import { spawnSync } from "node:child_process";
import { mkdir, readFile, writeFile, copyFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
// The FFmpeg programs run separately from Electron. No GPL/nonfree/external
// codec libraries, arbitrary internet protocols, or video encoding ladder.
const source = path.resolve(process.argv[2] || "");
if (!process.argv[2])
  throw Error(
    "Usage: node scripts/build-desktop-media.mjs /path/to/pinned-FFmpeg-source [win32|linux|darwin]",
  );
const platform = process.argv[3] || process.platform;
if (!["win32", "linux", "darwin"].includes(platform))
  throw Error("Unsupported desktop target.");
await readFile(path.join(source, "configure"));
const destination = path.resolve(
  "desktop/native",
  platform === "win32" ? "win" : platform === "darwin" ? "mac" : "linux",
  platform === "win32" ? "x64" : process.arch,
  "ffmpeg",
);
const flags = [
  "--disable-shared",
  "--enable-static",
  "--disable-doc",
  "--disable-debug",
  "--disable-everything",
  "--disable-autodetect",
  "--disable-ffplay",
  "--disable-avdevice",
  "--enable-ffmpeg",
  "--enable-ffprobe",
  "--enable-protocol=http,tcp,file,pipe",
  "--enable-demuxer=matroska,mov,avi",
  "--enable-muxer=mp4,s16le,webvtt",
  "--enable-parser=h264,hevc,av1,aac,ac3,dca,flac,mpegaudio,opus,vorbis",
  "--enable-decoder=aac,aac_fixed,ac3,eac3,dca,flac,mp3,mp3float,opus,vorbis,pcm_s16le,pcm_s24le,pcm_f32le,h264,hevc,ass,subrip,webvtt,mov_text",
  "--enable-encoder=aac,pcm_s16le,webvtt,subrip",
  "--enable-bsf=extract_extradata,aac_adtstoasc",
  "--enable-filter=aresample,aformat,anull,abuffer,abuffersink,buffer,buffersink,format,null",
];
const prefix = process.env.MOCHI_MINGW_PREFIX || "x86_64-w64-mingw32-";
const cc = process.env.MOCHI_MEDIA_CC || prefix + "gcc";
if (platform === "win32")
  flags.unshift(
    "--target-os=mingw32",
    "--arch=x86_64",
    "--enable-cross-compile",
    "--cross-prefix=" + prefix,
    "--cc=" + cc,
    "--extra-ldflags=-static",
  );
function run(command, args) {
  const r = spawnSync(command, args, {
    cwd: source,
    stdio: "inherit",
    shell: false,
  });
  if (r.error || r.status) throw Error("Media build failed: " + command);
}
run("bash", ["./configure", ...flags]);
const license = await readFile(path.join(source, "config.h"), "utf8");
if (
  !/#define CONFIG_GPL 0/.test(license) ||
  !/#define CONFIG_NONFREE 0/.test(license) ||
  !/#define CONFIG_VERSION3 0/.test(license)
)
  throw Error("Expected an LGPL 2.1 build.");
const suffix = platform === "win32" ? ".exe" : "";
const resource =
  platform === "win32"
    ? [
        "WINDRES=" +
          prefix +
          "windres --preprocessor=" +
          cc +
          " --preprocessor-arg=-E --preprocessor-arg=-xc --preprocessor-arg=-DRC_INVOKED",
      ]
    : [];
run("make", [
  "-j",
  process.env.MOCHI_MEDIA_JOBS || "2",
  ...resource,
  "ffmpeg" + suffix,
  "ffprobe" + suffix,
]);
await mkdir(path.join(destination, "bin"), { recursive: true });
const hashes = {};
for (const name of ["ffmpeg", "ffprobe"]) {
  const file = name + suffix;
  await copyFile(path.join(source, file), path.join(destination, "bin", file));
  hashes[file] = createHash("sha256")
    .update(await readFile(path.join(source, file)))
    .digest("hex");
}
for (const name of ["COPYING.LGPLv2.1", "COPYING.GPLv2", "LICENSE.md"])
  await copyFile(path.join(source, name), path.join(destination, name));
await writeFile(
  path.join(destination, "BUILD.json"),
  JSON.stringify(
    {
      referenceSource: "https://github.com/FFmpeg/FFmpeg/tree/7e93014c5b",
      sourceDirectory: source,
      platform,
      flags,
      hashes,
      license: "LGPL-2.1-or-later",
      scope: "audio conversion, raw PCM fingerprints and video copy; no third-party codec libraries",
    },
    null,
    2,
  ) + "\n",
);
console.log(
  "Built minimal on-device media tools. Bundle the matching source archive and this build script with distributions.",
);
