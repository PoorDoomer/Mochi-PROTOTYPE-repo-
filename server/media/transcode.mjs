import { spawn } from "node:child_process";
import {
  mediaInfo,
  SEGMENT_SECONDS,
  renditionSize,
  segmentLength,
  segmentCount,
} from "./policy.mjs";

/** Child processes have finite runtime/output; errors never include URLs, keys or stderr. */
export function runMedia(
  binary,
  args,
  { signal, timeout = 30000, json = false } = {},
) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(Error("Media operation cancelled."));
      return;
    }
    const child = spawn(binary, args, {
      stdio: ["ignore", json ? "pipe" : "ignore", "ignore"],
      shell: false,
      env: Object.fromEntries(
        ["PATH", "LD_LIBRARY_PATH", "TMPDIR", "TMP", "TEMP", "LANG"]
          .filter((name) => process.env[name])
          .map((name) => [name, process.env[name]]),
      ),
    });
    let output = "",
      settled = false,
      terminalError;
    const finish = (error, result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      if (error) reject(error);
      else resolve(result);
    };
    const stop = (error) => {
      if (settled || terminalError) return;
      terminalError = error;
      child.kill("SIGKILL");
    };
    const abort = () => stop(Error("Media operation cancelled."));
    const timer = setTimeout(
      () =>
        stop(
          Error(
            "Media processing timed out. Check peer availability or choose another source.",
          ),
        ),
      timeout,
    );
    signal?.addEventListener("abort", abort, { once: true });
    child.on("error", () => finish(Error("FFmpeg/ffprobe is unavailable.")));
    child.stdout?.on("data", (chunk) => {
      output += chunk;
      if (output.length > 128 * 1024)
        stop(Error("Media metadata exceeds its limit."));
    });
    child.on("close", (code) => {
      if (terminalError) finish(terminalError);
      else if (code !== 0)
        finish(
          Error(
            "Media processing failed. This file may be damaged, unavailable or unsupported.",
          ),
        );
      else if (json) {
        try {
          finish(null, JSON.parse(output));
        } catch {
          finish(Error("Invalid media metadata."));
        }
      } else finish(null, undefined);
    });
  });
}
const inputArgs = (input) => [
  "-threads",
  "2",
  "-rw_timeout",
  "15000000",
  "-protocol_whitelist",
  "http,tcp",
  "-format_whitelist",
  "matroska,webm,mov,mp4,m4a,3gp,3g2,mj2,avi",
  "-headers",
  input.headers,
];
export async function probeMedia(input, signal) {
  const result = await runMedia(
    "ffprobe",
    [
      "-v",
      "error",
      ...inputArgs(input),
      "-i",
      input.url,
      "-show_entries",
      "format=duration,format_name:stream=index,codec_name,codec_type,width,height,pix_fmt,duration,avg_frame_rate,color_transfer:stream_tags=language,title",
      "-of",
      "json",
    ],
    { signal, json: true },
  );
  const info = mediaInfo(result);
  if (["smpte2084", "arib-std-b67"].includes(info.video.color_transfer))
    throw Error(
      "This source uses HDR. Mochi’s compatibility service currently supports SDR; choose an SDR source to preserve correct colours.",
    );
  info.audioCodecs = (result.streams || [])
    .filter((s) => s.codec_type === "audio")
    .map((s) => s.codec_name);
  return info;
}
export function segmentArguments(
  input,
  info,
  { index, height, bitrate, audioIndex, output, signal },
) {
  const start = index * SEGMENT_SECONDS,
    length = segmentLength(info.duration, index);
  if (
    !Number.isSafeInteger(index) ||
    index < 0 ||
    index >= segmentCount(info.duration) ||
    length <= 0
  )
    throw Error("Invalid segment.");
  const size = renditionSize(info.video, height);
  const rate =
    typeof info.video.avg_frame_rate === "string" &&
    /^\d{1,6}\/\d{1,6}$/.test(info.video.avg_frame_rate)
      ? info.video.avg_frame_rate
      : "30/1";
  const [numerator, denominator] = rate.split("/").map(Number),
    fps = numerator / denominator;
  const outputRate =
      Number.isFinite(fps) && fps > 0 && fps <= 30 ? rate : "30/1",
    gop = Math.round(
      Math.min(30, Number.isFinite(fps) && fps > 0 ? fps : 30) * 4,
    );
  return [
    "-hide_banner",
    "-loglevel",
    "error",
    "-nostdin",
    "-filter_threads",
    "1",
    "-y",
    ...inputArgs(input),
    "-ss",
    String(start),
    "-i",
    input.url,
    "-t",
    String(length),
    "-map",
    "0:v:0",
    ...(audioIndex === undefined ? ["-an"] : ["-map", "0:" + audioIndex]),
    "-vf",
    `scale=${size.width}:${size.height},fps=${outputRate},format=yuv420p`,
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-profile:v",
    "main",
    "-level:v",
    "3.1",
    "-b:v",
    String(bitrate),
    "-maxrate",
    String(bitrate),
    "-bufsize",
    String(bitrate * 2),
    "-g",
    String(gop),
    "-keyint_min",
    String(gop),
    "-sc_threshold",
    "0",
    "-threads",
    "2",
    ...(audioIndex === undefined
      ? []
      : ["-c:a", "aac", "-b:a", "128k", "-ac", "2", "-ar", "48000"]),
    "-map_metadata",
    "-1",
    "-muxdelay",
    "0",
    "-muxpreload",
    "0",
    "-f",
    "mpegts",
    output,
  ];
}
export function encodeSegment(input, info, options) {
  return runMedia("ffmpeg", segmentArguments(input, info, options), {
    signal: options.signal,
    timeout: 45000,
  });
}
