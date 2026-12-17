import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import WebTorrent from "webtorrent";
import { torrentBridge } from "../server/native/torrent.mjs";
for (const [name, engineBinary] of [["legacy", undefined], ["Mochi native", process.env.MOCHI_NATIVE_STREAM_BINARY]]) test(
  name + " torrent bridge streams actual seeded bytes, validates ranges and capabilities",
  { timeout: 45000, skip: name === "Mochi native" && !engineBinary },
  async () => {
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
    const torrent = await new Promise((r, j) => {
      seed.once("error", j);
      seed.seed(
        bytes,
        { name: "little.mp4", announce: [], pieceLength: 16384 },
        r,
      );
    });
    if (!seed.listening) await new Promise((r) => seed.once("listening", r));
    const bridge = torrentBridge({ engineBinary });
    try {
      await assert.rejects(bridge.start("not-a-hash"));
      const d = await bridge.start(
        torrent.infoHash,
        "127.0.0.1:" + seed.torrentPort,
      );
      assert.equal(d.files[0].name, "little.mp4");
      const url =
        "http://127.0.0.1:9999/api/native-torrent/stream?index=" +
        d.files[0].index +
        "&token=" +
        d.token;
      const r = await bridge.handle(
        new Request(url, {
          headers: { Range: "bytes=0-1023", Origin: "http://127.0.0.1:9999" },
        }),
      );
      assert.equal(r.status, 206);
      assert.deepEqual(
        Buffer.from(await r.arrayBuffer()),
        bytes.subarray(0, 1024),
      );
      const tail=await bridge.handle(new Request(url,{headers:{Range:'bytes=-64'}}));
      assert.equal(tail.status,206);assert.deepEqual(Buffer.from(await tail.arrayBuffer()),bytes.subarray(bytes.length-64));
      const head=await bridge.handle(new Request(url,{method:'HEAD',headers:{Range:'bytes=0-63'}}));
      assert.equal(head.status,206);assert.equal(head.headers.get('Content-Length'),'64');assert.equal((await head.arrayBuffer()).byteLength,0);
      const simultaneous = await Promise.all(
        [0, 1024].map((start) =>
          bridge.handle(
            new Request(url, {
              headers: { Range: `bytes=${start}-${start + 1023}` },
            }),
          ),
        ),
      );
      const chunks = await Promise.all(
        simultaneous.map((r) => r.arrayBuffer()),
      );
      chunks.forEach((data, i) =>
        assert.deepEqual(
          Buffer.from(data),
          bytes.subarray(i * 1024, i * 1024 + 1024),
        ),
      );
      assert.equal(
        (await bridge.handle(new Request(url.replace(d.token, "wrong"))))
          .status,
        403,
      );
      assert.equal(
        (
          await bridge.handle(
            new Request(url, {
              headers: { Origin: "https://attacker.example" },
            }),
          )
        ).status,
        403,
      );
      assert.equal(
        (
          await bridge.handle(
            new Request(url, { headers: { Range: "bytes=1-2,5-6" } }),
          )
        ).status,
        416,
      );
      bridge.stop();
      assert.equal((await bridge.handle(new Request(url))).status, 403);
    } finally {
      bridge.stop();
      await new Promise((r) => seed.destroy(r));
    }
  },
);
