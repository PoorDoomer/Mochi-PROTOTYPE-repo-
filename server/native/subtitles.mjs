import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, open, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { safeUrl } from "../security.mjs";

// OpenSubtitles Sync ("subsync") is a free alignment service: send the
// subtitle plus a tiny speech-timing fingerprint and receive a rewritten
// subtitle with a confidence score. Fingerprints contain no audio content.
export const SUBSYNC_BASE = "https://sync.opensubtitles.com/v1";
export const SYNC_STAGES = [
  "preparing",
  "listening",
  "uploading",
  "matching",
  "finishing",
];
const FRAME_MS = 10;
const SAMPLE_RATE = 16000;
const CHUNK_SAMPLES = 512;
const WINDOW_MS = 60000;
const MAX_SUBTITLE_BYTES = 2 * 1024 * 1024;
const MAX_MEDIA_BYTES = 8 * 1024 * 1024 * 1024;
const MIN_DURATION_MS = 60000;
const MAX_DURATION_MS = 6 * 60 * 60 * 1000;
const MIN_SPEECH_MS = 120000;
const TARGET_COVERAGE = 0.2;
const MAX_COVERAGE = 0.35;
const MAX_WINDOWS = 48;

export class SubtitleSyncError extends Error {
  constructor(message, code = "sync_failed", status = 0) {
    super(message);
    this.name = "SubtitleSyncError";
    this.code = code;
    this.status = status;
  }
}

const syncMessages = {
  duration_out_of_range:
    "OpenSubtitles Sync works with videos between 1 minute and 6 hours long.",
  fingerprint_degenerate:
    "This video does not have enough clear speech to match subtitles. Try another title or source.",
  fingerprint_payload_invalid:
    "The audio sample could not be prepared for OpenSubtitles Sync. Try again.",
  payload_too_large:
    "This audio sample or subtitle is too large for OpenSubtitles Sync.",
  subtitle_encoding_unknown:
    "This subtitle file could not be read for syncing. Try another subtitle.",
  subtitle_invalid:
    "This subtitle file could not be read for syncing. Try another subtitle.",
  subtitle_too_short:
    "This subtitle has too few lines to sync automatically. Try another subtitle.",
  rate_limited:
    "OpenSubtitles Sync is busy right now. Wait a moment and try again.",
  queue_full:
    "OpenSubtitles Sync is busy right now. Try again in a moment.",
  job_not_found:
    "The OpenSubtitles sync job expired before it finished. Try again.",
  url_not_allowed:
    "OpenSubtitles could not read this video stream. Try another source.",
  unsupported_media:
    "OpenSubtitles could not read the audio from this source. Try another source.",
  low_confidence:
    "Low confidence — check that the subtitles line up with the dialogue.",
  different_cut_suspected:
    "This subtitle may be for a different version of the video.",
};
const warningMessages = {
  sparse_fingerprint_uncertain:
    "Matched from sampled audio; confidence may be lower than a full scan.",
  low_confidence: syncMessages.low_confidence,
  different_cut_suspected: syncMessages.different_cut_suspected,
};

export function friendlySyncError(error, fallback = "Subtitle sync failed. Try again.") {
  const code = typeof error?.code === "string" ? error.code : "";
  if (code && syncMessages[code]) return syncMessages[code];
  const message =
    typeof error?.message === "string" ? error.message : typeof error === "string" ? error : "";
  return message.trim() || fallback;
}

/** Parse the first cue start from SRT, WebVTT or ASS subtitle text. */
export function firstCueStartMs(text) {
  if (typeof text !== "string") return 0;
  const srt = /(?:^|\n)\s*(\d{1,3}):(\d{2}):(\d{2})[,.](\d{1,3})\s*-->/m.exec(text);
  if (srt)
    return (
      Number(srt[1]) * 3600000 +
      Number(srt[2]) * 60000 +
      Number(srt[3]) * 1000 +
      Number(srt[4].padEnd(3, "0").slice(0, 3))
    );
  const short = /(?:^|\n)\s*(\d{1,2}):(\d{2})[.,](\d{1,3})\s*-->/m.exec(text);
  if (short)
    return (
      Number(short[1]) * 60000 +
      Number(short[2]) * 1000 +
      Number(short[3].padEnd(3, "0").slice(0, 3))
    );
  const ass = /^Dialogue:\s*[^,]*,(\d+):(\d{2}):(\d{2})[.:](\d{1,3}),/m.exec(text);
  if (ass)
    return (
      Number(ass[1]) * 3600000 +
      Number(ass[2]) * 60000 +
      Number(ass[3]) * 1000 +
      Number(ass[4].padEnd(3, "0").slice(0, 3))
    );
  return 0;
}

/** Make sure a returned subtitle can be loaded by the HTML5 <track> element. */
export function normalizeSyncedSubtitle(text, preferred = "vtt") {
  const source = String(text ?? "").replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  if (/^WEBVTT(?:\s|$)/i.test(source.trimStart()))
    return source.trim() + "\n";
  if (/^\[Script Info\]|^Dialogue:/m.test(source) && preferred !== "ass")
    throw new SubtitleSyncError(
      "OpenSubtitles returned an unsupported subtitle format.",
      "subtitle_format",
    );
  if (preferred === "ass") return source;
  const blocks = source.trim().split(/\n{2,}/);
  const converted = blocks
    .map((block) => {
      const lines = block.split("\n");
      if (
        lines.length > 1 &&
        /^\d+$/.test(lines[0].trim()) &&
        lines[1].includes("-->")
      )
        lines.shift();
      return lines
        .map((line) =>
          line.includes("-->")
            ? line
                .replace(
                  /(\d{1,3}:\d{2}:\d{2})[,.](\d{1,3})/g,
                  (_, time, ms) => time + "." + ms.padEnd(3, "0").slice(0, 3),
                )
                .replace(
                  /(\d{1,2}:\d{2})[,.](\d{1,3})/g,
                  (_, time, ms) => time + "." + ms.padEnd(3, "0").slice(0, 3),
                )
            : line,
        )
        .join("\n");
    })
    .filter(Boolean)
    .join("\n\n");
  return "WEBVTT\n\n" + converted + "\n";
}

/** Shift to report in the UI, evaluated at the first cue per the subsync spec. */
export function subtitleShiftMs(transform, firstStart = 0) {
  const offset = Number(transform?.offset_ms ?? transform?.offsetMs ?? 0) || 0;
  const scale = Number(transform?.scale ?? transform?.rate ?? 1) || 1;
  return Math.round(offset + firstStart * (scale - 1));
}

function fractionOrder(limit = 512) {
  const fractions = [];
  for (let level = 1; fractions.length < limit && level <= 12; level++) {
    const denominator = 2 ** level;
    for (let numerator = 1; numerator < denominator; numerator += 2) {
      fractions.push(numerator / denominator);
      if (fractions.length >= limit) break;
    }
  }
  return fractions;
}

/**
 * Non-overlapping 60 s windows in bisection order. The runtime stops early
 * once target coverage and speech are reached, so this list is an upper bound.
 */
export function sparseWindowCandidates(
  durationMs,
  { targetCoverage = TARGET_COVERAGE, maxCoverage = MAX_COVERAGE, windowMs = WINDOW_MS } = {},
) {
  const duration = Math.max(0, Math.round(durationMs));
  if (duration <= 0) return [];
  const aligned = Math.floor(duration / FRAME_MS) * FRAME_MS;
  const length = Math.min(windowMs, aligned);
  if (duration <= windowMs + 1000) {
    if (aligned <= 0) return [];
    return [{ startMs: 0, endMs: Math.min(duration, aligned) }];
  }
  const maxStart = aligned - length;
  const maxWindows = Math.min(
    MAX_WINDOWS,
    Math.max(1, Math.ceil((duration * Math.max(targetCoverage, maxCoverage)) / length)),
  );
  const chosen = [];
  let covered = 0;
  for (const fraction of fractionOrder()) {
    if (chosen.length >= maxWindows) break;
    if (covered >= duration * maxCoverage) break;
    const rawStart = Math.round((fraction * maxStart) / FRAME_MS) * FRAME_MS;
    const startMs = Math.max(0, Math.min(maxStart, rawStart));
    const endMs = startMs + length;
    if (endMs - startMs < Math.min(length, 60000)) continue;
    if (chosen.some((w) => startMs < w.endMs && endMs > w.startMs)) continue;
    chosen.push({ startMs, endMs });
    covered += endMs - startMs;
  }
  return chosen;
}

/** Per-512-sample RMS in dB, matching the subsync reference "energy-v1" VAD. */
export function windowChunkDecibels(samples) {
  const length = Math.floor(samples.length / CHUNK_SAMPLES);
  const values = new Float32Array(length);
  for (let chunk = 0; chunk < length; chunk++) {
    let energy = 0;
    const start = chunk * CHUNK_SAMPLES;
    for (let i = start; i < start + CHUNK_SAMPLES; i++) {
      const normalized = samples[i] / 32768;
      energy += normalized * normalized;
    }
    const rms = Math.sqrt(energy / CHUNK_SAMPLES);
    values[chunk] = 20 * Math.log10(rms + 1e-10);
  }
  return values;
}

function implementationPercentile(sorted, fraction) {
  if (!sorted.length) return -100;
  const index = Math.max(0, Math.min(sorted.length - 1, Math.floor(sorted.length * fraction)));
  return sorted[index];
}

/** Turn chunk dB values into smoothed speech decisions (energy-v1 recipe). */
export function speechDecisions(decibels) {
  const length = decibels.length;
  if (!length) return new Uint8Array(0);
  const sorted = Float32Array.from(decibels).sort();
  const floor = implementationPercentile(sorted, 0.1);
  const decisions = new Uint8Array(length);
  for (let i = 0; i < length; i++) decisions[i] = decibels[i] > floor + 6 ? 1 : 0;
  // Opening of 1: drop isolated single-chunk hits.
  for (let i = 0; i < length; i++) {
    if (!decisions[i]) continue;
    const before = i > 0 ? decisions[i - 1] : 0;
    const after = i + 1 < length ? decisions[i + 1] : 0;
    if (!before && !after) decisions[i] = 0;
  }
  // Closing of 8: bridge gaps up to 8 chunks between speech runs.
  let index = 0;
  while (index < length) {
    if (decisions[index]) {
      index++;
      continue;
    }
    let end = index;
    while (end < length && !decisions[end]) end++;
    if (
      index > 0 &&
      end < length &&
      decisions[index - 1] &&
      decisions[end] &&
      end - index <= 8
    )
      for (let i = index; i < end; i++) decisions[i] = 1;
    index = end;
  }
  return decisions;
}

/**
 * Build the JSON fingerprint envelope from decoded audio windows.
 * Each window is { startMs, endMs, chunkDb }, where chunkDb is a Float32Array
 * of consecutive 32 ms RMS dB measurements starting at startMs.
 */
export function buildEnergyFingerprint({ durationMs, windows }) {
  const duration = Math.max(0, Math.round(durationMs));
  const frameCount = Math.ceil(duration / FRAME_MS);
  const packed = new Uint8Array(Math.ceil(frameCount / 8));
  const normalizedWindows = [];
  let windowFrames = 0;
  let speechFrames = 0;
  for (const window of windows) {
    const startFrame = Math.max(0, Math.floor(window.startMs / FRAME_MS));
    const endFrame = Math.min(frameCount, Math.ceil(window.endMs / FRAME_MS));
    if (endFrame <= startFrame) continue;
    normalizedWindows.push([startFrame * FRAME_MS, endFrame * FRAME_MS]);
    windowFrames += endFrame - startFrame;
    const decisions = speechDecisions(window.chunkDb || []);
    for (let frame = startFrame; frame < endFrame; frame++) {
      const local = frame - startFrame;
      const chunk = Math.floor((local * FRAME_MS) / 32);
      if (chunk >= decisions.length || !decisions[chunk]) continue;
      packed[frame >> 3] |= 1 << (7 - (frame & 7));
      speechFrames++;
    }
  }
  normalizedWindows.sort((a, b) => a[0] - b[0]);
  const speechRatio = windowFrames ? speechFrames / windowFrames : 0;
  return {
    envelope: {
      v: 1,
      frame_ms: FRAME_MS,
      duration_ms: duration,
      vad: "energy-v1",
      sample_rate: SAMPLE_RATE,
      threshold: 0.5,
      mask_b64: Buffer.from(packed).toString("base64"),
      ...(normalizedWindows.length
        ? { windows: normalizedWindows }
        : {}),
    },
    stats: {
      frameCount,
      windowFrames,
      speechFrames,
      speechMs: speechFrames * FRAME_MS,
      coveredMs: windowFrames * FRAME_MS,
      speechRatio,
    },
  };
}

function killChild(child) {
  if (child?.pid !== undefined) {
    try {
      child.kill("SIGKILL");
    } catch {}
  }
}

function inputArgs(input) {
  const remote = /^https?:\/\//i.test(String(input.url || ""));
  if (remote)
    return [
      "-rw_timeout",
      "15000000",
      "-protocol_whitelist",
      "http,tcp,pipe",
      "-format_whitelist",
      "matroska,webm,mov,mp4,m4a,3gp,3g2,mj2,avi",
      ...(input.headers ? ["-headers", input.headers] : []),
    ];
  return [
    "-protocol_whitelist",
    "file,pipe",
    "-format_whitelist",
    "matroska,webm,mov,mp4,m4a,3gp,3g2,mj2,avi",
  ];
}

function runFfprobe(ffprobe, input, signal, timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(Error("Subtitle sync cancelled."));
    const child = spawn(
      ffprobe,
      [
        "-v",
        "error",
        ...inputArgs(input),
        "-i",
        input.url,
        "-show_entries",
        "format=duration:stream=codec_type,codec_name",
        "-of",
        "json",
      ],
      { shell: false, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] },
    );
    let data = "",
      stderr = "",
      failure;
    const abort = () => {
      failure = Error("Subtitle sync cancelled.");
      killChild(child);
    };
    const timer = setTimeout(() => {
      failure = Error("Reading this video timed out. Try again or choose another source.");
      killChild(child);
    }, timeoutMs);
    signal.addEventListener("abort", abort, { once: true });
    child.stdout.on("data", (chunk) => {
      if (data.length < 64 * 1024) data += chunk;
    });
    child.stderr.on("data", (chunk) => {
      if (stderr.length < 4096) stderr += chunk;
    });
    child.on("error", () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      reject(
        Error(
          "Mochi's audio tools are unavailable. Reinstall Mochi Desktop and try again.",
        ),
      );
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      if (failure) return reject(failure);
      if (code) {
        const detail = /matches no streams|does not contain any stream/i.test(stderr)
          ? "This video has no audio track to sync with."
          : "Could not read this video for subtitle sync. Try another source.";
        return reject(Error(detail));
      }
      try {
        const parsed = JSON.parse(data);
        const durationSeconds = Number(parsed.format?.duration);
        const streams = Array.isArray(parsed.streams) ? parsed.streams : [];
        resolve({
          durationMs: Number.isFinite(durationSeconds)
            ? Math.round(durationSeconds * 1000)
            : 0,
          audioStreams: streams.filter((s) => s.codec_type === "audio").length,
        });
      } catch {
        reject(Error("Could not read this video's duration."));
      }
    });
  });
}

function runPcmWindow(ffmpeg, input, startMs, durationMs, signal) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(Error("Subtitle sync cancelled."));
    const expectedBytes = Math.ceil((durationMs / 1000) * SAMPLE_RATE * 2) + 65536;
    const child = spawn(
      ffmpeg,
      [
        "-hide_banner",
        "-loglevel",
        "error",
        "-nostdin",
        ...inputArgs(input),
        "-ss",
        (startMs / 1000).toFixed(3),
        "-i",
        input.url,
        "-map",
        "0:a:0",
        "-vn",
        "-sn",
        "-dn",
        "-ac",
        "1",
        "-ar",
        String(SAMPLE_RATE),
        "-c:a",
        "pcm_s16le",
        "-t",
        (durationMs / 1000).toFixed(3),
        "-f",
        "s16le",
        "pipe:1",
      ],
      { shell: false, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] },
    );
    const chunks = [];
    let bytes = 0,
      stderr = "",
      failure;
    let idleTimer;
    const armIdle = () => {
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        failure = Error("Reading audio from this video timed out. Try another source.");
        killChild(child);
      }, 60000);
    };
    const abort = () => {
      failure = Error("Subtitle sync cancelled.");
      killChild(child);
    };
    armIdle();
    signal.addEventListener("abort", abort, { once: true });
    child.stdout.on("data", (chunk) => {
      if (failure) return;
      armIdle();
      bytes += chunk.length;
      if (bytes > expectedBytes) {
        failure = Error("This video produced more audio than expected.");
        killChild(child);
        return;
      }
      chunks.push(chunk);
    });
    child.stderr.on("data", (chunk) => {
      if (stderr.length < 4096) stderr += chunk;
    });
    child.on("error", () => {
      clearTimeout(idleTimer);
      signal.removeEventListener("abort", abort);
      reject(
        Error(
          "Mochi's audio tools are unavailable. Reinstall Mochi Desktop and try again.",
        ),
      );
    });
    child.on("close", (code) => {
      clearTimeout(idleTimer);
      signal.removeEventListener("abort", abort);
      if (failure) return reject(failure);
      if (code) {
        const detail = /matches no streams|does not contain any stream/i.test(stderr)
          ? "This video has no audio track to sync with."
          : "Could not extract audio from this video. Try another source.";
        return reject(Error(detail));
      }
      const buffer = Buffer.concat(chunks);
      const usable = buffer.length - (buffer.length % 2);
      if (!usable) return resolve(new Int16Array(0));
      if (buffer.byteOffset % 2 === 0) {
        const view = new Int16Array(buffer.buffer, buffer.byteOffset, usable / 2);
        resolve(new Int16Array(view));
      } else {
        const copy = Buffer.from(buffer.subarray(0, usable));
        resolve(new Int16Array(copy.buffer, copy.byteOffset, usable / 2));
      }
    });
  });
}

async function fetchJson(fetchImpl, url, options, context = "OpenSubtitles Sync") {
  let response;
  try {
    response = await fetchImpl(url, options);
  } catch (error) {
    if (options?.signal?.aborted)
      throw new SubtitleSyncError("Subtitle sync cancelled.", "cancelled");
    if (error?.name === "TimeoutError")
      throw new SubtitleSyncError(
        `${context} timed out. Check your connection and try again.`,
        "timeout",
      );
    if (
      error instanceof TypeError ||
      /fetch failed|network|socket|connect/i.test(String(error?.message || ""))
    )
      throw new SubtitleSyncError(
        `Could not reach ${context}. Check your connection and try again.`,
        "network",
      );
    throw error;
  }
  const text = await response.text().catch(() => "");
  let data;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = {};
  }
  if (!response.ok) {
    const info = data.error || data.detail || {};
    const code =
      typeof info?.code === "string"
        ? info.code
        : Array.isArray(info) && typeof info[0]?.msg === "string"
          ? info[0].msg
          : `http_${response.status}`;
    const fallback =
      response.status === 429
        ? syncMessages.rate_limited
        : response.status === 413
          ? syncMessages.payload_too_large
          : friendlySyncError({ code, message: info?.message || "" });
    throw new SubtitleSyncError(fallback, code, response.status);
  }
  return data;
}

function resolveServiceUrl(value, baseUrl) {
  const base = new URL(baseUrl);
  const resolved = new URL(value, base.origin);
  if (resolved.origin !== base.origin || !resolved.pathname.startsWith("/v1/"))
    throw new SubtitleSyncError(
      "OpenSubtitles Sync returned an unexpected address.",
      "unexpected_response",
    );
  return resolved.href;
}

/**
 * Submit a fingerprint + subtitle to OpenSubtitles Sync and wait for the
 * rewritten subtitle. `fetchImpl` is injectable so tests stay offline.
 */
export async function syncSubtitleWithOpenSubtitles({
  subtitleText,
  fingerprint,
  baseUrl = SUBSYNC_BASE,
  fetchImpl = globalThis.fetch,
  signal,
  onProgress,
  userAgent = "Mochi-Desktop",
  pollMs = 800,
  timeoutMs = 120000,
  idempotencyKey = randomBytes(12).toString("hex"),
}) {
  if (typeof fetchImpl !== "function")
    throw new SubtitleSyncError("Subtitle sync is unavailable.", "unavailable");
  if (
    typeof subtitleText !== "string" ||
    !subtitleText.trim() ||
    Buffer.byteLength(subtitleText, "utf8") > MAX_SUBTITLE_BYTES
  )
    throw new SubtitleSyncError(
      "Choose a subtitle under 2 MB to sync.",
      "subtitle_invalid",
    );
  if (!fingerprint || typeof fingerprint !== "object")
    throw new SubtitleSyncError(
      "The audio sample could not be prepared for OpenSubtitles Sync.",
      "fingerprint_payload_invalid",
    );
  if (signal?.aborted) throw new SubtitleSyncError("Subtitle sync cancelled.", "cancelled");
  const base = new URL(baseUrl.endsWith("/") ? baseUrl : baseUrl + "/");
  const headers = {
    Accept: "application/json",
    "User-Agent": userAgent,
    "Idempotency-Key": idempotencyKey,
  };
  const form = new FormData();
  form.append("subtitle_text", subtitleText);
  form.append(
    "fingerprint",
    new Blob([JSON.stringify(fingerprint)], { type: "application/json" }),
    "fingerprint.json",
  );
  form.append(
    "options",
    JSON.stringify({
      engine: "auto",
      max_offset_s: 600,
      allow_splits: true,
      return_format: "vtt",
    }),
  );
  onProgress?.({ stage: "uploading", progress: 0.1 });
  const job = await fetchJson(
    fetchImpl,
    resolveServiceUrl("/v1/jobs", base.href),
    {
      method: "POST",
      headers,
      body: form,
      signal,
      redirect: "error",
    },
  );
  const jobId = typeof job.job_id === "string" ? job.job_id : "";
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(jobId))
    throw new SubtitleSyncError(
      "OpenSubtitles Sync returned an unexpected response.",
      "unexpected_response",
    );
  const statusUrl = resolveServiceUrl(
    typeof job.status_url === "string" && job.status_url
      ? job.status_url
      : "/v1/jobs/" + jobId,
    base.href,
  );
  const deleteJob = () => {
    try {
      Promise.resolve(
        fetchImpl(resolveServiceUrl("/v1/jobs/" + jobId, base.href), {
          method: "DELETE",
          headers: { "User-Agent": userAgent },
          signal: AbortSignal.timeout(4000),
        }),
      ).catch(() => {});
    } catch {}
  };
  try {
    const deadline = Date.now() + timeoutMs;
    let result;
    for (;;) {
      if (signal?.aborted) throw new SubtitleSyncError("Subtitle sync cancelled.", "cancelled");
      if (Date.now() > deadline)
        throw new SubtitleSyncError(
          "OpenSubtitles Sync took too long to finish. Try again.",
          "timeout",
        );
      const status = await fetchJson(
        fetchImpl,
        statusUrl,
        { headers: { Accept: "application/json", "User-Agent": userAgent }, signal },
        "OpenSubtitles Sync",
      );
      if (status.status === "failed" || status.status === "error") {
        const info = status.error || {};
        throw new SubtitleSyncError(
          friendlySyncError(
            { code: info?.code, message: info?.message },
            "OpenSubtitles Sync could not align this subtitle. Try another subtitle or source.",
          ),
          info?.code || "job_failed",
        );
      }
      onProgress?.({
        stage: "matching",
        progress: Number.isFinite(Number(status.progress))
          ? Math.max(0.1, Math.min(0.95, Number(status.progress)))
          : 0.5,
        detail: status.stage || "",
      });
      if (status.status === "done" || status.result) {
        result = status.result || status;
        break;
      }
      if (pollMs > 0) await new Promise((resolve) => setTimeout(resolve, pollMs));
    }
    const transformSource = result.transform || {};
    const transform = {
      type: String(transformSource.type || "constant"),
      offset_ms: Number(transformSource.offset_ms ?? transformSource.offsetMs ?? 0) || 0,
      scale: Number(transformSource.scale ?? transformSource.rate ?? 1) || 1,
      anchors: Array.isArray(transformSource.anchors) ? transformSource.anchors : null,
      confidence: Number(
        transformSource.confidence ?? result.confidence ?? 0,
      ) || 0,
    };
    if (
      !Number.isFinite(transform.offset_ms) ||
      !Number.isFinite(transform.scale) ||
      transform.scale < 0.5 ||
      transform.scale > 2
    )
      throw new SubtitleSyncError(
        "OpenSubtitles Sync returned an unexpected timing adjustment.",
        "unexpected_response",
      );
    onProgress?.({ stage: "finishing", progress: 1 });
    const subtitleUrl = resolveServiceUrl(
      typeof result.subtitle_url === "string" && result.subtitle_url
        ? result.subtitle_url
        : "/v1/jobs/" + jobId + "/subtitle",
      base.href,
    );
    let subtitleResponse;
    try {
      subtitleResponse = await fetchImpl(subtitleUrl, {
        headers: { Accept: "text/plain, text/vtt, */*", "User-Agent": userAgent },
        signal,
      });
    } catch (error) {
      if (signal?.aborted)
        throw new SubtitleSyncError("Subtitle sync cancelled.", "cancelled");
      if (
        error instanceof TypeError ||
        /fetch failed|network|socket|connect/i.test(String(error?.message || ""))
      )
        throw new SubtitleSyncError(
          "Could not download the synced subtitle. Check your connection and try again.",
          "network",
        );
      throw error;
    }
    if (!subtitleResponse.ok)
      throw new SubtitleSyncError(
        friendlySyncError({ code: `http_${subtitleResponse.status}` }),
        `http_${subtitleResponse.status}`,
        subtitleResponse.status,
      );
    const syncedText = await subtitleResponse.text();
    if (!syncedText.trim() || Buffer.byteLength(syncedText, "utf8") > MAX_SUBTITLE_BYTES * 2)
      throw new SubtitleSyncError(
        "OpenSubtitles Sync returned an empty subtitle.",
        "unexpected_response",
      );
    const warnings = (Array.isArray(result.warnings) ? result.warnings : []).map((warning) => {
      const code = typeof warning === "string" ? warning : String(warning?.code || "");
      const message =
        warningMessages[code] ||
        (typeof warning === "string"
          ? warning
          : String(warning?.message || syncMessages[code] || ""));
      return { code, message };
    });
    return {
      text: normalizeSyncedSubtitle(syncedText, "vtt"),
      format: "vtt",
      transform,
      confidence: transform.confidence,
      shiftMs: subtitleShiftMs(transform, firstCueStartMs(subtitleText)),
      engine: String(result.engine_used || ""),
      warnings,
      stats: result.stats || null,
      cachedAlignment: !!result.cached_alignment,
    };
  } finally {
    deleteJob();
  }
}

/** Owns temporary local uploads and the active OpenSubtitles sync request. */
export function subtitleSync({
  ffmpeg = "ffmpeg",
  ffprobe = "ffprobe",
  resolveInput,
  fetchImpl = globalThis.fetch,
  baseUrl = SUBSYNC_BASE,
  tempDir = path.join(os.tmpdir(), "mochi-subtitle-sync"),
  userAgent = "Mochi-Desktop",
} = {}) {
  const active = new Map();
  const uploads = new Map();
  let uploadDirReady;

  const ensureDir = async () => {
    uploadDirReady ??= mkdir(tempDir, { recursive: true, mode: 0o700 });
    await uploadDirReady;
  };
  const removeFile = (file) => rm(file, { force: true }).catch(() => {});
  const requireUpload = (uploadId) => {
    const upload = uploads.get(uploadId);
    if (!upload || !upload.finished || upload.cancelled)
      throw new SubtitleSyncError("The local video is no longer available.", "upload_missing");
    return upload;
  };

  const manager = {
    async beginUpload() {
      await ensureDir();
      const uploadId = randomBytes(16).toString("hex");
      const file = path.join(tempDir, uploadId + ".media");
      const stream = createWriteStream(file, { flags: "wx", mode: 0o600 });
      const upload = {
        uploadId,
        file,
        stream,
        finished: false,
        cancelled: false,
        bytes: 0,
        chain: Promise.resolve(),
      };
      stream.on("error", () => {});
      upload.chain = new Promise((resolve, reject) => {
        stream.once("open", resolve);
        stream.once("error", reject);
      });
      uploads.set(uploadId, upload);
      await upload.chain;
      return { uploadId };
    },
    async appendUpload(uploadId, chunk) {
      const upload = uploads.get(uploadId);
      if (!upload || upload.finished || upload.cancelled)
        throw new SubtitleSyncError("The local video upload is closed.", "upload_missing");
      let bytes;
      if (chunk instanceof Uint8Array) bytes = Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength);
      else if (chunk instanceof ArrayBuffer) bytes = Buffer.from(chunk);
      else throw new SubtitleSyncError("Invalid video chunk.", "upload_invalid");
      upload.bytes += bytes.length;
      if (upload.bytes > MAX_MEDIA_BYTES) {
        await manager.cancelUpload(uploadId);
        throw new SubtitleSyncError("This video is too large for subtitle sync.", "payload_too_large");
      }
      upload.chain = upload.chain.then(
        () =>
          new Promise((resolve, reject) => {
            if (upload.cancelled) return reject(new SubtitleSyncError("Upload cancelled.", "cancelled"));
            upload.stream.write(bytes, (error) => (error ? reject(error) : resolve()));
          }),
      );
      await upload.chain;
    },
    async finishUpload(uploadId) {
      const upload = uploads.get(uploadId);
      if (!upload || upload.finished || upload.cancelled)
        throw new SubtitleSyncError("The local video upload is closed.", "upload_missing");
      await upload.chain.catch(() => {});
      await new Promise((resolve, reject) => {
        upload.stream.once("error", reject);
        upload.stream.end(resolve);
      });
      upload.finished = true;
      return { uploadId, bytes: upload.bytes };
    },
    async cancelUpload(uploadId) {
      const upload = uploads.get(uploadId);
      if (!upload) return;
      upload.cancelled = true;
      uploads.delete(uploadId);
      try {
        upload.stream.destroy();
      } catch {}
      await removeFile(upload.file);
    },
    cancel(requestId) {
      const controller = active.get(requestId);
      if (controller) controller.abort();
    },
    stop() {
      for (const controller of active.values()) controller.abort();
      active.clear();
      for (const uploadId of [...uploads.keys()]) void manager.cancelUpload(uploadId);
    },
    async prepareMedia(source, signal, onProgress) {
      if (typeof source !== "string" || !source.trim())
        throw new SubtitleSyncError("This video source cannot be synced.", "invalid_source");
      let url;
      try {
        url = new URL(source);
      } catch {
        throw new SubtitleSyncError("This video source cannot be synced.", "invalid_source");
      }
      if (url.pathname === "/api/native-torrent/stream") {
        if (typeof resolveInput !== "function")
          throw new SubtitleSyncError("This video source cannot be synced.", "invalid_source");
        try {
          const resolved = resolveInput(source);
          return { input: { url: resolved.url, headers: resolved.headers || "" }, cleanup: async () => {} };
        } catch {
          throw new SubtitleSyncError(
            "The torrent stream is no longer available. Restart playback and try again.",
            "invalid_source",
          );
        }
      }
      let checked;
      try {
        checked = safeUrl(source);
      } catch {
        throw new SubtitleSyncError(
          "OpenSubtitles Sync needs an HTTPS stream or a local video.",
          "invalid_source",
        );
      }
      await ensureDir();
      const file = path.join(tempDir, randomBytes(12).toString("hex") + ".media");
      let response;
      try {
        response = await fetchImpl(checked.href, {
          headers: { "User-Agent": userAgent, Accept: "*/*" },
          redirect: "follow",
          signal,
        });
      } catch {
        if (signal?.aborted)
          throw new SubtitleSyncError("Subtitle sync cancelled.", "cancelled");
        throw new SubtitleSyncError(
          "Could not download this video to read its audio. Try another source.",
          "network",
        );
      }
      if (!response.ok || !response.body) {
        await response.body?.cancel().catch(() => {});
        throw new SubtitleSyncError(
          "Could not download this video to read its audio. Try another source.",
          "network",
        );
      }
      const declared = Number(response.headers.get("content-length"));
      if (Number.isFinite(declared) && declared > MAX_MEDIA_BYTES) {
        await response.body.cancel().catch(() => {});
        throw new SubtitleSyncError(
          "This video is too large for subtitle sync.",
          "payload_too_large",
        );
      }
      let handle;
      try {
        handle = await open(file, "wx", 0o600);
        let total = 0;
        for await (const chunk of Readable.fromWeb(response.body)) {
          if (signal?.aborted)
            throw new SubtitleSyncError("Subtitle sync cancelled.", "cancelled");
          total += chunk.length;
          if (total > MAX_MEDIA_BYTES)
            throw new SubtitleSyncError(
              "This video is too large for subtitle sync.",
              "payload_too_large",
            );
          await handle.write(chunk);
          if (Number.isFinite(declared) && declared > 0)
            onProgress?.({
              stage: "preparing",
              progress: Math.min(0.99, total / declared),
              detail: "Downloading video",
            });
        }
        await handle.close();
        handle = undefined;
        return { input: { url: file, headers: "" }, cleanup: () => removeFile(file) };
      } catch (error) {
        await handle?.close().catch(() => {});
        await removeFile(file);
        if (error instanceof SubtitleSyncError) throw error;
        if (signal?.aborted)
          throw new SubtitleSyncError("Subtitle sync cancelled.", "cancelled");
        throw new SubtitleSyncError(
          "Could not download this video to read its audio. Try another source.",
          "network",
        );
      }
    },
    async sync(options = {}, onProgress) {
      const requestId = typeof options.requestId === "string" ? options.requestId.slice(0, 100) : "";
      if (active.has(requestId))
        throw new SubtitleSyncError("A subtitle sync is already running.", "busy");
      const controller = new AbortController();
      if (requestId) active.set(requestId, controller);
      const signal = controller.signal;
      let cleanup = async () => {};
      let uploadId;
      try {
        const subtitleText = options.subtitleText;
        if (
          typeof subtitleText !== "string" ||
          !subtitleText.trim() ||
          Buffer.byteLength(subtitleText, "utf8") > MAX_SUBTITLE_BYTES
        )
          throw new SubtitleSyncError(
            "Choose a subtitle under 2 MB to sync.",
            "subtitle_invalid",
          );
        onProgress?.({ stage: "preparing", progress: 0 });
        let input;
        if (options.uploadId) {
          uploadId = String(options.uploadId);
          const upload = requireUpload(uploadId);
          input = { url: upload.file, headers: "" };
          cleanup = async () => {
            uploads.delete(uploadId);
            await removeFile(upload.file);
          };
        } else {
          const prepared = await manager.prepareMedia(options.source, signal, onProgress);
          input = prepared.input;
          cleanup = prepared.cleanup;
        }
        let probe;
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            probe = await runFfprobe(ffprobe, input, signal);
            break;
          } catch (error) {
            if (signal.aborted || attempt === 1) throw error;
            await new Promise((resolve) => setTimeout(resolve, 900));
          }
        }
        if (!probe.audioStreams)
          throw new SubtitleSyncError(
            "This video has no audio track to sync with.",
            "no_audio",
          );
        if (!probe.durationMs || probe.durationMs < MIN_DURATION_MS)
          throw new SubtitleSyncError(
            "OpenSubtitles Sync works with videos between 1 minute and 6 hours long.",
            "duration_out_of_range",
          );
        if (probe.durationMs > MAX_DURATION_MS)
          throw new SubtitleSyncError(
            "OpenSubtitles Sync works with videos between 1 minute and 6 hours long.",
            "duration_out_of_range",
          );
        const candidates = sparseWindowCandidates(probe.durationMs);
        if (!candidates.length)
          throw new SubtitleSyncError(
            "Could not prepare an audio sample for this video.",
            "sync_failed",
          );
        const windows = [];
        let fingerprint,
          stats,
          coveredMs = 0;
        for (let index = 0; index < candidates.length; index++) {
          if (signal.aborted)
            throw new SubtitleSyncError("Subtitle sync cancelled.", "cancelled");
          const window = candidates[index];
          onProgress?.({
            stage: "listening",
            progress: Math.min(0.95, index / Math.max(1, candidates.length)),
            detail: `${Math.round((window.startMs / 1000))}s`,
          });
          const samples = await runPcmWindow(
            ffmpeg,
            input,
            window.startMs,
            window.endMs - window.startMs,
            signal,
          );
          windows.push({
            startMs: window.startMs,
            endMs: window.endMs,
            chunkDb: windowChunkDecibels(samples),
          });
          coveredMs += window.endMs - window.startMs;
          ({ envelope: fingerprint, stats } = buildEnergyFingerprint({
            durationMs: probe.durationMs,
            windows,
          }));
          if (
            stats.speechRatio > 0.95 &&
            index + 1 < candidates.length
          )
            continue;
          if (
            stats.coveredMs >= probe.durationMs * TARGET_COVERAGE &&
            stats.speechMs >= MIN_SPEECH_MS
          )
            break;
          if (stats.coveredMs >= probe.durationMs * MAX_COVERAGE) break;
        }
        if (!fingerprint || !stats)
          throw new SubtitleSyncError(
            "Could not prepare an audio sample for this video.",
            "sync_failed",
          );
        if (stats.speechRatio < 0.005)
          throw new SubtitleSyncError(
            syncMessages.fingerprint_degenerate,
            "fingerprint_degenerate",
          );
        if (stats.speechRatio > 0.95)
          throw new SubtitleSyncError(
            syncMessages.fingerprint_degenerate,
            "fingerprint_degenerate",
          );
        onProgress?.({
          stage: "listening",
          progress: 1,
          detail: `${Math.round(coveredMs / 1000)}s sampled`,
        });
        const result = await syncSubtitleWithOpenSubtitles({
          subtitleText,
          fingerprint,
          baseUrl,
          fetchImpl,
          signal,
          onProgress,
          userAgent,
        });
        return {
          ...result,
          requestId,
          speechRatio: stats.speechRatio,
          sampledMs: stats.coveredMs,
        };
      } catch (error) {
        if (error instanceof SubtitleSyncError) throw error;
        if (signal.aborted)
          throw new SubtitleSyncError("Subtitle sync cancelled.", "cancelled");
        if (error?.name === "TimeoutError")
          throw new SubtitleSyncError(
            "Reading this video timed out. Try again or choose another source.",
            "timeout",
          );
        throw new SubtitleSyncError(friendlySyncError(error), "sync_failed");
      } finally {
        if (requestId && active.get(requestId) === controller)
          active.delete(requestId);
        await cleanup();
        if (uploadId) await removeFile(path.join(tempDir, uploadId + ".media"));
      }
    },
  };
  return manager;
}
