import { readFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import WebTorrent from "webtorrent";
import { createMediaService } from "../server/media/service.mjs";
import { torrentBridge } from "../server/native/torrent.mjs";
const filename = path.resolve(
    "tests/fixtures/player-generated/mochi-service-original.mkv",
  ),
  key = "qa-startup-benchmark-placeholder-key";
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
const post = async (route, p) =>
  (
    await fetch(base + route, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + key,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(p),
    })
  ).json();
const samples = [];
try {
  for (let run = 0; run < 3; run++)
    for (const strategy of ["poll-1s", "state-wait"]) {
      const born = performance.now();
      let session = await post("/v1/sessions", {
          infoHash: torrent.infoHash,
          fileIdx: 0,
        }),
        requests = 1;
      while (session.state !== "ready" && session.state !== "error") {
        if (strategy === "poll-1s")
          await new Promise((resolve) => setTimeout(resolve, 1000));
        session = await post("/v1/session", {
          id: session.id,
          token: session.token,
          operation: "status",
          wait: strategy === "state-wait",
          state: session.state,
        });
        requests++;
      }
      if (session.state !== "ready") throw Error("Startup benchmark failed.");
      samples.push({
        strategy,
        run,
        observedReadyMs: performance.now() - born,
        controlRequests: requests,
      });
      console.log(JSON.stringify(samples.at(-1)));
      await post("/v1/session", { ...session, operation: "delete" });
    }
  await mkdir("audit-reports", { recursive: true });
  await writeFile(
    "audit-reports/media-startup-benchmarks.json",
    JSON.stringify(
      {
        conditions: {
          node: process.version,
          cpu: os.cpus()[0]?.model,
          runs: 3,
          source:
            "Same original 24-second 720p/30fps two-audio MKV, seeded from a loopback peer",
          comparison:
            "One-second status polling versus bounded state-change waits; same service/metadata/probe path",
          limits:
            "Observed service readiness, not first video frame. Sequential paired runs on a shared runner; no public-peer, production TLS or cold OS-cache claim.",
        },
        samples,
      },
      null,
      2,
    ),
  );
} finally {
  await service.close();
  await new Promise((resolve) => seed.destroy(resolve));
}
