import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  createContentStore,
  digestBytes,
} from "../src/core/contentStore.ts";
import { memoryBackend } from "./helpers/memory-vault.mjs";

const bytes = (size, seed = 7) => {
  const out = new Uint8Array(size);
  for (let i = 0; i < size; i++) out[i] = (i * 31 + seed) % 251;
  return out;
};
const blob = (data, type = "image/png") => new Blob([data], { type });
const text = async (value) => (await value.text());

test("identical pages across two editions share bytes while each edition keeps its own progress", async () => {
  const backend = memoryBackend();
  const store = createContentStore(backend);
  const sharedPage = bytes(4096);
  const first = await store.put("edition-a:page-7", blob(sharedPage));
  const second = await store.put("edition-b:page-12", blob(sharedPage));
  assert.equal(first.deduplicated, false);
  assert.equal(second.deduplicated, true);
  assert.equal(first.digest, second.digest);
  assert.equal(second.refcount, 2);
  await store.put("edition-a:page-8", blob(bytes(1024, 3)));
  const stats = await store.stats();
  assert.equal(stats.blobs, 2);
  assert.equal(stats.refs, 3);
  assert.equal(stats.logicalBytes, 4096 + 4096 + 1024);
  assert.equal(stats.physicalBytes, 4096 + 1024);
  assert.equal(stats.savedBytes, 4096);
  assert.ok(stats.shareRatio > 0.44 && stats.shareRatio < 0.45);
  // Removing one edition's page leaves the other edition readable, and its own
  // position/reference is untouched.
  const refA = await store.ref("edition-a:page-7");
  await store.remove("edition-a:page-7");
  assert.equal(await store.ref("edition-a:page-7"), undefined);
  assert.equal((await store.ref("edition-b:page-12")).digest, refA.digest);
  assert.equal(await text(await store.get("edition-b:page-12")), await text(blob(sharedPage)));
  const after = await store.stats();
  assert.equal(after.blobs, 2);
  assert.equal(after.savedBytes, 0);
});

test("refcounts stay exact under duplicate add and remove", async () => {
  const backend = memoryBackend();
  const store = createContentStore(backend);
  const page = bytes(2048);
  const first = await store.put("a", blob(page));
  const repeat = await store.put("a", blob(page));
  assert.equal(repeat.changed, false);
  assert.equal(repeat.refcount, 1);
  const digest = first.digest;
  assert.equal(backend.data.get("blobs").get(digest).refcount, 1);
  await store.put("b", blob(page));
  assert.equal(backend.data.get("blobs").get(digest).refcount, 2);
  assert.equal(await store.remove("a"), true);
  assert.equal(backend.data.get("blobs").get(digest).refcount, 1);
  assert.equal(await text(await store.get("b")), await text(blob(page)));
  assert.equal(await store.remove("b"), true);
  assert.equal(backend.data.get("blobs").get(digest), undefined);
  assert.equal(await store.has("b"), false);
  // Re-adding after the last reference was dropped stores the bytes again.
  const again = await store.put("a", blob(page));
  assert.equal(again.deduplicated, false);
  assert.equal(again.refcount, 1);
  assert.equal(await store.remove("missing"), false);
});

test("interrupted migration loses zero blobs and resumes where it stopped", async () => {
  const backend = memoryBackend();
  const store = createContentStore(backend);
  const contents = {
    "book:1": bytes(512, 1),
    "book:2": bytes(512, 2),
    "book:3": bytes(512, 2), // duplicate of book:2
    "book:4": bytes(512, 4),
    "book:5": bytes(512, 5),
  };
  const legacy = new Map(
    Object.entries(contents).map(([key, value]) => [key, blob(value)]),
  );
  let crashOnRemove = "book:3";
  const source = {
    keys: async () => [...legacy.keys()],
    get: async (key) => legacy.get(key),
    remove: async (key) => {
      if (crashOnRemove === key) {
        crashOnRemove = undefined;
        throw new Error("simulated crash after commit");
      }
      legacy.delete(key);
    },
  };
  const interrupted = await store.migrate(source);
  assert.equal(interrupted.done, false);
  assert.equal(interrupted.failed.length, 1);
  assert.equal(interrupted.failed[0].key, "book:3");
  // The bytes for the crashing key are already committed, its legacy copy is
  // still present, and nothing earlier was lost.
  assert.ok(await store.get("book:2"));
  assert.ok(await store.get("book:3"));
  assert.ok(legacy.has("book:3"));
  const resumed = await store.migrate(source);
  assert.equal(resumed.resumed, true);
  assert.equal(resumed.done, true);
  assert.equal(resumed.remaining, 0);
  assert.equal(resumed.unchanged, 1); // book:3 was re-put as a no-op
  assert.equal(legacy.size, 0);
  for (const [key, value] of Object.entries(contents))
    assert.equal(await text(await store.get(key)), await text(blob(value)));
  const stats = await store.stats();
  assert.equal(stats.refs, 5);
  assert.equal(stats.blobs, 4);
  assert.deepEqual(stats.missingRefs, []);
  assert.equal(
    backend.data.get("blobs").get((await store.ref("book:2")).digest).refcount,
    2,
  );
  // Idempotent: a third run changes nothing.
  const repeat = await store.migrate(source);
  assert.equal(repeat.done, true);
  assert.equal(repeat.migrated, 0);
  assert.equal((await store.stats()).refs, 5);
});

test("migration never claims an unavailable file is offline", async () => {
  const backend = memoryBackend();
  const store = createContentStore(backend);
  const legacy = new Map([["present", blob(bytes(128))]]);
  const report = await store.migrate({
    keys: async () => ["absent", "present"],
    get: async (key) => legacy.get(key),
    remove: async (key) => legacy.delete(key),
  });
  assert.deepEqual(report.skipped, ["absent"]);
  assert.equal(await store.has("absent"), false);
  assert.equal(await store.get("absent"), undefined);
  assert.ok(await store.has("present"));
  // A ref whose bytes vanish is reported missing, not offline.
  backend.data.get("blobs").delete((await store.ref("present")).digest);
  assert.equal(await store.has("present"), false);
  assert.deepEqual((await store.stats()).missingRefs, ["present"]);
  const reconciled = await store.reconcile();
  assert.deepEqual(reconciled.missingRefs, ["present"]);
  assert.ok(await store.ref("present"), "the last reference is kept");
});

test("mark and sweep repairs drift and only removes unreferenced bytes", async () => {
  const backend = memoryBackend();
  const store = createContentStore(backend);
  const kept = await store.put("kept", blob(bytes(1024)));
  await store.put("kept-2", blob(bytes(1024)));
  const orphan = await store.put("orphan", blob(bytes(2048, 9)));
  // Simulate a crash after the blob write but before its ref committed.
  backend.data.get("refs").delete("orphan");
  // And a stale count written by an older build.
  backend.data.get("blobs").get(kept.digest).refcount = 9;
  const report = await store.reconcile();
  assert.equal(report.deletedOrphans, 1);
  assert.equal(report.sweptBytes, 2048);
  assert.ok(report.repaired >= 1);
  assert.equal(backend.data.get("blobs").get(orphan.digest), undefined);
  assert.equal(backend.data.get("blobs").get(kept.digest).refcount, 2);
  assert.ok(await store.get("kept"));
  assert.ok(await store.get("kept-2"));
  // A journaled sweep that hits a newly referenced digest keeps those bytes.
  backend.data.get("meta").set("sweep", {
    digests: [kept.digest],
    startedAt: new Date().toISOString(),
  });
  const resumed = await store.reconcile();
  assert.equal(resumed.resumed, true);
  assert.equal(resumed.deletedOrphans, 0);
  assert.ok(await store.get("kept"));
  assert.equal(backend.data.get("meta").get("sweep"), undefined);
  assert.equal(backend.data.get("blobs").get(kept.digest).refcount, 2);
});

test("blobs are hashed with SHA-256 from the same bytes that get stored", async () => {
  const seen = [];
  const backend = memoryBackend();
  const store = createContentStore(backend, {
    hash: async (buffer) => {
      seen.push(new Uint8Array(buffer).slice());
      return digestBytes(buffer);
    },
  });
  const data = bytes(3072, 11);
  const result = await store.put("one-read", blob(data));
  assert.equal(seen.length, 1);
  const expected = createHash("sha256").update(Buffer.from(data)).digest("hex");
  assert.equal(result.digest, expected);
  const stored = new Uint8Array(backend.data.get("blobs").get(expected).bytes);
  assert.deepEqual([...stored], [...seen[0]]);
  assert.equal((await store.get("one-read")).size, 3072);
});
