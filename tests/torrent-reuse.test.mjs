import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import http from "node:http";
import { torrentBridge } from "../server/native/torrent.mjs";

function fakeWorker() {
  const child = new EventEmitter();
  child.connected = true;
  child.sent = [];
  child.send = (message, callback) => {
    child.sent.push(message);
    callback?.();
  };
  child.kill = () => child.emit("exit", 0);
  return child;
}

test("same torrent hash reuses the live swarm; a different hash replaces it", async () => {
  const workers = [];
  const bridge = torrentBridge({
    spawnWorker: () => {
      const worker = fakeWorker();
      workers.push(worker);
      return worker;
    },
  });
  try {
    const hashA = "a".repeat(40);
    const hashB = "b".repeat(40);
    const first = bridge.start(hashA);
    await Promise.resolve();
    workers[0].emit("message", {
      ready: true,
      files: [{ index: 2, name: "ep1.mkv" }, { index: 3, name: "ep2.mkv" }],
      url: "http://127.0.0.1:1",
      token: "t".repeat(64),
    });
    const session = await first;
    assert.equal(session.reused, undefined);
    assert.equal(workers.length, 1);
    assert.deepEqual(
      workers[0].sent.map((message) => message.type),
      ["start"],
    );

    const again = await bridge.start(hashA.toUpperCase());
    assert.equal(again.reused, true);
    assert.equal(again.token, session.token);
    assert.equal(again.files.length, 2);
    assert.equal(workers.length, 1);
    assert.equal(
      workers[0].sent.filter((message) => message.type === "start").length,
      1,
    );

    const second = bridge.start(hashB);
    await Promise.resolve();
    assert.ok(workers[0].sent.some((message) => message.type === "stop"));
    workers[1].emit("message", {
      ready: true,
      files: [{ index: 0, name: "movie.mp4" }],
      url: "http://127.0.0.1:2",
      token: "u".repeat(64),
    });
    const next = await second;
    assert.equal(workers.length, 2);
    assert.match(next.token, /^[a-f0-9]{64}$/);
    assert.notEqual(next.token, session.token);
  } finally {
    bridge.stop();
    workers.forEach((worker) => worker.emit("exit", 0));
  }
});

test("capability-protected torrent telemetry route proxies live engine stats", async () => {
  let seenToken = "";
  const statsServer = http.createServer((req, res) => {
    seenToken = String(req.headers["x-mochi-native-token"] || "");
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ peers: 7, receivedBytes: 4096, residentBytes: 2048 }));
  });
  await new Promise((resolve) => statsServer.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${statsServer.address().port}`;
  const workers = [];
  const bridge = torrentBridge({
    spawnWorker: () => {
      const worker = fakeWorker();
      workers.push(worker);
      return worker;
    },
  });
  try {
    const engineToken = "s".repeat(64);
    const pending = bridge.start("c".repeat(40));
    await Promise.resolve();
    workers[0].emit("message", {
      ready: true,
      files: [{ index: 0, name: "movie.mp4" }],
      url: origin,
      token: engineToken,
    });
    const session = await pending;
    const url = `http://127.0.0.1:9999/api/native-torrent/stats?token=${session.token}`;
    const denied = await bridge.handle(
      new Request(url.replace(session.token, "x".repeat(64))),
    );
    assert.equal(denied.status, 403);
    const response = await bridge.handle(new Request(url));
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      peers: 7,
      receivedBytes: 4096,
      residentBytes: 2048,
    });
    assert.equal(seenToken, engineToken);
    assert.equal((await bridge.stats()).peers, 7);
  } finally {
    bridge.stop();
    await new Promise((resolve) => statsServer.close(resolve));
    workers.forEach((worker) => worker.emit("exit", 0));
  }
});
