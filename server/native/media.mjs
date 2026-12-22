import { codecIdentity } from "./codecs.mjs";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { Readable } from "node:stream";

// Matroska and other containers carry ISO 639-2/B (bibliographic) codes such as
// "fre" and "ger"; FFmpeg's muxer writes that form even when given "fra"/"deu".
// Mochi reports and compares the ISO 639-2/T codes instead.
const languageAliases = {
  alb: "sqi",
  arm: "hye",
  baq: "eus",
  bur: "mya",
  chi: "zho",
  cze: "ces",
  dut: "nld",
  fre: "fra",
  geo: "kat",
  ger: "deu",
  gre: "ell",
  ice: "isl",
  mac: "mkd",
  mao: "mri",
  may: "msa",
  per: "fas",
  rum: "ron",
  slo: "slk",
  tib: "bod",
  wel: "cym",
};
const languageTag = (value) => {
  const tag = String(value ?? "").trim();
  return languageAliases[tag.toLowerCase()] ?? tag;
};
// A spawn that failed has no pid and Node rejects kill() with EINVAL.
const killChild = (child) => {
  if (child.pid !== undefined) child.kill("SIGKILL");
};

const inputArgs = (input) => [
  "-rw_timeout",
  "15000000",
  "-protocol_whitelist",
  "http,tcp",
  "-format_whitelist",
  "matroska,webm,mov,mp4,m4a,3gp,3g2,mj2,avi",
  "-headers",
  input.headers,
];
const noCache = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};

function inspect(binary, args, signal, timeout = 25000) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(Error("Media preparation cancelled."));
    const child = spawn(binary, args, {
      shell: false,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let data = "",
      stderr = "",
      failure;
    const abort = () => {
      failure = Error("Media preparation cancelled.");
      killChild(child);
    };
    const timer = setTimeout(() => {
      failure = Error("Audio inspection timed out. Check the source or retry.");
      killChild(child);
    }, timeout);
    signal.addEventListener("abort", abort, { once: true });
    child.stdout.on("data", (chunk) => {
      if (failure) return;
      if (data.length + chunk.length > 256 * 1024) {
        failure = Error("Media metadata exceeds the inspection limit.");
        killChild(child);
        return;
      }
      data += chunk;
    });
    child.stderr.on("data", (chunk) => {
      if (stderr.length < 4096) stderr += chunk;
    });
    child.on("error", () => {
      failure = Error(
        "Audio compatibility tools are unavailable. Reinstall Mochi Desktop or use an external player.",
      );
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      if (failure || code) {
        if (!failure)
          console.error(
            "Media inspection failed (" +
              code +
              "): " +
              stderr.trim().slice(0, 500),
          );
        return reject(
          failure ||
            Error(
              "Could not inspect this media. Check peer availability or choose another source.",
            ),
        );
      }
      try {
        resolve(JSON.parse(data));
      } catch {
        reject(Error("Invalid media metadata."));
      }
    });
  });
}

// A cold swarm often resolves metadata before its first bytes: the engine's
// first range read waits up to 30 seconds for peers and ffprobe gives up after
// 15, so one attempt can fail on a torrent that is healthy moments later.
// Retry a bounded number of times unless the caller cancelled or superseded.
async function inspectWithRetry(binary, args, signal) {
  let lastError;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (signal.aborted) break;
    try {
      return await inspect(binary, args, signal);
    } catch (error) {
      lastError = error;
      if (signal.aborted || /cancelled/i.test(error.message)) break;
      if (attempt < 2)
        await new Promise((resolve) => {
          const timer = setTimeout(resolve, 1200);
          signal.addEventListener(
            "abort",
            () => {
              clearTimeout(timer);
              resolve();
            },
            { once: true },
          );
        });
    }
  }
  throw lastError;
}

/** On-device audio adapter. Video is copied; only the chosen audio is encoded.
 * No filesystem output, arbitrary URLs, control HTTP routes, or remote host.
 * One active pipeline; stdout backpressure bounds forward work and memory. */
export function desktopMedia({ ffmpeg, ffprobe, resolveInput }) {
  let generation = 0,
    operation,
    active,
    cached;
  const stop = () => {
    generation++;
    operation?.abort();
    operation = null;
    active?.controller.abort();
    active = null;
  };
  return {
    stop,
    async prepare({ url, audioId, seconds = 0, preferredLanguage = "" }) {
      if (
        typeof preferredLanguage !== "string" ||
        preferredLanguage.length > 35
      )
        throw Error("Invalid audio language preference.");
      const input = resolveInput(url); // must validate the current torrent capability
      if (
        !Number.isFinite(seconds) ||
        seconds < 0 ||
        seconds > 86400 ||
        (audioId !== undefined && !Number.isSafeInteger(audioId))
      )
        throw Error("Invalid playback position or audio track.");
      stop();
      const current = generation;
      const controller = (operation = new AbortController());
      const args = [
        "-v",
        "error",
        ...inputArgs(input),
        "-probesize",
        "2097152",
        "-analyzeduration",
        "3000000",
        "-i",
        input.url,
      ];
      const deadline = performance.now() + 25000;
      const metadata =
        cached?.url === url
          ? cached.metadata
          : await inspectWithRetry(
              ffprobe,
              [
                ...args,
                "-show_chapters",
                "-show_entries",
                "format=duration,format_name:stream=index,codec_type,codec_name,channels:stream_disposition=attached_pic,default,forced:stream_tags=language,title",
                "-of",
                "json",
              ],
              controller.signal,
            );
      if (current !== generation) throw Error("Media preparation superseded.");
      const duration = Number(metadata.format?.duration);
      if (!Number.isFinite(duration) || duration <= 0 || duration > 86400)
        throw Error("This media has no supported finite timeline.");
      const chapters = (metadata.chapters || [])
        .map((chapter) => ({
          start: Number(chapter.start_time),
          end: Number(chapter.end_time),
          title: String(chapter.tags?.title || "").trim().slice(0, 200),
        }))
        .filter(
          (chapter) =>
            Number.isFinite(chapter.start) &&
            Number.isFinite(chapter.end) &&
            chapter.end > chapter.start,
        )
        .sort((a, b) => a.start - b.start);
      const subtitles = (metadata.streams || [])
        .filter((stream) => stream.codec_type === "subtitle")
        .map((stream) => ({
          id: stream.index,
          codec: stream.codec_name || "",
          language: String(stream.tags?.language || "").slice(0, 35),
          title: String(stream.tags?.title || "").trim().slice(0, 120),
          forced: !!stream.disposition?.forced,
          default: !!stream.disposition?.default,
        }));
      const video = metadata.streams?.find(
        (t) => t.codec_type === "video" && !t.disposition?.attached_pic,
      );
      if (!video || !["h264", "hevc", "av1"].includes(video.codec_name))
        throw Error(
          "This video codec needs VLC or mpv. Audio conversion cannot change its video codec.",
        );
      if (video.extradata === undefined) {
        // FFprobe hex-dumps font attachments when show_data is applied to
        // every stream. Only the selected picture stream needs that data.
        const config = await inspect(
          ffprobe,
          [
            ...args,
            "-select_streams",
            String(video.index),
            "-show_entries",
            "stream=index,extradata",
            "-show_data",
            "-of",
            "json",
          ],
          controller.signal,
          Math.max(1, deadline - performance.now()),
        );
        if (current !== generation)
          throw Error("Media preparation superseded.");
        video.extradata = config.streams?.find(
          (stream) => stream.index === video.index,
        )?.extradata;
      }
      const codec = codecIdentity(video);
      cached = { url, metadata };
      const audio = metadata.streams
        .filter((t) => t.codec_type === "audio")
        .map((t) => ({
          id: t.index,
          language: languageTag(t.tags?.language),
          name: t.tags?.title || "",
          codec: t.codec_name,
        }));
      const chosen =
        audioId === undefined
          ? audio.find((t) => t.language === languageTag(preferredLanguage)) ||
            audio[0]
          : audio.find((t) => t.id === audioId);
      if (audioId !== undefined && !chosen) throw Error("Unknown audio track.");
      const target = Math.max(0, Math.min(duration - 0.1, seconds));
      let offset = 0;
      if (target > 0.1) {
        // Align the copied video to an actual keyframe rather than pretending
        // a remux can provide arbitrary frame-accurate starts without decoding.
        const packets = await inspectWithRetry(
          ffprobe,
          [
            "-v",
            "error",
            ...inputArgs(input),
            "-read_intervals",
            `${target}%+#1`,
            "-i",
            input.url,
            "-select_streams",
            String(video.index),
            "-show_packets",
            "-show_entries",
            "packet=pts_time,flags",
            "-of",
            "json",
          ],
          controller.signal,
        );
        const packet = packets.packets?.[0];
        const value = Number(packet?.pts_time);
        if (
          !packet?.flags?.includes("K") ||
          !Number.isFinite(value) ||
          value < 0 ||
          value > duration
        )
          throw Error(
            "Could not find a safe seek point. Retry or use an external player.",
          );
        offset = value;
      }
      if (current !== generation) throw Error("Media preparation superseded.");
      const ticket = randomBytes(32).toString("hex");
      active = {
        ticket,
        input,
        video,
        chosen,
        offset,
        controller,
        consumed: false,
        subtitles,
      };
      return {
        path: "/api/native-media/play?ticket=" + ticket,
        duration,
        offset,
        audio,
        audioId: chosen?.id ?? -1,
        videoCodec: video.codec_name,
        mime: `video/mp4; codecs="${codec}${chosen ? ",mp4a.40.2" : ""}"`,
        converted: !!chosen && chosen.codec !== "aac",
        chapters,
        subtitles,
      };
    },
    async handle(request) {
      const u = new URL(request.url);
      if (
        u.pathname !== "/api/native-media/play" &&
        u.pathname !== "/api/native-media/subtitle"
      )
        return null;
      if (!active || u.searchParams.get("ticket") !== active.ticket)
        return new Response("Expired playback", {
          status: 403,
          headers: noCache,
        });
      if (
        request.headers.has("origin") &&
        request.headers.get("origin") !== u.origin
      )
        return new Response("Invalid origin", { status: 403 });
      if (request.method !== "GET")
        return new Response("Method not allowed", { status: 405 });
      const job = active;
      if (u.pathname === "/api/native-media/subtitle") {
        const index = Number(u.searchParams.get("index"));
        if (!job.subtitles.some((track) => track.id === index))
          return new Response("Unknown subtitle track", {
            status: 404,
            headers: noCache,
          });
        const child = spawn(
          ffmpeg,
          [
            "-hide_banner",
            "-loglevel",
            "error",
            "-nostdin",
            ...inputArgs(job.input),
            "-i",
            job.input.url,
            "-map",
            "0:" + index,
            "-c:s",
            "webvtt",
            "-f",
            "webvtt",
            "pipe:1",
          ],
          {
            shell: false,
            windowsHide: true,
            stdio: ["ignore", "pipe", "ignore"],
          },
        );
        const kill = () => killChild(child);
        job.controller.signal.addEventListener("abort", kill, { once: true });
        request.signal.addEventListener("abort", kill, { once: true });
        const timer = setTimeout(kill, 25000);
        child.once("error", () => clearTimeout(timer));
        child.once("close", () => {
          clearTimeout(timer);
          job.controller.signal.removeEventListener("abort", kill);
          request.signal.removeEventListener("abort", kill);
        });
        child.stdout.on("close", () => {
          if (child.exitCode === null) kill();
        });
        return new Response(Readable.toWeb(child.stdout), {
          headers: {
            ...noCache,
            "Content-Type": "text/vtt; charset=utf-8",
          },
        });
      }
      if (job.consumed)
        return new Response("Restart playback to reconnect", { status: 409 });
      job.consumed = true;
      const child = spawn(
        ffmpeg,
        [
          "-hide_banner",
          "-loglevel",
          "error",
          "-nostdin",
          ...inputArgs(job.input),
          "-seek_timestamp",
          "1",
          "-ss",
          String(job.offset),
          "-noaccurate_seek",
          "-i",
          job.input.url,
          "-map",
          "0:" + job.video.index,
          ...(job.chosen ? ["-map", "0:" + job.chosen.id] : ["-an"]),
          "-c:v",
          "copy",
          "-tag:v",
          job.video.codec_name === "hevc"
            ? "hvc1"
            : job.video.codec_name === "av1"
              ? "av01"
              : "avc1",
          ...(job.chosen
            ? [
                "-c:a",
                job.chosen.codec === "aac" ? "copy" : "aac",
                ...(job.chosen.codec === "aac"
                  ? []
                  : ["-b:a", "192k", "-ac", "2", "-threads", "2"]),
              ]
            : []),
          "-sn",
          "-dn",
          "-map_metadata",
          "-1",
          "-avoid_negative_ts",
          "make_zero",
          "-movflags",
          "frag_keyframe+empty_moov+default_base_moof",
          "-frag_duration",
          "1000000",
          "-f",
          "mp4",
          "pipe:1",
        ],
        {
          shell: false,
          windowsHide: true,
          stdio: ["ignore", "pipe", "ignore"],
        },
      );
      let ready = false;
      const kill = () => killChild(child);
      job.controller.signal.addEventListener("abort", kill, { once: true });
      request.signal.addEventListener("abort", kill, { once: true });
      const timer = setTimeout(kill, 25000);
      child.stdout.once("data", () => {
        ready = true;
        clearTimeout(timer);
      });
      child.on("error", () =>
        child.stdout.destroy(
          Error("Audio compatibility process could not start."),
        ),
      );
      child.on("close", (code) => {
        clearTimeout(timer);
        job.controller.signal.removeEventListener("abort", kill);
        request.signal.removeEventListener("abort", kill);
        if (code && !job.controller.signal.aborted && !request.signal.aborted)
          child.stdout.destroy(Error("Audio compatibility stream failed."));
      });
      child.stdout.on("close", () => {
        if (!ready || child.exitCode === null) kill();
      });
      return new Response(Readable.toWeb(child.stdout), {
        headers: {
          ...noCache,
          "Content-Type": "video/mp4",
          "Accept-Ranges": "none",
        },
      });
    },
  };
}
