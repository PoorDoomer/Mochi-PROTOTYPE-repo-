import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mangaResumePoint,
  resolveComicAnchorPage,
} from "../src/core/reader-resume.ts";

const readerEntry = (patch = {}) => ({
  media: {
    id: "mal:42",
    title: "Lantern",
    kind: "manga",
    creator: "",
    cover: "",
    year: 2024,
    description: "",
    tags: [],
    score: "8",
    total: 0,
  },
  progress: 40,
  shelf: "In progress",
  favorite: false,
  addedAt: "2026-01-01T00:00:00.000Z",
  reader: {
    source: "mangadex",
    mangaId: "42",
    chapterId: "ch-3",
    page: 7,
  },
  ...patch,
});

const historyVisit = (patch = {}) => ({
  mediaId: "mal:42",
  media: readerEntry().media,
  progress: 40,
  visitedAt: "2026-01-01T00:00:00.000Z",
  reader: {
    source: "mangadex",
    mangaId: "42",
    chapterId: "ch-3",
    page: 5,
  },
  ...patch,
});

test("synced entry and history page win over the local fallback", () => {
  const fromEntry = mangaResumePoint({
    entries: [readerEntry()],
    history: [],
    source: "mangadex",
    mangaId: "42",
    chapterId: "ch-3",
    localPage: 1,
  });
  assert.equal(fromEntry.page, 7);
  assert.equal(fromEntry.synced, true);

  const fromHistory = mangaResumePoint({
    entries: [],
    history: [historyVisit()],
    source: "mangadex",
    mangaId: "42",
    chapterId: "ch-3",
    localPage: 1,
  });
  assert.equal(fromHistory.page, 5);
  assert.equal(fromHistory.synced, true);
});

test("another chapter never supplies its page to a different chapter", () => {
  const point = mangaResumePoint({
    entries: [
      readerEntry({
        reader: {
          source: "mangadex",
          mangaId: "42",
          chapterId: "ch-2",
          page: 19,
        },
      }),
    ],
    history: [],
    source: "mangadex",
    mangaId: "42",
    chapterId: "ch-3",
    localPage: 2,
  });
  assert.equal(point.page, 2);
  assert.equal(point.synced, false);
});

test("a synced anchor reference is returned for comic resolution", () => {
  const anchor = { id: "mal:42:comic:7:abc", v: 1, format: "comic" };
  const point = mangaResumePoint({
    entries: [readerEntry({ reader: { ...readerEntry().reader, anchor } })],
    history: [],
    source: "mangadex",
    mangaId: "42",
    chapterId: "ch-3",
    localPage: 1,
  });
  assert.deepEqual(point.anchor, anchor);
});

test("comic anchor resolves a re-collected page by content fingerprint", async () => {
  const fingerprints = ["a", "b", "c", "d", "e"];
  const calls = [];
  const resolved = await resolveComicAnchorPage(
    { page: 4, fingerprint: "b" },
    5,
    0,
    async (index) => {
      calls.push(index);
      return fingerprints[index];
    },
  );
  assert.equal(resolved, 1);
  assert.deepEqual(calls.slice(0, 2).sort(), [0, 4].sort());
});

test("comic anchor trusts the same-edition page without hashing the chapter", async () => {
  const calls = [];
  const resolved = await resolveComicAnchorPage(
    { page: 3, fingerprint: "d" },
    10,
    3,
    async (index) => {
      calls.push(index);
      return ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"][index];
    },
  );
  assert.equal(resolved, 3);
  assert.deepEqual(calls, [3]);
});

test("ambiguous duplicated fingerprints fall back instead of guessing", async () => {
  const resolved = await resolveComicAnchorPage(
    { page: 4, fingerprint: "same" },
    6,
    0,
    async (index) => (index === 1 || index === 5 ? "same" : "x"),
  );
  assert.equal(resolved, null);
});
