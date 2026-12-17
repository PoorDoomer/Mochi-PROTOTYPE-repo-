import http from "node:http";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { mkdtemp, mkdir, rm, stat, rename } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import os from "node:os";
import path from "node:path";
import { torrentBridge } from "../native/torrent.mjs";
import { body } from "../security.mjs";
import {
  torrentRequest,
  selectFile,
  directCompatible,
  vodPlaylist,
  RENDITIONS,
  SEGMENT_SECONDS,
  renditionSize,
  segmentCount,
} from "./policy.mjs";
import { probeMedia, encodeSegment } from "./transcode.mjs";
import { createMonitoring, monitoringEnabled } from "../monitoring.mjs";

const equal = (a, b) => {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const left = Buffer.from(a),
    right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
};
const identifier = (value) =>
  typeof value === "string" && /^[a-f0-9]{48}$/.test(value);
export function createMediaService({
  key,
  publicUrl,
  origins = [],
  maxSessions = 4,
  maxEncoders = 2,
  idleMs = 5 * 60000,
  lifetimeMs = 8 * 3600000,
  cacheBytes = 64 * 1024 * 1024,
  bridgeFactory = () => torrentBridge({ workerProfile: "media-service" }),
  probe = probeMedia,
  encode = encodeSegment,
  monitoring,
} = {}) {
  if (typeof key !== "string" || key.length < 32)
    throw Error(
      "Set a server-only media service key of at least 32 characters.",
    );
  if (
    !Number.isInteger(maxSessions) ||
    maxSessions < 1 ||
    maxSessions > 32 ||
    !Number.isInteger(maxEncoders) ||
    maxEncoders < 1 ||
    maxEncoders > 8
  )
    throw Error("Invalid media service capacity.");
  const sessions = new Map(),
    admissions = new Map(),
    cancelled = new Map();
  const monitor =
    monitoring ||
    createMonitoring({
      enabled: monitoringEnabled(process.env),
      service: "mochi-media",
      version: "1",
    });
  const startedAt = Date.now();
  let encoders = 0,
    closing = false;
  const encodedQueue = [];
  const acquire = (signal) =>
    new Promise((resolve, reject) => {
      if (signal.aborted) {
        reject(Error("Media operation cancelled."));
        return;
      }
      const entry = { resolve, reject, signal, abort: null };
      entry.abort = () => {
        const index = encodedQueue.indexOf(entry);
        if (index >= 0) encodedQueue.splice(index, 1);
        reject(Error("Media operation cancelled."));
      };
      signal.addEventListener("abort", entry.abort, { once: true });
      encodedQueue.push(entry);
      drain();
    });
  function drain() {
    while (encoders < maxEncoders && encodedQueue.length) {
      const entry = encodedQueue.shift();
      entry.signal.removeEventListener("abort", entry.abort);
      if (entry.signal.aborted) {
        entry.reject(Error("Media operation cancelled."));
        continue;
      }
      encoders++;
      let returned = false;
      entry.resolve(() => {
        if (returned) return;
        returned = true;
        encoders--;
        drain();
      });
    }
  }
  const mediaUrl = (session, file) =>
    `${publicUrl || "http://127.0.0.1:" + server.address().port}/v1/media/${session.id}/${file}?token=${session.streamToken}`;
  const snapshot = (session) => ({
    id: session.id,
    token: session.token,
    state: session.state,
    message: session.message || "",
    files: session.files || [],
    selectedIndex: session.selected?.index,
    duration: session.info?.duration,
    audio: session.info?.audio || [],
    audioIndex: session.audioIndex,
    source:
      session.state === "ready"
        ? mediaUrl(
            session,
            session.direct
              ? "file.mp4"
              : `master-${session.audioIndex ?? "none"}.m3u8`,
          )
        : undefined,
    hlsSource:
      session.state === "ready"
        ? mediaUrl(session, `master-${session.audioIndex ?? "none"}.m3u8`)
        : undefined,
  });
  const state = (session, value) => {
    session.state = value;
    for (const notify of [...session.waiters]) notify();
  };
  const waitState = (session, expected, signal) =>
    new Promise((resolve, reject) => {
      if (session.state !== expected || session.disposed) {
        resolve();
        return;
      }
      if (session.waiters.size >= 2) {
        const error = Error("Too many simultaneous status waits.");
        error.status = 429;
        reject(error);
        return;
      }
      const done = (error) => {
        clearTimeout(timer);
        session.waiters.delete(changed);
        signal.removeEventListener("abort", aborted);
        session.controller.signal.removeEventListener("abort", aborted);
        error ? reject(error) : resolve();
      };
      const changed = () => done(),
        aborted = () => done(Error("Playback session closed."));
      const timer = setTimeout(changed, 8000);
      session.waiters.add(changed);
      signal.addEventListener("abort", aborted, { once: true });
      session.controller.signal.addEventListener("abort", aborted, {
        once: true,
      });
      if (signal.aborted || session.disposed) aborted();
    });
  async function dispose(session) {
    if (session.disposed) return;
    session.disposed = true;
    sessions.delete(session.id);
    session.controller.abort();
    session.bridge.stop();
    for (const job of session.jobs.values()) job.controller.abort();
    await Promise.allSettled(
      [...session.jobs.values()].map((job) => job.promise),
    );
    if (session.directory)
      await rm(session.directory, { recursive: true, force: true });
  }
  async function prepare(session, file) {
    if (session.disposed) return;
    state(session, "probing");
    session.selected = file;
    try {
      session.input = session.bridge.input(file.index);
      const info = await probe(session.input, session.controller.signal);
      if (session.disposed) return;
      session.info = info;
      session.audioIndex = info.audio[0]?.index;
      session.direct =
        !session.request.forceHls &&
        directCompatible(file, info, session.request.supportedCodecs);
      session.directory = await mkdtemp(path.join(os.tmpdir(), "mochi-media-"));
      if (session.disposed) {
        await rm(session.directory, { recursive: true, force: true });
        return;
      }
      state(session, "ready");
    } catch (error) {
      if (!session.disposed) {
        session.message = error.message;
        state(session, "error");
        session.bridge.stop();
      }
    }
  }
  async function start(session) {
    try {
      const result = await session.bridge.start(session.request.infoHash);
      if (session.disposed) return;
      session.bridgeToken = result.token;
      session.files = result.files;
      const file = selectFile(result.files, session.request);
      if (file) await prepare(session, file);
      else state(session, "choose-file");
    } catch (error) {
      if (!session.disposed) {
        session.message = error.message;
        state(session, "error");
        session.bridge.stop();
      }
    }
  }
  async function segment(session, height, audioIndex, index, signal) {
    const rendition = RENDITIONS.find((r) => r.height === height);
    if (
      !rendition ||
      !Number.isSafeInteger(index) ||
      index < 0 ||
      index >= segmentCount(session.info.duration) ||
      (audioIndex !== undefined &&
        !session.info.audio.some((a) => a.index === audioIndex))
    )
      throw Error("Invalid media segment.");
    const cacheKey = `${height}-${audioIndex ?? "none"}-${index}`,
      filename = path.join(session.directory, cacheKey + ".ts");
    if (session.cache.has(cacheKey)) {
      const item = session.cache.get(cacheKey);
      session.cache.delete(cacheKey);
      session.cache.set(cacheKey, item);
      return filename;
    }
    let job = session.jobs.get(cacheKey);
    if (job?.controller.signal.aborted) {
      await job.promise.catch(() => {});
      if (session.disposed || signal.aborted)
        throw Error("Media operation cancelled.");
      return segment(session, height, audioIndex, index, signal);
    }
    if (!job) {
      if (session.jobs.size >= 6) {
        const error = Error("Media service is busy. Retry shortly.");
        error.status = 429;
        throw error;
      }
      job = { controller: new AbortController(), waiters: 0, promise: null };
      const temp = filename + ".partial";
      job.promise = (async () => {
        const release = await acquire(job.controller.signal);
        try {
          await encode(session.input, session.info, {
            index,
            height,
            bitrate: rendition.bitrate,
            audioIndex,
            output: temp,
            signal: job.controller.signal,
          });
          if (session.disposed || job.controller.signal.aborted)
            throw Error("Media operation cancelled.");
          const size = (await stat(temp)).size;
          if (size <= 0 || size > 4 * 1024 * 1024)
            throw Error("Encoded segment exceeds its resource limit.");
          await rename(temp, filename);
          session.cache.set(cacheKey, { size, path: filename });
          session.cacheSize += size;
          session.stats.encoded++;
          for (const [oldKey, item] of session.cache) {
            if (session.cacheSize <= cacheBytes) break;
            if (oldKey === cacheKey || session.readers.has(oldKey)) continue;
            session.cache.delete(oldKey);
            session.cacheSize -= item.size;
            await rm(item.path, { force: true });
          }
          return filename;
        } finally {
          release();
          await rm(temp, { force: true });
        }
      })().finally(() => session.jobs.delete(cacheKey));
      // A cancelled client must never leave an unobserved rejection.
      job.promise.catch(() => {});
      session.jobs.set(cacheKey, job);
    } else session.stats.deduplicated++;
    job.waiters++;
    return new Promise((resolve, reject) => {
      let done = false;
      const finish = (error, value) => {
        if (done) return;
        done = true;
        signal.removeEventListener("abort", abort);
        job.waiters--;
        if (!job.waiters && !session.cache.has(cacheKey))
          job.controller.abort();
        error ? reject(error) : resolve(value);
      };
      const abort = () => finish(Error("Media operation cancelled."));
      signal.addEventListener("abort", abort, { once: true });
      if (signal.aborted) {
        abort();
        return;
      }
      job.promise.then(
        (value) => finish(null, value),
        (error) => finish(error),
      );
    });
  }
  const server = http.createServer(async (req, res) => {
    const started = Date.now();
    const abort = new AbortController();
    res.on("close", () => {
      if (!res.writableEnded) abort.abort();
    });
    res.on("finish", () => {
      const route = monitor.request(
        req.method,
        (req.url || "/").split("?")[0],
        res.statusCode,
        Date.now() - started,
      );
      if (res.statusCode >= 500)
        monitor.log("error", "media.request", {
          method: req.method,
          route,
          status: res.statusCode,
        });
    });
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Cache-Control", "no-store");
    const origin = req.headers.origin;
    if (origin && origins.includes(origin)) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Vary", "Origin");
      res.setHeader("Access-Control-Allow-Methods", "GET,HEAD,OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Range");
      res.setHeader(
        "Access-Control-Expose-Headers",
        "Content-Range,Accept-Ranges,Content-Length",
      );
    }
    const json = (value, status = 200) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(value));
    };
    try {
      const url = new URL(req.url, "http://localhost");
      if (req.method === "OPTIONS") {
        res.writeHead(origin && origins.includes(origin) ? 204 : 403).end();
        return;
      }
      if (url.pathname === "/health" && req.method === "GET") {
        json({
            ...monitor.health({ sessions: sessions.size <= maxSessions ? "ok" : "degraded" }),
            service: "Mochi media",
          version: 1,
          sessions: sessions.size,
          capacity: maxSessions,
        });
        return;
      }
      const media = /^\/v1\/media\/([a-f0-9]{48})\/([^/]+)$/.exec(url.pathname);
      if (media) {
        if (!["GET", "HEAD"].includes(req.method)) {
          json({ error: "Method not allowed." }, 405);
          return;
        }
        const session = sessions.get(media[1]);
        if (
          !session ||
          !equal(url.searchParams.get("token"), session.streamToken)
        ) {
          json({ error: "Invalid or expired media session." }, 403);
          return;
        }
        if (origin && !origins.includes(origin)) {
          json({ error: "Origin not allowed." }, 403);
          return;
        }
        if (session.state !== "ready") {
          json({ error: "Media is not ready." }, 409);
          return;
        }
        session.touched = Date.now();
        const file = media[2];
        if (file === "file.mp4" && session.direct) {
          const request = new Request(
            "http://127.0.0.1:1/api/native-torrent/stream?token=" +
              session.bridgeToken +
              "&index=" +
              session.selected.index,
            {
              method: req.method,
              signal: abort.signal,
              headers: req.headers.range ? { Range: req.headers.range } : {},
            },
          );
          const response = await session.bridge.handle(request);
          if (!response) throw Error("The torrent source is unavailable.");
          res.writeHead(response.status, Object.fromEntries(response.headers));
          if (req.method === "HEAD" || !response.body) {
            res.end();
            return;
          }
          await pipeline(Readable.fromWeb(response.body), res, {
            signal: abort.signal,
          });
          return;
        }
        const master = /^master-(none|\d+)\.m3u8$/.exec(file);
        if (master) {
          const cap = url.searchParams.has("maxHeight")
            ? Number(url.searchParams.get("maxHeight"))
            : 720;
          if (![360, 720].includes(cap)) throw Error("Invalid rendition cap.");
          const audio = master[1];
          if (
            audio !== "none" &&
            !session.info.audio.some((a) => a.index === Number(audio))
          )
            throw Error("Unknown audio track.");
          const content =
            "#EXTM3U\n#EXT-X-VERSION:3\n" +
            RENDITIONS.filter(
              (r, i) =>
                r.height <= cap &&
                (!i || session.info.video.height > RENDITIONS[i - 1].height),
            )
              .map((r) => {
                const size = renditionSize(session.info.video, r.height);
                return `#EXT-X-STREAM-INF:BANDWIDTH=${r.bandwidth},RESOLUTION=${size.width}x${size.height},CODECS="avc1.4d401f${audio === "none" ? "" : ",mp4a.40.2"}"\n${mediaUrl(session, `${r.height}-${audio}.m3u8`)}\n`;
              })
              .join("");
          res.writeHead(200, {
            "Content-Type": "application/vnd.apple.mpegurl",
          });
          res.end(req.method === "HEAD" ? undefined : content);
          return;
        }
        const variant = /^(360|720)-(none|\d+)\.m3u8$/.exec(file),
          chunk = /^(360|720)-(none|\d+)-(\d+)\.ts$/.exec(file);
        if (variant) {
          const audio = variant[2] === "none" ? undefined : Number(variant[2]);
          if (
            audio !== undefined &&
            !session.info.audio.some((a) => a.index === audio)
          )
            throw Error("Unknown audio track.");
          const content = vodPlaylist(session.info.duration, (index) =>
            mediaUrl(session, `${variant[1]}-${variant[2]}-${index}.ts`),
          );
          res.writeHead(200, {
            "Content-Type": "application/vnd.apple.mpegurl",
          });
          res.end(req.method === "HEAD" ? undefined : content);
          return;
        }
        if (chunk) {
          if (req.method === "HEAD") {
            json({ error: "Use GET for on-demand segments." }, 405);
            return;
          }
          const cacheKey = chunk[1] + "-" + chunk[2] + "-" + Number(chunk[3]);
          session.readers.set(
            cacheKey,
            (session.readers.get(cacheKey) || 0) + 1,
          );
          try {
            const filename = await segment(
              session,
              Number(chunk[1]),
              chunk[2] === "none" ? undefined : Number(chunk[2]),
              Number(chunk[3]),
              abort.signal,
            );
            const size = (await stat(filename)).size;
            res.writeHead(200, {
              "Content-Type": "video/mp2t",
              "Content-Length": size,
            });
            await pipeline(createReadStream(filename), res, {
              signal: abort.signal,
            });
          } finally {
            const count = session.readers.get(cacheKey) - 1;
            count
              ? session.readers.set(cacheKey, count)
              : session.readers.delete(cacheKey);
          }
          return;
        }
        json({ error: "Unknown media resource." }, 404);
        return;
      }
      if (!equal(req.headers.authorization, "Bearer " + key)) {
        json({ error: "Unauthorized." }, 401);
        return;
      }
      if (url.pathname === "/v1/status" && req.method === "GET") {
        json({
          sessions: sessions.size,
          capacity: maxSessions,
          encoders,
          queued: encodedQueue.length,
            uptimeSeconds: Math.round((Date.now() - startedAt) / 1000),
            metrics: monitor.snapshot(),
          });
        return;
      }
      if (req.method !== "POST") {
        json({ error: "Method not allowed." }, 405);
        return;
      }
      const payload = await body(
        new Request("http://localhost" + url.pathname, {
          method: "POST",
          body: Readable.toWeb(req),
          duplex: "half",
        }),
      );
      if (url.pathname === "/v1/sessions") {
        const request = torrentRequest(payload);
        if (
          (payload.id !== undefined || payload.token !== undefined) &&
          (!identifier(payload.id) ||
            !/^[a-f0-9]{64}$/.test(payload.token || ""))
        )
          throw Error("Invalid playback lease.");
        if (payload.id && cancelled.has(payload.id + ":" + payload.token)) {
          json({ error: "Playback creation was cancelled." }, 409);
          return;
        }
        if (payload.id && sessions.has(payload.id)) {
          json({ error: "Playback lease already exists." }, 409);
          return;
        }
        const client = payload.client || "operator";
        if (client !== "operator" && !/^[a-f0-9]{64}$/.test(client))
          throw Error("Invalid client identifier.");
        const now = Date.now(),
          admission = admissions.get(client);
        if (admission && now - admission.at < 60000 && admission.count >= 10) {
          json(
            { error: "Too many new playback sessions. Retry in a minute." },
            429,
          );
          return;
        }
        if (
          [...sessions.values()].filter((s) => s.client === client).length >= 2
        ) {
          json(
            {
              error: "Close another playback session before opening a new one.",
            },
            429,
          );
          return;
        }
        if (closing || sessions.size >= maxSessions) {
          json(
            { error: "The media service is at capacity. Retry shortly." },
            429,
          );
          return;
        }
        if (!admission && admissions.size >= 1000) {
          json({ error: "The media service is busy. Retry shortly." }, 429);
          return;
        }
        admissions.set(
          client,
          admission && now - admission.at < 60000
            ? { at: admission.at, count: admission.count + 1 }
            : { at: now, count: 1 },
        );
        const session = {
          id: payload.id || randomBytes(24).toString("hex"),
          token: payload.token || randomBytes(32).toString("hex"),
          streamToken: randomBytes(32).toString("hex"),
          client,
          state: "metadata",
          request,
          bridge: bridgeFactory(),
          controller: new AbortController(),
          jobs: new Map(),
          cache: new Map(),
          cacheSize: 0,
          readers: new Map(),
          born: Date.now(),
          touched: Date.now(),
          stats: { encoded: 0, deduplicated: 0 },
          waiters: new Set(),
        };
        sessions.set(session.id, session);
        void start(session);
        json(snapshot(session), 201);
        return;
      }
      if (url.pathname === "/v1/session") {
        if (!identifier(payload.id)) throw Error("Invalid session identifier.");
        const session = sessions.get(payload.id);
        if (
          !session &&
          payload.operation === "delete" &&
          /^[a-f0-9]{64}$/.test(payload.token || "")
        ) {
          if (cancelled.size >= 1000) {
            json({ error: "Too many pending cancellations." }, 429);
            return;
          }
          cancelled.set(payload.id + ":" + payload.token, Date.now() + 60000);
          json({ deleted: true });
          return;
        }
        if (!session || !equal(payload.token, session.token)) {
          json({ error: "Invalid or expired media session." }, 403);
          return;
        }
        session.touched = Date.now();
        if (payload.operation === "delete") {
          cancelled.set(session.id + ":" + session.token, Date.now() + 60000);
          await dispose(session);
          json({ deleted: true });
          return;
        }
        if (payload.operation === "select") {
          if (session.state !== "choose-file")
            throw Error("File selection is not available.");
          const file = selectFile(
            session.files,
            torrentRequest({
              infoHash: session.request.infoHash,
              fileIdx: payload.fileIdx,
            }),
          );
          if (!file) throw Error("Select the intended file.");
          void prepare(session, file);
        } else if (payload.operation === "audio") {
          if (
            session.state !== "ready" ||
            !session.info.audio.some((a) => a.index === payload.audioIndex)
          )
            throw Error("Unknown audio track.");
          session.audioIndex = payload.audioIndex;
          session.direct = false;
        } else if (payload.operation !== "status")
          throw Error("Unknown session operation.");
        if (
          payload.operation === "status" &&
          payload.wait &&
          ["metadata", "probing"].includes(payload.state)
        )
          await waitState(session, payload.state, abort.signal);
        json(snapshot(session));
        return;
      }
      json({ error: "Not found." }, 404);
    } catch (error) {
      if (res.destroyed) return;
      if (res.headersSent) {
        res.destroy();
        return;
      }
      json(
        { error: error.message || "Media request failed." },
        error.status || 400,
      );
    }
  });
  // HTTP resource exhaustion is bounded independently from FFmpeg deadlines.
  server.requestTimeout = 15000;
  server.headersTimeout = 10000;
  server.keepAliveTimeout = 5000;
  const timer = setInterval(
    () => {
      const now = Date.now();
      for (const session of sessions.values())
        if (
          now - session.touched >
            (session.state === "error" ? Math.min(idleMs, 30000) : idleMs) ||
          now - session.born > lifetimeMs
        )
          void dispose(session);
      for (const [client, entry] of admissions)
        if (now - entry.at > 60000) admissions.delete(client);
      for (const [lease, expires] of cancelled)
        if (now > expires) cancelled.delete(lease);
    },
    Math.min(idleMs, 10000),
  );
  timer.unref();
  server.maxConnections = 128;
  return {
    server,
    monitoring: monitor,
    async close() {
      closing = true;
      clearInterval(timer);
      await Promise.allSettled([...sessions.values()].map(dispose));
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
    stats() {
      return {
        sessions: sessions.size,
        encoders,
        queued: encodedQueue.length,
        cacheBytes: [...sessions.values()].reduce((n, s) => n + s.cacheSize, 0),
        encoded: [...sessions.values()].reduce(
          (n, s) => n + s.stats.encoded,
          0,
        ),
        deduplicated: [...sessions.values()].reduce(
          (n, s) => n + s.stats.deduplicated,
          0,
        ),
      };
    },
  };
}
