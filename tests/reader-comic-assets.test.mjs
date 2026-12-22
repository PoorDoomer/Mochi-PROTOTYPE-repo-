import { test } from "node:test";
import assert from "node:assert/strict";
import { createComicAssetCache } from "../src/core/reader/comic-assets.ts";

function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

test("a stale comic page load cannot commit into a new archive's window", async () => {
  const created = [];
  const revoked = [];
  const updates = [];
  const cache = createComicAssetCache({
    createUrl: (blob) => {
      created.push(blob);
      return "blob:url-" + created.length;
    },
    revokeUrl: (url) => revoked.push(url),
    onChange: (urls) => updates.push(urls),
  });
  const oldLoad = deferred();
  const newLoad = deferred();
  const oldAsset = {
    name: "pages/001.jpg",
    type: "image/jpeg",
    load: () => oldLoad.promise,
  };
  const newAsset = {
    name: "pages/001.jpg",
    type: "image/jpeg",
    load: () => newLoad.promise,
  };
  const archiveA = [oldAsset];
  const archiveB = [newAsset];
  assert.deepEqual(cache.sync(archiveA, [0]), {});
  // Switch archives while the first load is still pending (e.g. opening a
  // different CBZ). Index 0 stays in the new window.
  assert.deepEqual(cache.sync(archiveB, [0]), {});
  oldLoad.resolve(new Uint8Array([1, 2, 3]));
  await flush();
  assert.equal(created.length, 0, "stale archive bytes were committed");
  assert.deepEqual(updates, []);
  newLoad.resolve(new Uint8Array([4, 5, 6]));
  await flush();
  assert.equal(created.length, 1);
  assert.deepEqual(updates, [{ 0: "blob:url-1" }]);
  assert.equal(cache.snapshot()[0], "blob:url-1");
  assert.deepEqual(new Uint8Array(await created[0].arrayBuffer()), Uint8Array.from([4, 5, 6]));
  assert.deepEqual(revoked, []);
});

test("window eviction and dispose revoke URLs and stale loads stay inert", async () => {
  const created = [];
  const revoked = [];
  const pendingLoad = deferred();
  const cache = createComicAssetCache({
    createUrl: (blob) => {
      created.push(blob);
      return "blob:url-" + created.length;
    },
    revokeUrl: (url) => revoked.push(url),
    onChange: () => {},
  });
  const eager = (name) => ({
    name,
    type: "image/png",
    bytes: new Uint8Array([name.charCodeAt(name.length - 1)]),
  });
  const pages = [eager("01.png"), eager("02.png"), eager("03.png")];
  assert.deepEqual(Object.keys(cache.sync(pages, [0, 1])).sort(), ["0", "1"]);
  assert.equal(created.length, 2);
  // Moving the window keeps page 1's URL and revokes page 0's.
  assert.deepEqual(cache.sync(pages, [1]), { 1: "blob:url-2" });
  assert.deepEqual(revoked, ["blob:url-1"]);
  // Pending load started before a mode/window change still resolves into the
  // same page set when the page stays visible.
  const lazy = { name: "04.png", type: "image/png", load: () => pendingLoad.promise };
  const pages2 = [eager("01.png"), lazy];
  cache.sync(pages2, [0, 1]);
  assert.ok(created.length >= 3);
  const before = created.length;
  pendingLoad.resolve(new Uint8Array([9, 9, 9]));
  await flush();
  assert.equal(created.length, before + 1);
  assert.equal(Object.keys(cache.snapshot()).length, 2);
  // Dispose revokes all live URLs; later resolutions are ignored.
  const hung = deferred();
  cache.sync([{ name: "05.png", type: "image/png", load: () => hung.promise }], [0]);
  cache.dispose();
  assert.equal(Object.keys(cache.snapshot()).length, 0);
  const afterDispose = created.length;
  hung.resolve(new Uint8Array([7]));
  await flush();
  assert.equal(created.length, afterDispose);
  assert.ok(revoked.length >= 3);
});
