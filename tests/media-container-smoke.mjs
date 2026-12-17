import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import WebTorrent from "webtorrent";
import { createMediaService } from "../server/media/service.mjs";
import { torrentBridge } from "../server/native/torrent.mjs";
const key = "qa-container-placeholder-not-a-real-key";
const seed = new WebTorrent({
  dht: false,
  tracker: false,
  lsd: false,
  utp: false,
  natUpnp: false,
  natPmp: false,
});
const bytes = await readFile(
  new URL("./fixtures/little-video.mp4", import.meta.url),
);
bytes.name = "original.mp4";
const torrent = await new Promise((resolve, reject) => {
  seed.once("error", reject);
  seed.seed(
    bytes,
    { name: "original.mp4", announce: [], pieceLength: 16384 },
    resolve,
  );
});
if (!seed.listening)
  await new Promise((resolve) => seed.once("listening", resolve));
const service = createMediaService({
  key,
  bridgeFactory: () => {
    const bridge = torrentBridge({ workerProfile: "media-service" });
    return {
      ...bridge,
      start: (hash) => bridge.start(hash, "127.0.0.1:" + seed.torrentPort),
    };
  },
});
await new Promise((resolve) => service.server.listen(0, "127.0.0.1", resolve));
const base = "http://127.0.0.1:" + service.server.address().port;
const post = async (route, data) =>
  (
    await fetch(base + route, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + key,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(data),
    })
  ).json();
try {
  let session = await post("/v1/sessions", {
    infoHash: torrent.infoHash,
    fileIdx: 0,
  });
  for (
    let i = 0;
    i < 20 && session.state !== "ready" && session.state !== "error";
    i++
  )
    session = await post("/v1/session", {
      ...session,
      operation: "status",
      wait: true,
      state: session.state,
    });
  assert.equal(session.state, "ready", session.message);
  assert.match(session.source, /file\.mp4/);
  const response = await fetch(session.source, {
    headers: { Range: "bytes=0-63" },
  });
  assert.equal(response.status, 206);
  assert.deepEqual(
    Buffer.from(await response.arrayBuffer()),
    bytes.subarray(0, 64),
  );
  await post("/v1/session", { ...session, operation: "delete" });
  assert.equal(service.stats().sessions, 0);
  console.log(
    "Container smoke passed: isolated torrent → real ffprobe → MP4 byte ranges → cleanup.",
  );
} finally {
  await service.close();
  await new Promise((resolve) => seed.destroy(resolve));
}
