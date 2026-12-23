import test from "node:test";
import assert from "node:assert/strict";
import {
  chapterFraction,
  mangaProgress,
  mergeMangaProgress,
  mangaProgressUpdate,
  progressCaption,
  progressLabel,
} from "../src/core/progress.ts";

test("chapterFraction clamps and rejects invalid totals", () => {
  assert.equal(chapterFraction(3, 3), 1);
  assert.equal(chapterFraction(1, 2), 0.5);
  assert.equal(chapterFraction(5, 3), 1);
  assert.equal(chapterFraction(0, 10), 0);
  assert.equal(chapterFraction(-2, 10), 0);
  assert.equal(chapterFraction(2, 0), 0);
  assert.equal(chapterFraction(2, -1), 0);
  assert.equal(chapterFraction(Number.NaN, 10), 0);
  assert.equal(chapterFraction(2, Number.POSITIVE_INFINITY), 0);
});

test("mangaProgress uses whole-work chapters, not just pages", () => {
  // Chapter 1 of 2, last page: half the work, not 100%.
  assert.equal(
    mangaProgress({ chapterNumber: 1, chapterTotal: 2, chapterFraction: 1 }),
    50,
  );
  assert.equal(
    mangaProgress({ chapterNumber: 2, chapterTotal: 2, chapterFraction: 1 }),
    100,
  );
  assert.equal(
    mangaProgress({ chapterNumber: 2, chapterTotal: 4, chapterFraction: 0.5 }),
    38,
  );
  // Out-of-range fractions and chapters stay bounded.
  assert.equal(
    mangaProgress({ chapterNumber: 1, chapterTotal: 2, chapterFraction: 5 }),
    50,
  );
  assert.equal(
    mangaProgress({ chapterNumber: 9, chapterTotal: 2, chapterFraction: 0 }),
    50,
  );
  // Invalid inputs yield 0.
  assert.equal(
    mangaProgress({ chapterNumber: 0, chapterTotal: 2, chapterFraction: 1 }),
    0,
  );
  assert.equal(
    mangaProgress({ chapterNumber: 1, chapterTotal: 0, chapterFraction: 1 }),
    0,
  );
  assert.equal(
    mangaProgress({ chapterNumber: 1, chapterTotal: 2, chapterFraction: NaN }),
    0,
  );
});

test("finishing chapter 1 of 2 on page 3/3 reads 50%, not 100%", () => {
  const update = mangaProgressUpdate({
    chapterNumber: 1,
    chapterTotal: 2,
    pagesRead: 3,
    totalPages: 3,
    currentPage: 2,
  });
  assert.equal(update.progress, 50);
  assert.equal(update.shelf, "In progress");
  assert.equal(update.chapterProgressEntry.page, 2);
  assert.equal(update.chapterProgressEntry.pages, 3);
  assert.equal(update.chapterProgressEntry.completed, false);
});

test("finishing chapter 2 of 2 is 100% Completed", () => {
  const update = mangaProgressUpdate({
    previousProgress: 50,
    previousShelf: "In progress",
    chapterNumber: 2,
    chapterTotal: 2,
    pagesRead: 3,
    totalPages: 3,
    currentPage: 3,
    updatedAt: "2026-01-01T00:00:00.000Z",
  });
  assert.equal(update.progress, 100);
  assert.equal(update.shelf, "Completed");
  assert.equal(update.chapterProgressEntry.completed, true);
  // Current page is clamped to the last 0-based index.
  assert.equal(update.chapterProgressEntry.page, 2);
  assert.equal(update.chapterProgressEntry.pages, 3);
  assert.equal(
    update.chapterProgressEntry.updatedAt,
    "2026-01-01T00:00:00.000Z",
  );
});

test("re-reading earlier pages never lowers progress or completes early", () => {
  const reread = mangaProgressUpdate({
    previousProgress: 50,
    previousShelf: "In progress",
    chapterNumber: 1,
    chapterTotal: 2,
    pagesRead: 1,
    totalPages: 3,
    currentPage: 0,
  });
  assert.equal(reread.progress, 50);
  assert.equal(reread.shelf, "In progress");

  const afterFinish = mangaProgressUpdate({
    previousProgress: 100,
    previousShelf: "Completed",
    chapterNumber: 1,
    chapterTotal: 2,
    pagesRead: 2,
    totalPages: 3,
    currentPage: 1,
  });
  assert.equal(afterFinish.progress, 100);
  assert.equal(afterFinish.shelf, "In progress");
  assert.equal(afterFinish.chapterProgressEntry.completed, false);

  assert.deepEqual(mergeMangaProgress(70, 20, { completed: false }), {
    progress: 70,
    shelf: "In progress",
  });
  assert.deepEqual(mergeMangaProgress(70, 20, { completed: false, reset: true }), {
    progress: 20,
    shelf: "In progress",
  });
  assert.deepEqual(mergeMangaProgress(70, 80, { completed: true }), {
    progress: 80,
    shelf: "Completed",
  });
});

test("invalid update inputs stay safe", () => {
  const invalid = mangaProgressUpdate({
    previousProgress: Number.NaN,
    chapterNumber: 0,
    chapterTotal: 0,
    pagesRead: -4,
    totalPages: 0,
    currentPage: -3,
  });
  assert.equal(invalid.progress, 0);
  assert.equal(invalid.shelf, "In progress");
  assert.equal(invalid.chapterProgressEntry.completed, false);
  assert.equal(invalid.chapterProgressEntry.page, 0);
  assert.equal(invalid.chapterProgressEntry.pages, 0);
  assert.equal("updatedAt" in invalid.chapterProgressEntry, false);

  const badPages = mangaProgressUpdate({
    chapterNumber: 1,
    chapterTotal: Number.NaN,
    pagesRead: Number.NaN,
    totalPages: Number.NaN,
    currentPage: Number.NaN,
  });
  assert.equal(badPages.progress, 0);
  assert.equal(badPages.shelf, "In progress");
  assert.equal(badPages.chapterProgressEntry.completed, false);
});

test("progressCaption shows truthful chapter metadata for manga", () => {
  const manga = { kind: "manga", unit: "%", total: 2 };
  assert.equal(
    progressCaption(manga, {
      progress: 50,
      reader: { chapterId: "c1", chapterNumber: 1, chapterTotal: 2 },
    }),
    "Ch. 1/2 · 50%",
  );
  assert.equal(
    progressCaption(manga, {
      progress: 37.4,
      reader: { chapterId: "c1", chapterNumber: 1, chapterTotal: 3 },
    }),
    "Ch. 1/3 · 37%",
  );
  assert.equal(
    progressCaption(manga, {
      progress: 25,
      reader: { chapterId: "c7", chapterNumber: 7 },
    }),
    "Ch. 7 · 25%",
  );
  // Unknown chapter number falls back to the plain label...
  assert.equal(
    progressCaption({ kind: "manga", unit: "%", total: 100 }, {
      progress: 40,
      reader: { chapterId: "x" },
    }),
    "Read 40%",
  );
  // ...and other media keep the existing wording.
  assert.equal(
    progressCaption({ kind: "book", unit: "pages", total: 200 }, { progress: 40 }),
    "40 / 200 pages",
  );
  assert.equal(progressCaption({ kind: "manga", unit: "%", total: 100 }, undefined), "Read 0%");
  assert.equal(
    progressCaption({ kind: "anime", unit: "episodes", total: 12 }, { progress: 3 }),
    "3 / 12 episodes",
  );
  assert.equal(
    progressCaption({ kind: "manga", unit: "%", total: 100 }, {
      progress: 150,
      reader: { chapterId: "c2", chapterNumber: 2, chapterTotal: 2 },
    }),
    "Ch. 2/2 · 100%",
  );
});

test("progressLabel keeps fallback formatting", () => {
  assert.equal(progressLabel({ unit: "%", total: 100 }, 42.6), "Read 43%");
  assert.equal(progressLabel({ unit: "pages", total: 200 }, 40), "40 / 200 pages");
  assert.equal(progressLabel({ unit: "pages", total: 0 }, 40), "40%");
  assert.equal(progressLabel({ unit: "%", total: 100 }, -5), "Read 0%");
});
