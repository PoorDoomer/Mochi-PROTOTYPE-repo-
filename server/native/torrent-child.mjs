import http from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { randomBytes } from "node:crypto";
import WebTorrent from "webtorrent";
const token = randomBytes(32).toString("hex");
let client, torrent, directory, timer, server, stopping;
const streams = new Set();
const stop = () =>
  (stopping ||= (async () => {
    clearTimeout(timer);
    for (const stream of streams) stream.destroy();
    server?.closeAllConnections();
    if (client) await new Promise((r) => client.destroy(() => r()));
    await new Promise((r) => server?.close(() => r()) || r());
    if (directory) await rm(directory, { recursive: true, force: true });
  })());
process.on("message", async (message) => {
  if (message.type === "stop") {
    await stop();
    process.exit(0);
  }
  if (message.type !== "start" || client) return;
  try {
    if (!/^[a-f0-9]{40}$/i.test(message.hash)) throw Error("Invalid infoHash.");
    directory = await mkdtemp(path.join(os.tmpdir(), "mochi-torrent-"));
    client = new WebTorrent({
      blocklist: message.testPeer
        ? []
        : [
            { start: "0.0.0.0", end: "0.255.255.255" },
            { start: "10.0.0.0", end: "10.255.255.255" },
            { start: "127.0.0.0", end: "127.255.255.255" },
            { start: "169.254.0.0", end: "169.254.255.255" },
            { start: "172.16.0.0", end: "172.31.255.255" },
            { start: "192.168.0.0", end: "192.168.255.255" },
            { start: "100.64.0.0", end: "100.127.255.255" },
            { start: "198.18.0.0", end: "198.19.255.255" },
            { start: "224.0.0.0", end: "255.255.255.255" },
            { start: "::", end: "::ffff:ffff" },
            { start: "::ffff:0:0", end: "::ffff:ffff:ffff" },
            { start: "ff00::", end: "ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff" },
            { start: "fc00::", end: "fdff:ffff:ffff:ffff:ffff:ffff:ffff:ffff" },
            { start: "fe80::", end: "febf:ffff:ffff:ffff:ffff:ffff:ffff:ffff" },
          ],
      dht: !message.testPeer,
      tracker: false,
      lsd: false,
      utp: false,
      natUpnp: false,
      natPmp: false,
      maxConns: 20,
      downloadLimit: 20 * 1024 * 1024,
      uploadLimit: 1024 * 1024,
      webSeeds: false,
    });
    client.on("error", (e) => process.send?.({ error: e.message }));
    timer = setTimeout(() => {
      process.send?.({
        error: "No torrent metadata arrived. Try another stream.",
      });
      void stop().then(() => process.exit(1));
    }, 90000);
    torrent = client.add("magnet:?xt=urn:btih:" + message.hash, {
      path: directory,
      storeCacheSlots: 4,
      deselect: true,
      destroyStoreOnDestroy: true,
    });
    torrent.on("error", (e) => process.send?.({ error: e.message }));
    if (message.testPeer && /^127\.0\.0\.1:\d+$/.test(message.testPeer))
      torrent.once("infoHash", () => torrent.addPeer(message.testPeer));
    torrent.once("metadata", async () => {
      clearTimeout(timer);
      const media = message.profile === "media-service";
      if (
        torrent.length > (media ? 20 : 2) * 1024 * 1024 * 1024 ||
        torrent.files.length > (media ? 1000 : 100) ||
        torrent.pieceLength > 8 * 1024 * 1024 ||
        torrent.files.some(
          (f) =>
            f.path.split(/[\/\\]/).some((part) => part === "..") ||
            path.isAbsolute(f.path) ||
            path.win32.isAbsolute(f.path) ||
            /[\u0000-\u001f]/.test(f.path),
        )
      )
        throw Error(
          "Torrent exceeds its resource limit or has an unsafe path.",
        );
      const files = torrent.files
        .map((f, index) => ({
          index,
          name: f.name,
          path: f.path,
          size: f.length,
        }))
        .filter(
          (f) =>
            f.size > 0 &&
            (media
              ? /\.(mp4|webm|m4v|mkv|mov|avi)$/i
              : /\.(mp4|webm|m4v)$/i
            ).test(f.name),
        );
      if (!files.length)
        throw Error(
          "Choose a torrent containing a browser-playable MP4 or WebM.",
        );
      server = http.createServer((req, res) => {
        const host = "127.0.0.1:" + server.address().port;
        if (
          req.headers.host !== host ||
          req.headers["x-mochi-native-token"] !== token ||
          !["GET", "HEAD"].includes(req.method)
        ) {
          res.writeHead(403);
          res.end();
          return;
        }
        const index = Number(
            new URL(req.url, "http://" + host).searchParams.get("index"),
          ),
          file = torrent.files[index];
        if (!files.some((f) => f.index === index) || !file) {
          res.writeHead(404);
          res.end();
          return;
        }
        let start = 0,
          end = file.length - 1,
          status = 200;
        if (req.headers.range) {
          const match = /^bytes=(\d*)-(\d*)$/i.exec(req.headers.range);
          if (!match || (!match[1] && !match[2])) {
            res.writeHead(416, { "Content-Range": "bytes */" + file.length });
            res.end();
            return;
          }
          if (!match[1]) {
            const suffix = Number(match[2]);
            if (!Number.isSafeInteger(suffix) || suffix <= 0) {
              res.writeHead(416, { "Content-Range": "bytes */" + file.length });
              res.end();
              return;
            }
            start = Math.max(0, file.length - suffix);
          } else {
            start = Number(match[1]);
            end = match[2] ? Number(match[2]) : end;
          }
          if (
            !Number.isSafeInteger(start) ||
            !Number.isSafeInteger(end) ||
            start > end ||
            start >= file.length
          ) {
            res.writeHead(416, { "Content-Range": "bytes */" + file.length });
            res.end();
            return;
          }
          end = Math.min(end, file.length - 1);
          status = 206;
        }
        if (req.method === "GET" && streams.size >= 4) {
          res.writeHead(429, { "Retry-After": "1" });
          res.end();
          return;
        }
        res.writeHead(status, {
          "Content-Type": file.name.toLowerCase().endsWith(".webm")
            ? "video/webm"
            : "video/mp4",
          "Content-Length": end - start + 1,
          "Accept-Ranges": "bytes",
          "Cache-Control": "no-store",
          ...(status === 206
            ? { "Content-Range": `bytes ${start}-${end}/${file.length}` }
            : {}),
        });
        if (req.method === "HEAD") {
          res.end();
          return;
        }
        const stream = file.createReadStream({ start, end });
        streams.add(stream);
        stream.on("error", () => res.destroy());
        stream.once("close", () => {
          streams.delete(stream);
          if (!res.writableEnded) res.destroy();
        });
        stream.pipe(res);
        res.on("close", () => {
          if (!res.writableEnded) stream.destroy();
        });
      });
      await new Promise((r) => server.listen(0, "127.0.0.1", r));
      process.send?.({
        ready: true,
        url: "http://127.0.0.1:" + server.address().port,
        token,
        files,
      });
      timer = setTimeout(
        () => void stop().then(() => process.exit(0)),
        (media ? 8 : 2) * 60 * 60 * 1000,
      );
    });
  } catch (e) {
    process.send?.({ error: e.message });
    await stop();
    process.exit(1);
  }
});
process.on("disconnect", () => void stop().then(() => process.exit(0)));
process.on("uncaughtException", (e) => {
  process.send?.({ error: e.message });
  void stop().then(() => process.exit(1));
});
