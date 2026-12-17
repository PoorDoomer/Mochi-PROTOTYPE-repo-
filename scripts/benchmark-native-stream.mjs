import WebTorrent from "webtorrent";
import { torrentBridge, nativeWorker } from "../server/native/torrent.mjs";
import { readFile, writeFile } from "node:fs/promises";
import { performance } from "node:perf_hooks";
import { spawn, fork } from "node:child_process";
import path from "node:path";
const seed = new WebTorrent({
  dht: false,
  tracker: false,
  lsd: false,
  utp: false,
  natUpnp: false,
  natPmp: false,
});
const bytes = await readFile("tests/fixtures/little-video.mp4");
bytes.name = "little.mp4";
const torrent = await new Promise((resolve, reject) => {
  seed.once("error", reject);
  seed.seed(
    bytes,
    { name: "little.mp4", announce: [], pieceLength: 16384 },
    resolve,
  );
});
if (!seed.listening) await new Promise((r) => seed.once("listening", r));
const rows = {};
try {
  const nativeOS = { win32: "win", darwin: "mac", linux: "linux" }[
    process.platform
  ];
  const nativeBinary =
    process.env.MOCHI_NATIVE_STREAM_BINARY ||
    path.resolve(
      "desktop/native",
      nativeOS,
      process.arch,
      "mochi-stream" + (process.platform === "win32" ? ".exe" : ""),
    );
  const engines = [
    ["legacy", undefined],
    ["mochi", nativeBinary],
  ];
  const samples = { legacy: [], mochi: [] };
  for (let i = 0; i < 21; i++)
    for (const [label, engineBinary] of i % 2
      ? [...engines].reverse()
      : engines) {
      const exits = [];
      const track = (child) => {
        exits.push(new Promise((resolve) => child.once("exit", resolve)));
        return child;
      };
      const spawnWorker = engineBinary
        ? nativeWorker(engineBinary, (...args) => track(spawn(...args)))
        : (...args) => track(fork(...args));
      const bridge = torrentBridge({ spawnWorker });
      const start = performance.now();
      try {
        const session = await bridge.start(
          torrent.infoHash,
          "127.0.0.1:" + seed.torrentPort,
        );
        const metadata = performance.now();
        const response = await bridge.handle(
          new Request(
            "http://127.0.0.1:9999/api/native-torrent/stream?token=" +
              session.token +
              "&index=" +
              session.files[0].index,
            { headers: { Range: "bytes=0-1023" } },
          ),
        );
        if (response.status !== 206) throw Error("Range failed");
        const chunk = Buffer.from(await response.arrayBuffer());
        if (!chunk.equals(bytes.subarray(0, 1024))) throw Error("Mismatch");
        const first = performance.now();
        const seek = await bridge.handle(
          new Request(
            "http://127.0.0.1:9999/api/native-torrent/stream?token=" +
              session.token +
              "&index=" +
              session.files[0].index,
            { headers: { Range: "bytes=-64" } },
          ),
        );
        if (
          !Buffer.from(await seek.arrayBuffer()).equals(
            bytes.subarray(bytes.length - 64),
          )
        )
          throw Error("Seek mismatch");
        if (i > 0)
          samples[label].push({
            metadata: metadata - start,
            firstBytes: first - start,
            seek: performance.now() - first,
          });
      } finally {
        bridge.stop();
        await Promise.allSettled(exits);
      }
    }
  for (const [label] of engines) {
    const runs = samples[label];
    const q = (key, p) =>
      runs.map((r) => r[key]).sort((a, b) => a - b)[
        Math.ceil(runs.length * p) - 1
      ];
    rows[label] = {
      samples: runs.length,
      metadataP50: q("metadata", 0.5),
      firstBytesP50: q("firstBytes", 0.5),
      firstBytesP95: q("firstBytes", 0.95),
      seekP95: q("seek", 0.95),
    };
  }
  const report = {
    fixture: "little-video.mp4",
    bytes: bytes.length,
    conditions:
      "Linux amd64; localhost TCP seed; alternating engine order; fresh processes with teardown awaited; 1 warmup +20 samples per engine; no WAN/codec/ABR comparison",
    results: rows,
  };
  await writeFile(
    process.env.MOCHI_STREAM_BENCHMARK_OUTPUT || "native-stream-benchmark.json",
    JSON.stringify(report, null, 2),
  );
  console.log(JSON.stringify(report, null, 2));
} finally {
  await new Promise((r) => seed.destroy(r));
}
