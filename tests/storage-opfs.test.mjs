import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { build } from "esbuild";

// --- Minimal in-memory browser shims for the real storage module. ---
const legacy = new Map();

function makeRequest(result) {
  const request = {
    result: undefined,
    error: null,
    onsuccess: null,
    onerror: null,
  };
  queueMicrotask(() => {
    request.result = result;
    request.onsuccess?.();
  });
  return request;
}

const fakeDb = {
  createObjectStore() {},
  transaction() {
    const tx = {
      error: null,
      oncomplete: null,
      onerror: null,
      onabort: null,
      objectStore() {
        return {
          get: (key) => makeRequest(legacy.get(key)),
          put: (value, key) => legacy.set(key, value),
          delete: (key) => legacy.delete(key),
          getAllKeys: () => makeRequest([...legacy.keys()]),
        };
      },
      abort() {
        tx.error = new Error("aborted");
        setTimeout(() => tx.onabort?.(), 0);
      },
    };
    // Requests resolve in microtasks; complete the transaction afterwards so
    // oncomplete observes every request result (matching IndexedDB ordering).
    setTimeout(() => tx.oncomplete?.(), 0);
    return tx;
  },
};

globalThis.indexedDB = {
  open() {
    const request = {
      result: undefined,
      error: null,
      onupgradeneeded: null,
      onsuccess: null,
      onerror: null,
    };
    queueMicrotask(() => {
      request.result = fakeDb;
      request.onupgradeneeded?.();
      request.onsuccess?.();
    });
    return request;
  },
};

class FakeFileHandle {
  constructor(dir, name) {
    this.dir = dir;
    this.name = name;
  }
  async getFile() {
    return this.dir.get(this.name) ?? new Blob([]);
  }
  async createWritable() {
    const dir = this.dir;
    const name = this.name;
    let content = new Blob([]);
    return {
      async write(data) {
        content = new Blob([data]);
      },
      async close() {
        dir.set(name, content);
      },
    };
  }
}

class FakeDirectoryHandle {
  constructor(dir) {
    this.dir = dir;
  }
  async getDirectoryHandle(name, options = {}) {
    if (!this.dir.has(name)) {
      if (!options.create) throw new Error("NotFoundError");
      this.dir.set(name, new Map());
    }
    return new FakeDirectoryHandle(this.dir.get(name));
  }
  async getFileHandle(name, options = {}) {
    if (!this.dir.has(name)) {
      if (!options.create) throw new Error("NotFoundError");
      this.dir.set(name, new Blob([]));
    }
    return new FakeFileHandle(this.dir, name);
  }
  async removeEntry(name) {
    this.dir.delete(name);
  }
}

globalThis.FileSystemFileHandle = FakeFileHandle;
const rootDirectory = new Map();
const rootHandle = new FakeDirectoryHandle(rootDirectory);
Object.defineProperty(globalThis, "navigator", {
  configurable: true,
  value: {
    storage: {
      getDirectory: async () => rootHandle,
    },
  },
});

const values = new Map();
globalThis.localStorage = {
  getItem: (key) => values.get(key) ?? null,
  setItem: (key, value) => values.set(key, value),
  removeItem: (key) => values.delete(key),
};
globalThis.window = Object.assign(new EventTarget(), {
  matchMedia: () => ({ matches: false }),
});
globalThis.IDBKeyRange = {
  bound: (lower, upper) => ({ lower, upper }),
};

const bundled = await build({
  entryPoints: [path.resolve("src/core/storage.ts")],
  bundle: true,
  write: false,
  format: "esm",
  platform: "browser",
  logLevel: "silent",
});
const storage = await import(
  "data:text/javascript;base64," +
    Buffer.from(bundled.outputFiles[0].text).toString("base64")
);

test("OPFS is authoritative over legacy IndexedDB and legacy copies are cleaned on save", async () => {
  // Simulate an older IndexedDB copy of the same id from before OPFS existed.
  legacy.set("book:1", new Blob(["stale-idb"], { type: "text/plain" }));
  await storage.saveFiles([
    { id: "book:1", blob: new Blob(["fresh-opfs"], { type: "text/plain" }) },
  ]);
  assert.equal(
    legacy.has("book:1"),
    false,
    "saving through OPFS removes the stale legacy IndexedDB row",
  );
  assert.equal(await (await storage.getFile("book:1")).text(), "fresh-opfs");

  // Even if an old IndexedDB row is present (e.g. failed cleanup/rollback),
  // OPFS must win instead of being shadowed by the legacy blob.
  legacy.set("book:1", new Blob(["stale-again"], { type: "text/plain" }));
  assert.equal(await (await storage.getFile("book:1")).text(), "fresh-opfs");

  // Files that only exist in the legacy IndexedDB store remain readable.
  legacy.set("legacy:only", new Blob(["legacy"], { type: "text/plain" }));
  assert.equal(await (await storage.getFile("legacy:only")).text(), "legacy");

  // Batch saves dedupe in OPFS and are all readable.
  await storage.saveFiles([
    { id: "page:a", blob: new Blob(["same-bytes"]) },
    { id: "page:b", blob: new Blob(["same-bytes"]) },
  ]);
  const pages = await storage.getFiles(["page:a", "page:b"]);
  assert.equal(await pages[0].text(), "same-bytes");
  assert.equal(await pages[1].text(), "same-bytes");

  // Removing a file clears both tiers.
  await storage.removeFile("book:1");
  assert.equal(await storage.getFile("book:1"), undefined);
  assert.equal(legacy.has("book:1"), false);
});
