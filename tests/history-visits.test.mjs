import test from "node:test";
import assert from "node:assert/strict";
import {
  HISTORY_LIMIT,
  clearVisits,
  groupByDay,
  mediaFromHistory,
  normalizeHistory,
  rateVisit,
  recordVisit,
  removeVisit,
  snapshotMedia,
  visitEntry,
  updateVisit,
} from "../src/core/history.ts";

const media = (id, extra = {}) => ({
  id,
  title: "Title " + id,
  kind: "book",
  creator: "Author",
  cover: "/cover-" + id + ".webp",
  year: 2026,
  score: "8.4",
  description: "A description",
  tags: ["Classic", "Long"],
  source: "Gutenberg",
  total: 20,
  unit: "chapters",
  ...extra,
});

test("opening a title records exactly one history item", () => {
  const after = recordVisit([], media("a"), undefined, "2026-05-05T10:00:00.000Z");
  assert.equal(after.length, 1);
  assert.equal(after[0].mediaId, "a");
  assert.equal(after[0].lastOpenedAt, "2026-05-05T10:00:00.000Z");
  assert.equal(after[0].opens, 1);
  assert.equal(after[0].media.title, "Title a");
});

test("re-opening updates lastOpenedAt instead of adding a second item", () => {
  const first = recordVisit([], media("a"), undefined, "2026-05-05T10:00:00.000Z");
  const second = recordVisit(
    first,
    media("a"),
    undefined,
    "2026-05-06T11:30:00.000Z",
  );
  assert.equal(second.length, 1, "one item per title");
  assert.equal(second[0].opens, 2);
  assert.equal(second[0].lastOpenedAt, "2026-05-06T11:30:00.000Z");
  const mixed = recordVisit(second, media("b"), undefined, "2026-05-04T09:00:00.000Z");
  assert.deepEqual(
    mixed.map((i) => i.mediaId),
    ["a", "b"],
    "newest first",
  );
});

test("history is bounded and keeps the newest visits", () => {
  let items = [];
  for (let i = 0; i < HISTORY_LIMIT + 15; i++)
    items = recordVisit(
      items,
      media("t" + i),
      undefined,
      new Date(Date.UTC(2026, 0, 1) + i * 60000).toISOString(),
    );
  assert.equal(items.length, HISTORY_LIMIT);
  assert.equal(items[0].mediaId, "t" + (HISTORY_LIMIT + 14));
  assert.equal(items.at(-1).mediaId, "t15");
});

test("removing a history item leaves the library alone and the other way round", () => {
  const entries = [
    { media: media("a"), progress: 4, shelf: "Planned", favorite: false, addedAt: "2026-01-01" },
  ];
  const history = recordVisit([], media("a"), entries[0]);
  assert.deepEqual(removeVisit(history, "a"), []);
  assert.equal(entries.length, 1, "the saved library entry survives");
  assert.equal(entries[0].progress, 4);
  assert.deepEqual(clearVisits(), []);
  // Removing from the library does not touch history either.
  assert.equal(history.length, 1);
});

test("rating can be set, changed and cleared on a history record", () => {
  let items = recordVisit([], media("a"), undefined, "2026-05-05T10:00:00.000Z");
  items = rateVisit(items, "a", 4);
  assert.equal(items[0].rating, 4);
  items = rateVisit(items, "a", 2);
  assert.equal(items[0].rating, 2);
  items = rateVisit(items, "a", null);
  assert.equal(items[0].rating, undefined);
  assert.equal("rating" in items[0], false, "cleared means absent, not 0");
});

test("history records survive serialisation and reload", () => {
  const entry = {
    media: media("a"),
    progress: 7,
    shelf: "In progress",
    favorite: false,
    addedAt: "2026-01-01",
    reader: { source: "mochi", mangaId: "a", chapterId: "c1", page: 3 },
  };
  let items = recordVisit([], media("a"), entry, "2026-05-05T10:00:00.000Z");
  items = rateVisit(items, "a", 5);
  const reloaded = normalizeHistory(JSON.parse(JSON.stringify(items)));
  assert.equal(reloaded.length, 1);
  assert.equal(reloaded[0].rating, 5);
  assert.equal(reloaded[0].progress, 7);
  assert.equal(reloaded[0].reader.chapterId, "c1");
  assert.equal(reloaded[0].media.title, "Title a");
  const resumed = mediaFromHistory(reloaded[0]);
  assert.equal(resumed.id, "a");
  assert.deepEqual(resumed.tags, ["Classic", "Long"]);
  // Continue uses the stored chapter position even without a library entry.
  assert.equal(visitEntry(reloaded[0]).reader.chapterId, "c1");
});

test("normalizeHistory drops malformed and duplicate records", () => {
  const normalized = normalizeHistory([
    { mediaId: "a", media: { id: "a", title: "A", kind: "book" }, lastOpenedAt: "2026-01-02" },
    { mediaId: "a", media: { id: "a", title: "A", kind: "book" }, lastOpenedAt: "2026-01-03" },
    { mediaId: "b" },
    null,
    "nope",
    { mediaId: "c", media: { id: "c", kind: "book" } },
  ]);
  assert.equal(normalized.length, 1);
  assert.equal(normalized[0].mediaId, "a");
  assert.equal(normalized[0].opens, 1);
});

test("the media snapshot is bounded and never copies credential fields", () => {
  const snapshot = snapshotMedia(
    media("a", {
      title: "x".repeat(500),
      description: "d".repeat(5000),
      tags: Array.from({ length: 40 }, (_, i) => "tag" + i),
      headers: { Authorization: "Bearer secret" },
      cookie: "session=abc",
      accessToken: "token",
      url: "https://example.test/?token=secret",
    }),
  );
  assert.equal(snapshot.title.length, 200);
  assert.equal(snapshot.description.length, 400);
  assert.equal(snapshot.tags.length, 8);
  const serialized = JSON.stringify(snapshot);
  assert.equal(serialized.includes("secret"), false);
  assert.equal(serialized.includes("Authorization"), false);
  assert.equal(serialized.includes("accessToken"), false);
  assert.equal(serialized.includes("url"), false);
});

test("visits group by local day, newest first", () => {
  const now = new Date("2026-05-07T12:00:00.000Z");
  const items = [
    ...recordVisit([], media("today"), undefined, "2026-05-07T09:00:00.000Z"),
    ...recordVisit([], media("yesterday"), undefined, "2026-05-06T09:00:00.000Z"),
  ];
  const groups = groupByDay(items, now);
  assert.equal(groups[0].label, "Today");
  assert.equal(groups[1].label, "Yesterday");
  assert.equal(groups[0].items[0].mediaId, "today");
});

test("private cover and acquisition URLs are scrubbed on write and reload", () => {
  for (const url of [
    "https://private.example/library/sentinel/book.epub",
    "https://arxiv.org/pdf/1706.03762?token=sentinel",
    "https://arxiv.org/pdf/1706.03762#sentinel",
    "/api/opds/file?url=https%3A%2F%2Fexample.test%2Fsentinel.epub",
  ]) {
    const item = recordVisit([], media("a", { cover: url, textUrl: url }))[0];
    assert.equal(item.media.cover, "");
    assert.equal(item.media.textUrl, undefined);
    assert.equal(JSON.stringify(normalizeHistory([{ ...item, media: { ...item.media, cover: url, textUrl: url } }])).includes("sentinel"), false);
  }
  assert.equal(snapshotMedia(media("a", { textUrl: "/assets/alice.txt" })).textUrl, "/assets/alice.txt");
});

test("unsaved episodes keep independent bounded checkpoints through reload and save", () => {
  const title = media("imdb:tt42", { kind: "series" });
  let [item] = recordVisit([], title);
  let position = { seconds: 7, duration: 50 };
  item = updateVisit(item, { videoPositions: { "imdb:tt42|tt42:1:1": position } });
  item = updateVisit(item, { videoPositions: { ...visitEntry(item).videoPositions, "imdb:tt42|tt42:1:2": { seconds: 9, duration: 40 } } });
  const entry = visitEntry(normalizeHistory(JSON.parse(JSON.stringify([item])))[0]);
  assert.deepEqual(entry.videoPositions, {
    "imdb:tt42|tt42:1:1": position,
    "imdb:tt42|tt42:1:2": { seconds: 9, duration: 40 },
  });
});
