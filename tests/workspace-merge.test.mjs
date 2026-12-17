import test from "node:test";
import assert from "node:assert/strict";
import { mergeSnapshots, reviewSnapshots } from "../shared/merge.ts";
import { validateSnapshot, emptyWorkspace } from "../shared/workspace.ts";

const entry = (id, progress = 0) => ({
  media: {
    id,
    title: id,
    kind: "book",
    creator: "Author",
    cover: "",
    year: 2026,
    description: "",
    tags: [],
    source: "Local",
    total: 100,
    unit: "%",
  },
  progress,
  favorite: false,
  shelf: "In progress",
  addedAt: "2026-01-01T00:00:00.000Z",
});
const snapshot = (entries = [], workspace = {}) => ({
  entries,
  workspace: { ...emptyWorkspace(), ...workspace },
});
test("episode checkpoints retain distinct episodes and obey explicit conflict preference", () => {
  const local = snapshot([
    {
      ...entry("series"),
      videoPositions: {
        one: { seconds: 10, duration: 100 },
        two: { seconds: 20, duration: 100 },
      },
    },
  ]);
  const remote = snapshot([
    {
      ...entry("series"),
      videoPositions: {
        one: { seconds: 50, duration: 100 },
        three: { seconds: 30, duration: 100 },
      },
    },
  ]);
  const before = JSON.stringify([local, remote]);
  assert.equal(
    mergeSnapshots(local, remote, "local").entries[0].videoPositions.one
      .seconds,
    10,
  );
  assert.equal(
    mergeSnapshots(local, remote, "remote").entries[0].videoPositions.one
      .seconds,
    50,
  );
  assert.deepEqual(
    Object.keys(mergeSnapshots(local, remote).entries[0].videoPositions).sort(),
    ["one", "three", "two"],
  );
  assert.equal(reviewSnapshots(local, remote).positionConflicts, 1);
  assert.equal(JSON.stringify([local, remote]), before);
});
test("merge is immutable, applies latest tombstones and explicitly chooses progress without saved positions", () => {
  const local = snapshot([entry("a", 20), entry("deleted")], {
    deleted: { deleted: "2026-02-01T00:00:00.000Z" },
  });
  const remote = snapshot([entry("a", 40), entry("b"), entry("deleted")]);
  const before = JSON.stringify([local, remote]);
  assert.equal(
    mergeSnapshots(local, remote, "remote").entries.find(
      (e) => e.media.id === "a",
    ).progress,
    40,
  );
  assert.deepEqual(
    mergeSnapshots(local, remote).entries.map((e) => e.media.id),
    ["a", "b"],
  );
  assert.equal(JSON.stringify([local, remote]), before);
  assert.deepEqual(reviewSnapshots(local, remote), {
    added: 1,
    removed: 1,
    positionConflicts: 1,
    titles: ["a"],
  });
});
test("session counters retain the longest observation and bounded history keeps the newest sessions", () => {
  const history = Array.from({ length: 2000 }, (_, i) => ({
    id: String(i),
    seconds: 10,
    startedAt: new Date(1700000000000 + i * 1000).toISOString(),
  }));
  const local = snapshot([], {
    history: [
      { ...history[1999], seconds: 60 },
      { id: "new", seconds: 5, startedAt: "2026-02-01T00:00:00.000Z" },
    ],
  });
  const merged = mergeSnapshots(local, snapshot([], { history }));
  assert.equal(
    merged.workspace.history.find((h) => h.id === "1999").seconds,
    60,
  );
  assert.equal(merged.workspace.history.length, 2000);
  assert.equal(merged.workspace.history.at(-1).id, "new");
  assert.ok(!merged.workspace.history.some((h) => h.id === "0"));
  assert.equal(
    mergeSnapshots(local, merged).workspace.history.find((h) => h.id === "1999")
      .seconds,
    60,
  );
});
test("dictionary-like edition IDs do not accidentally match object prototype properties", () => {
  for (const id of ["constructor", "toString", "__proto__"]) {
    assert.equal(
      mergeSnapshots(snapshot([entry(id)]), snapshot([])).entries.length,
      1,
    );
  }
});
test("snapshot validator rejects nested addon data that consumers cannot safely use", () => {
  // Isolated valid baseline preferences; no browser/global storage needed.
  const preferences = {
    theme: "sakura",
    density: "comfortable",
    layout: "grid",
    player: "mochi",
    cardSize: "medium",
    mascotStyle: "cat",
    readingFont: "serif",
    fontSize: 16,
    roundness: 22,
    readingSize: 19,
    readingLineHeight: 1.9,
    readingWidth: 780,
    videoVolume: 1,
    videoSpeed: 1,
    subtitleOffset: 0,
    reducedMotion: true,
    hero: true,
    mascot: true,
    accent: "",
    homeOrder: ["continue", "picks", "community", "sources"],
    hiddenHome: [],
  };
  const raw = {
    ...snapshot([entry("a")]),
    schemaVersion: 2,
    preferences,
    addons: [
      {
        id: "addon",
        name: "Addon",
        version: "1",
        endpoint: "https://addon.example/manifest.json",
        enabled: true,
        types: ["movie"],
        resources: ["catalog"],
        catalogs: [{ id: "search", type: "movie", extra: "poison" }],
      },
    ],
  };
  assert.throws(() => validateSnapshot(raw), /addon/);
  raw.addons = [];
  raw.entries[0].updatedAt = { malicious: true };
  assert.throws(() => validateSnapshot(raw), /metadata/);
});
