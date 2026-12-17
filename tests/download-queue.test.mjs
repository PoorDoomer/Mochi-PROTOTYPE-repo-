import test from "node:test";
import assert from "node:assert/strict";
import { queueHarness } from "./helpers/download-harness.mjs";
test("chapter batches deduplicate and commit once, preserving active tasks", async () => {
  const h = await queueHarness();
  try {
    const media = { id: "book", title: "Book" };
    h.queue.enqueue(media, "source", "one");
    const first = h.queue.useDownloads()[0];
    h.writes.length = 0;
    h.queue.enqueueMany([
      { media, source: "source", chapter: "one" },
      { media, source: "source", chapter: "two" },
      { media, source: "source", chapter: "two" },
    ]);
    assert.equal(h.writes.length, 1);
    assert.equal(h.queue.useDownloads().length, 2);
    assert.equal(h.queue.useDownloads()[0], first);
    h.queue.changeTask("source:two", "pause");
    h.queue.enqueue(media, "source", "two");
    assert.equal(h.queue.useDownloads()[1].status, "queued");
    assert.throws(
      () =>
        h.queue.enqueueMany(
          Array.from({ length: 1000 }, (_, i) => ({
            media: { id: String(i) },
          })),
        ),
      /1,000/,
    );
    assert.equal(h.queue.useDownloads().length, 2);
  } finally {
    h.close();
  }
});
test("download streams enforce size, length and cancellation boundaries", async () => {
  const h = await queueHarness();
  try {
    await assert.rejects(
      h.queue.boundedBlob(
        new Response("tiny", { headers: { "content-length": "104857601" } }),
      ),
      /100 MB/,
    );
    await assert.rejects(
      h.queue.boundedBlob(
        new Response("tiny", { headers: { "content-length": "10" } }),
      ),
      /interrupted/,
    );
    const abort = new AbortController();
    abort.abort();
    await assert.rejects(
      h.queue.boundedBlob(new Response("tiny"), abort.signal),
      { name: "AbortError" },
    );
    assert.equal((await h.queue.boundedBlob(new Response("tiny"))).size, 4);
    assert.equal(
      (
        await h.queue.boundedBlob(
          new Response("decoded payload", {
            headers: { "content-length": "4", "content-encoding": "gzip" },
          }),
        )
      ).size,
      15,
    );
  } finally {
    h.close();
  }
});
test("rapid byte progress is coalesced but final completion remains durable", async () => {
  const h = await queueHarness(undefined, true);
  try {
    globalThis.fetch = async () =>
      new Response(
        new ReadableStream({
          start(c) {
            for (let i = 0; i < 1000; i++) c.enqueue(new Uint8Array(1024));
            c.close();
          },
        }),
        { headers: { "content-length": "1024000" } },
      );
    const complete = new Promise((resolve) =>
      window.addEventListener("mochi:downloaded", resolve, { once: true }),
    );
    h.queue.enqueue({
      id: "large",
      title: "Large",
      textUrl: "https://example.org/book",
    });
    await complete;
    assert.ok(h.writes.length < 10, `unexpected writes: ${h.writes.length}`);
    const task = h.queue.useDownloads()[0];
    assert.equal(task.status, "complete");
    assert.equal(task.done, 1024000);
  } finally {
    h.close();
  }
});
test("pausing during the storage commit cannot be overwritten by late completion", async () => {
  const h = await queueHarness(undefined, true);
  try {
    let commit, entered;
    const started = new Promise((resolve) => (entered = resolve));
    h.io.saveFile = () => {
      entered();
      return new Promise((resolve) => (commit = resolve));
    };
    globalThis.fetch = async () => new Response("book");
    h.queue.enqueue({
      id: "pausing",
      title: "Pause",
      textUrl: "https://example.org/book",
    });
    await started;
    h.queue.changeTask("pausing", "pause");
    commit();
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(h.queue.useDownloads()[0].status, "paused");
  } finally {
    h.close();
  }
});

test("page leave suspends downloads; browser-cache return resumes work and preserves explicit pauses", async () => {
  const h = await queueHarness(undefined, true);
  let requests = 0;
  let firstSignal;
  try {
    globalThis.fetch = async (_url, { signal }) => {
      requests++;
      if (requests !== 1) return new Response("book");
      firstSignal = signal;
      return new Promise((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason), {
          once: true,
        });
      });
    };
    const media = (id) => ({
      id,
      title: id,
      textUrl: "https://example.org/" + id,
    });
    h.queue.enqueueMany(
      ["one", "two", "paused"].map((id) => ({ media: media(id) })),
    );
    h.queue.changeTask("paused", "pause");
    assert.equal(h.queue.useDownloads()[0].status, "running");
    window.dispatchEvent(new Event("pagehide"));
    assert.equal(
      firstSignal.aborted,
      true,
      "page leave must abort the active request",
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.deepEqual(
      h.queue.useDownloads().map((t) => t.status),
      ["queued", "queued", "paused"],
    );
    assert.equal(
      requests,
      1,
      "hidden document must not start another queued request",
    );
    assert.equal(
      JSON.parse(h.values.get("mochi.downloads"))[0].status,
      "queued",
    );
    const completed = new Promise((resolve) => {
      const listener = () => {
        if (
          h.queue.useDownloads().filter((t) => t.status === "complete")
            .length === 2
        ) {
          window.removeEventListener("mochi:downloaded", listener);
          resolve();
        }
      };
      window.addEventListener("mochi:downloaded", listener);
    });
    window.dispatchEvent(new Event("pageshow"));
    await completed;
    assert.deepEqual(
      h.queue.useDownloads().map((t) => t.status),
      ["complete", "complete", "paused"],
    );
  } finally {
    navigator.onLine = false;
    h.queue.changeTask("one", "pause");
    await new Promise((resolve) => setTimeout(resolve, 0));
    h.close();
  }
});
