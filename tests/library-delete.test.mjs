import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { createRequire } from "node:module";
import { parseHTML } from "linkedom";
import { mergeSnapshots } from "../shared/merge.ts";
import { emptyWorkspace } from "../shared/workspace.ts";
import {
  removeFromLibrary,
  dropEntry,
  tombstone,
  removalPrompt,
} from "../src/core/library.ts";

const values = new Map();
function installBrowserShims() {
  globalThis.location = new URL("https://mochi.test/library");
  globalThis.matchMedia = () => ({ matches: false });
  globalThis.window = Object.assign(new EventTarget(), { matchMedia });
  globalThis.history = {
    state: {},
    replaceState(s) {
      this.state = s;
    },
    pushState(s) {
      this.state = s;
    },
  };
}
installBrowserShims();
globalThis.localStorage = {
  getItem: (k) => values.get(k) ?? null,
  setItem: (k, v) => values.set(k, v),
  removeItem: (k) => values.delete(k),
};

const delivery = {
  id: "mochi:delivery",
  title: "The Last Delivery",
  kind: "manga",
  creator: "Mochi",
  cover: "/assets/sprouts-0.webp",
  year: 2026,
  score: "8.4",
  description: "A midnight letter.",
  tags: ["Original"],
  source: "Mochi originals",
  total: 2,
  unit: "chapters",
  mangaSource: "mochi",
  sourceId: "delivery",
};
const entry = (media, extra = {}) => ({
  media,
  progress: 0,
  shelf: "Planned",
  favorite: false,
  addedAt: "2026-01-01T00:00:00.000Z",
  ...extra,
});

async function renderLibrary() {
  const result = await build({
    stdin: {
      contents: `
 import {renderToStaticMarkup} from "react-dom/server";
 import {Store} from "./src/core/Store";
 import {Library} from "./src/features/Library";
 export function render(offline=false){return renderToStaticMarkup(<Store><Library offline={offline}/></Store>)}
 `,
      resolveDir: process.cwd(),
      loader: "tsx",
    },
    bundle: true,
    jsx: "automatic",
    platform: "node",
    format: "cjs",
    packages: "external",
    write: false,
    define: { "import.meta.env.PROD": "false" },
  });
  const module = { exports: {} };
  Function("module", "exports", "require", result.outputFiles[0].text)(
    module,
    module.exports,
    createRequire(import.meta.url),
  );
  const view = (offline = false) =>
    parseHTML("<html><body>" + module.exports.render(offline) + "</body></html>")
      .document;
  return view;
}

test("grid layout offers a per-card remove control for every library title", async () => {
  values.set(
    "mochi.library",
    JSON.stringify([entry(delivery), entry({ ...delivery, id: "mochi:two", title: "Second Story" })]),
  );
  values.set("mochi.preferences", JSON.stringify({ layout: "grid" }));
  const view = await renderLibrary();
  const doc = view();
  const card = doc.querySelector(".selectable-card");
  assert.ok(card, "grid cards render");
  const remove = doc.querySelector('button[aria-label="Remove The Last Delivery"]');
  assert.ok(remove, "grid card exposes a remove button for The Last Delivery");
  assert.equal(
    doc.querySelectorAll('.media-grid button[aria-label^="Remove "]').length,
    2,
    "each grid card has its own remove control",
  );
});

test("bulk selection in LibraryTools can remove selected titles", async () => {
  values.set("mochi.library", JSON.stringify([entry(delivery)]));
  values.set("mochi.preferences", JSON.stringify({ layout: "grid" }));
  const view = await renderLibrary();
  const doc = view();
  assert.ok(
    doc.querySelector('.library-tools button[aria-label="Remove selected titles"]'),
    "bulk tools offer a selection-wide remove action",
  );
});

test("offline library view keeps the same remove control", async () => {
  values.set(
    "mochi.library",
    JSON.stringify([entry(delivery, { offline: true })]),
  );
  values.set("mochi.preferences", JSON.stringify({ layout: "grid" }));
  const view = await renderLibrary();
  const doc = view(true);
  assert.ok(
    doc.querySelector('button[aria-label="Remove The Last Delivery"]'),
    "offline library cards can be removed too",
  );
});

test("confirm prompt names the title being removed", () => {
  assert.match(removalPrompt(["The Last Delivery"]), /“The Last Delivery”/);
  assert.match(removalPrompt(["The Last Delivery", "Second Story"]), /2 titles/);
  assert.match(removalPrompt(["A", "B", "C"]), /3 titles/);
  assert.equal(removalPrompt([]), "");
});

test("removal drops the entry and tombstones it even when file cleanup rejects", async () => {
  let entries = [entry(delivery), entry({ ...delivery, id: "mochi:two" })];
  let workspace = emptyWorkspace();
  const errors = [];
  const result = await removeFromLibrary({
    id: "mochi:delivery",
    cancel: () => {},
    removeFile: () => Promise.reject(new Error("indexedDB is not defined")),
    removeDownloads: () => Promise.reject(new Error("indexedDB is not defined")),
    drop: () => {
      entries = dropEntry(entries, "mochi:delivery");
      workspace = tombstone(workspace, "mochi:delivery", "2026-02-02T00:00:00.000Z");
    },
    onCleanupError: (step, error) => errors.push([step, error.message]),
  });
  assert.equal(result.cleaned, false);
  assert.deepEqual(
    entries.map((e) => e.media.id),
    ["mochi:two"],
    "the visible library loses the title no matter what indexDB does",
  );
  assert.deepEqual(errors, [
    ["file", "indexedDB is not defined"],
    ["downloads", "indexedDB is not defined"],
  ]);
});

test("removal cleans local files when storage is healthy", async () => {
  const calls = [];
  const result = await removeFromLibrary({
    id: "mochi:delivery",
    cancel: () => calls.push("cancel"),
    removeFile: () => Promise.resolve(calls.push("file")),
    removeDownloads: () => Promise.resolve(calls.push("downloads")),
    drop: () => calls.push("drop"),
  });
  assert.equal(result.cleaned, true);
  assert.deepEqual(calls, ["cancel", "drop", "file", "downloads"]);
});

test("deleted tombstones keep a removed title out of a sync merge", () => {
  const removedAt = "2026-03-03T00:00:00.000Z";
  const local = {
    schemaVersion: 2,
    entries: [],
    workspace: tombstone(emptyWorkspace(), "mochi:delivery", removedAt),
  };
  const remote = {
    schemaVersion: 2,
    entries: [entry(delivery, { updatedAt: "2026-01-05T00:00:00.000Z" })],
    workspace: emptyWorkspace(),
  };
  const merged = mergeSnapshots(local, remote);
  assert.equal(
    merged.entries.some((e) => e.media.id === "mochi:delivery"),
    false,
    "a stale remote copy is not resurrected after a local delete",
  );
  assert.equal(merged.workspace.deleted["mochi:delivery"], removedAt);
  // A genuinely newer local edit after the delete is still allowed through.
  const edited = {
    ...remote,
    entries: [entry(delivery, { updatedAt: "2026-04-04T00:00:00.000Z" })],
  };
  assert.equal(
    mergeSnapshots(local, edited).entries.some((e) => e.media.id === "mochi:delivery"),
    true,
  );
});
