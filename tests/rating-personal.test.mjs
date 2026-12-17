import test from "node:test";
import assert from "node:assert/strict";
import { isRating, normalizeHistory, rateVisit, recordVisit } from "../src/core/history.ts";
import { mergeSnapshots } from "../shared/merge.ts";
import { emptyWorkspace, validateSnapshot } from "../shared/workspace.ts";

const media = (id, extra = {}) => ({
  id,
  title: "Title " + id,
  kind: "book",
  creator: "Author",
  cover: "/cover.webp",
  year: 2026,
  score: "8.4",
  description: "A description",
  tags: ["Classic"],
  source: "Gutenberg",
  total: 20,
  unit: "chapters",
  ...extra,
});
const entry = (id, extra = {}) => ({
  media: media(id),
  progress: 0,
  favorite: false,
  shelf: "Planned",
  addedAt: "2026-01-01T00:00:00.000Z",
  ...extra,
});

test("only whole stars from 1 to 5 are ratings", () => {
  assert.equal(isRating(1), true);
  assert.equal(isRating(5), true);
  assert.equal(isRating(0), false);
  assert.equal(isRating(6), false);
  assert.equal(isRating(2.5), false);
  assert.equal(isRating("4"), false);
  assert.equal(isRating(undefined), false);
});

test("a personal rating never overwrites the catalogue score", () => {
  const rated = entry("a", { rating: 3, updatedAt: "2026-06-06T00:00:00.000Z" });
  assert.equal(rated.media.score, "8.4");
  assert.equal(rated.rating, 3);
  const serialized = JSON.stringify({ entries: [rated], history: [] });
  assert.match(serialized, /"score":"8\.4"/);
  assert.match(serialized, /"rating":3/);
  const snapshot = validateSnapshot({
    schemaVersion: 2,
    entries: [rated],
    preferences: minimalPrefs(),
    addons: [],
    workspace: emptyWorkspace(),
    exportedAt: "2026-06-06T00:00:00.000Z",
  });
  assert.equal(snapshot.entries[0].rating, 3);
  assert.equal(snapshot.entries[0].media.score, "8.4");
});

test("a personal rating survives a sync merge", () => {
  const local = {
    schemaVersion: 2,
    entries: [entry("a", { rating: 4, updatedAt: "2026-06-06T00:00:00.000Z" })],
    workspace: emptyWorkspace(),
  };
  const remote = {
    schemaVersion: 2,
    entries: [entry("a", { updatedAt: "2026-01-02T00:00:00.000Z" })],
    workspace: emptyWorkspace(),
  };
  const merged = mergeSnapshots(local, remote);
  assert.equal(merged.entries[0].rating, 4);
  assert.equal(merged.entries[0].media.score, "8.4");
  // Clearing a rating is a newer edit too, so it is not resurrected either.
  const cleared = {
    schemaVersion: 2,
    entries: [entry("a", { updatedAt: "2026-07-07T00:00:00.000Z" })],
    workspace: emptyWorkspace(),
  };
  const mergedCleared = mergeSnapshots(cleared, remote);
  assert.equal(mergedCleared.entries[0].rating, undefined);
});

test("rating a title from history carries into the saved library entry", () => {
  let history = recordVisit([], media("a"), undefined, "2026-05-05T10:00:00.000Z");
  history = rateVisit(history, "a", 5);
  const saved = entry("a", { rating: history[0].rating });
  assert.equal(saved.rating, 5);
  assert.equal(saved.media.score, "8.4");
  // Reload keeps it.
  assert.equal(normalizeHistory(JSON.parse(JSON.stringify(history)))[0].rating, 5);
});

function minimalPrefs() {
  return {
    theme: "sakura",
    density: "comfortable",
    layout: "grid",
    reducedMotion: false,
    hero: true,
    mascot: true,
    fontSize: 16,
    accent: "",
    roundness: 22,
    player: "mochi",
    cardSize: "medium",
    homeOrder: ["continue", "picks", "community", "sources"],
    hiddenHome: [],
    mascotStyle: "cat",
    readingFont: "serif",
    readingSize: 19,
    readingLineHeight: 1.9,
    readingWidth: 780,
    videoVolume: 1,
    videoSpeed: 1,
    subtitleOffset: 0,
  };
}
