import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import WebTorrent from "webtorrent";
import { torrentBridge, nativeWorker } from "../server/native/torrent.mjs";
import { spawn } from "node:child_process";
import { createWriteStream } from "node:fs";

test(
  "native cache eviction preserves bytes when seeking back after a long read",
  {
    timeout: 90000,
    skip: !process.env.MOCHI_NATIVE_STREAM_BINARY,
  },
  async () => {
    // Original byte-integrity fixture, not a decodable film. Larger than the
    // native 64 MiB resident budget so returning to the start needs re-fetch.
    const bytes = Buffer.alloc(80 * 1024 * 1024);
    for (let offset = 0; offset < bytes.length; offset += 4)
      bytes.writeUInt32LE(offset, offset);
    bytes.name = "range-fixture.mkv";
    const seed = new WebTorrent({
      dht: false,
      tracker: false,
      lsd: false,
      utp: false,
      natUpnp: false,
      natPmp: false,
    });
    const binary = process.env.MOCHI_NATIVE_STREAM_BINARY;
    const bridge = process.env.MOCHI_NATIVE_TRACE
      ? torrentBridge({
          spawnWorker: nativeWorker(binary, (file, args, opts) => {
            const child = spawn(file, args, {
              ...opts,
              stdio: ["pipe", "pipe", "pipe"],
            });
            child.stderr.pipe(
              createWriteStream(process.env.MOCHI_NATIVE_TRACE),
            );
            const write = child.stdin.write.bind(child.stdin);
            child.stdin.write = (data, ...args) => {
              const input = JSON.parse(data);
              input.trace = true;
              return write(JSON.stringify(input) + "\n", ...args);
            };
            return child;
          }),
        })
      : torrentBridge({ engineBinary: binary });
    try {
      const torrent = await new Promise((resolve, reject) => {
        seed.once("error", reject);
        seed.seed(
          bytes,
          { name: bytes.name, announce: [], pieceLength: 128 * 1024 },
          resolve,
        );
      });
      if (!seed.listening)
        await new Promise((resolve) => seed.once("listening", resolve));
      const session = await bridge.start(
        torrent.infoHash,
        "127.0.0.1:" + seed.torrentPort,
      );
      assert.match(session.files[0].name, /\.mkv$/);
      const url =
        "http://127.0.0.1:9999/api/native-torrent/stream?index=0&token=" +
        session.token;
      const response = await bridge.handle(new Request(url));
      if (response.status !== 200)
        console.log(
          "Source response",
          response.status,
          await response.text(),
          "seed uploaded",
          torrent.uploaded,
          "connected peers",
          torrent.numPeers,
        );
      assert.equal(response.status, 200);
      const digest = createHash("sha256");
      for await (const chunk of response.body) digest.update(chunk);
      assert.equal(
        digest.digest("hex"),
        createHash("sha256").update(bytes).digest("hex"),
      );
      for (const range of [
        "bytes=0-65535",
        "bytes=-65536",
        "bytes=1048576-1114111",
      ]) {
        const seek = await bridge.handle(
          new Request(url, { headers: { Range: range } }),
        );
        assert.equal(seek.status, 206);
        const start =
          range === "bytes=-65536"
            ? bytes.length - 65536
            : Number(/^bytes=(\d+)/.exec(range)[1]);
        assert.deepEqual(
          Buffer.from(await seek.arrayBuffer()),
          bytes.subarray(start, start + 65536),
        );
      }
    } finally {
      bridge.stop();
      await new Promise((resolve) => seed.destroy(resolve));
    }
  },
);
