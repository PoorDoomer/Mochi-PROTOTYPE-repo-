import test from "node:test";
import assert from "node:assert/strict";
import { offlineIssue } from "../src/core/readiness.ts";
test("verify real offline bytes, even after partial eviction or a swapped index", async () => {
  const task = {
    media: { id: "edition" },
    source: "local",
    chapter: "12",
    total: 2,
  };
  const page = new Blob(["png"], { type: "image/png" });
  const index = (mediaId) =>
    new Blob([JSON.stringify({ pages: [{}, {}], mediaId, bytes: 6 })]);
  const prefix = "manga:local:12:download";
  const cache = new Map([
    [prefix, index("edition")],
    [prefix + ":0", page],
    [prefix + ":1", page],
  ]);
  const check = () => offlineIssue(task, async (id) => cache.get(id));
  assert.equal(await check(), null);
  cache.delete(prefix + ":1");
  assert.equal(await check(), "Missing page 2");
  cache.set(prefix, index("different"));
  assert.match(await check(), /match/);
  cache.clear();
  assert.match(await check(), /index/);
  assert.match(
    await offlineIssue(
      { media: task.media, done: 3 },
      async () => new Blob(["a"]),
    ),
    /incomplete/,
  );
});
