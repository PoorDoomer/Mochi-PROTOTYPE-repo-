import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { torrentBridge } from "../server/native/torrent.mjs";
test("superseded torrent startup cannot publish stale files or invalidate the newer session", async () => {
  const workers = [];
  const bridge = torrentBridge({
    spawnWorker: () => {
      const child = new EventEmitter();
      child.connected = true;
      child.send = () => {};
      child.kill = () => child.emit("exit", 0);
      workers.push(child);
      return child;
    },
  });
  try {
    const first = bridge.start("a".repeat(40));
    const cancelled = assert.rejects(first, /stopped|superseded/);
    const second = bridge.start("b".repeat(40));
    workers[0].emit("message", {
      ready: true,
      files: [{ index: 9 }],
      url: "http://127.0.0.1:1",
      token: "old",
    });
    workers[1].emit("message", {
      ready: true,
      files: [{ index: 1 }],
      url: "http://127.0.0.1:1",
      token: "new",
    });
    const result = await second;
    await cancelled;
    assert.deepEqual(result.files, [{ index: 1 }]);
    workers[0].emit("exit", 0);
    const url = `http://127.0.0.1:9/api/native-torrent/stream?token=${result.token}&index=9`;
    assert.equal((await bridge.handle(new Request(url))).status, 404);
    workers[1].emit("exit", 0);
    assert.equal((await bridge.handle(new Request(url))).status, 403);
  } finally {
    bridge.stop();
    workers.forEach((w) => w.emit("exit", 0));
  }
});
