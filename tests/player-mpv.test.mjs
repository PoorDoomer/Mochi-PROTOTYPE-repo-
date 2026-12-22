import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import {
  MpvSession,
  buildMpvArgs,
  mpvPipePath,
  mpvTime,
  parseMpvLine,
} from "../desktop/mpv.mjs";

test("mpv IPC arguments are safe, bounded and include seek/subtitle preferences", () => {
  const args = buildMpvArgs({
    url: "http://127.0.0.1:9000/stream?token=secret",
    ipcPath: mpvPipePath("linux", "test"),
    startSeconds: 123.45,
    title: "Episode 1",
    subtitleFiles: ["https://cdn.test/ep1.vtt"],
    audioLanguage: "jpn",
    audioId: 2,
    sid: 1,
    fullscreen: true,
  });
  assert.ok(args.includes("--no-config"));
  assert.ok(args.includes("--start=123.450"));
  assert.ok(args.includes("--alang=jpn"));
  assert.ok(args.includes("--aid=2"));
  assert.ok(args.includes("--sid=1"));
  assert.ok(args.includes("--fs"));
  assert.ok(args.includes("--sub-file=https://cdn.test/ep1.vtt"));
  const terminator = args.indexOf("--");
  assert.ok(terminator > 0);
  assert.equal(args[terminator + 1], "http://127.0.0.1:9000/stream?token=secret");
  assert.equal(terminator + 2, args.length);
  assert.match(mpvPipePath("win32", "a b/c"), /^\\\\\.\\pipe\\mochi-mpv-abc$/);
  assert.equal(mpvTime(3723.25), "01:02:03.250");
  assert.equal(parseMpvLine('{"event":"end-file"}').event, "end-file");
  assert.equal(parseMpvLine("not json"), null);
  assert.throws(() => buildMpvArgs({ url: "", ipcPath: "x" }), /requires/);
});

test("mpv session correlates JSON IPC requests, observations and disposal", async () => {
  const socket = new EventEmitter();
  socket.writes = [];
  socket.write = (line) => {
    socket.writes.push(JSON.parse(line));
    const request = socket.writes[socket.writes.length - 1];
    queueMicrotask(() => {
      socket.emit(
        "data",
        JSON.stringify({
          request_id: request.request_id,
          error: "success",
          data: request.command[0] === "get_property" ? 42 : null,
        }) + "\n",
      );
    });
  };
  socket.setEncoding = () => {};
  socket.end = () => {};
  socket.destroy = () => {};
  const child = new EventEmitter();
  child.kill = () => {};
  const session = new MpvSession({
    binary: "mpv",
    args: ["--no-config"],
    ipcPath: "pipe-test",
    spawn: () => child,
    connect: () => {
      queueMicrotask(() => socket.emit("connect"));
      return socket;
    },
  });
  await session.start();
  assert.equal(await session.getProperty("volume"), 42);
  const events = [];
  session.on("message", (message) => events.push(message));
  socket.emit("data", '{"event":"property-change","name":"time-pos","data":12.5}\n');
  assert.equal(events.at(-1).event, "property-change");
  await session.observe("time-pos", 7);
  assert.deepEqual(socket.writes.at(-1).command, ["observe_property", 7, "time-pos"]);
  session.dispose();
  await assert.rejects(() => session.getProperty("volume"), /not connected|disposed/);
});
