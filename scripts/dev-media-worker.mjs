// Deterministic QA only: a locally seeded original film, real Worker relay and real FFmpeg.
import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import WebTorrent from "webtorrent";
import { torrentBridge } from "../server/native/torrent.mjs";
import { createMediaService } from "../server/media/service.mjs";
const directory = path.resolve("tests/fixtures/player-generated");
await mkdir(directory, { recursive: true });
const filename = path.join(directory, "mochi-service-original.mkv");
execFileSync("ffmpeg", [
  "-hide_banner",
  "-loglevel",
  "error",
  "-y",
  "-f",
  "lavfi",
  "-i",
  "testsrc2=size=1280x720:rate=30",
  "-f",
  "lavfi",
  "-i",
  "sine=frequency=440:sample_rate=48000",
  "-f",
  "lavfi",
  "-i",
  "sine=frequency=880:sample_rate=48000",
  "-t",
  "24",
  "-map",
  "0:v",
  "-map",
  "1:a",
  "-map",
  "2:a",
  "-metadata:s:a:0",
  "language=eng",
  "-metadata:s:a:1",
  "language=jpn",
  "-c:v",
  "libx264",
  "-preset",
  "ultrafast",
  "-threads",
  "2",
  "-c:a",
  "aac",
  filename,
]);
const seed = new WebTorrent({
  dht: false,
  tracker: false,
  lsd: false,
  utp: false,
  natUpnp: false,
  natPmp: false,
});
const torrent = await new Promise((resolve, reject) => {
  seed.once("error", reject);
  seed.seed(filename, { announce: [], pieceLength: 16384 }, resolve);
});
if (!seed.listening)
  await new Promise((resolve) => seed.once("listening", resolve));
const qaPort = process.env.MOCHI_QA_PORT || "8795";
const service = createMediaService({
  key: "qa-placeholder-media-service-key-not-secret",
  origins: ["http://127.0.0.1:" + qaPort],
  bridgeFactory: () => {
    const bridge = torrentBridge({ workerProfile: "media-service" });
    return {
      ...bridge,
      start: (hash) => bridge.start(hash, "127.0.0.1:" + seed.torrentPort),
    };
  },
});
await new Promise((resolve) => service.server.listen(0, "127.0.0.1", resolve));
process.env.MOCHI_MEDIA_SERVICE_URL =
  "http://127.0.0.1:" + service.server.address().port;
process.env.MOCHI_MEDIA_SERVICE_KEY =
  "qa-placeholder-media-service-key-not-secret";
await writeFile(
  path.join(directory, "service-qa.json"),
  JSON.stringify({
    infoHash: torrent.infoHash,
    filename: path.basename(filename),
  }),
);
await import("./dev-worker.mjs");
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => void service.close().then(() => seed.destroy()));
