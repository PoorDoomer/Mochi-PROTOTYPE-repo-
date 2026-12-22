import test from "node:test";
import assert from "node:assert/strict";
import {
  readChapterOrder,
  saveChapterOrder,
  sortChapters,
} from "../src/core/chapterOrder.ts";

test("chapters sort latest first with decimals, volumes and specials", () => {
  const chapters = [
    { id: "ch1", number: "1", title: "Start" },
    { id: "ch10", number: "10", title: "Ten" },
    { id: "ch2.5", number: "2.5", title: "Decimal" },
    { id: "extra", number: "", title: "Bonus chapter" },
    { id: "ch9", number: "9", title: "Nine" },
    { id: "ch10.5", number: "10.5", title: "Ten and a half" },
    { id: "ch2", number: "2", title: "Two" },
  ];
  assert.deepEqual(
    sortChapters(chapters, "desc").map((chapter) => chapter.id),
    ["ch10.5", "ch10", "ch9", "ch2.5", "ch2", "ch1", "extra"],
  );
  assert.deepEqual(
    sortChapters(chapters, "asc").map((chapter) => chapter.id),
    ["ch1", "ch2", "ch2.5", "ch9", "ch10", "ch10.5", "extra"],
  );
  assert.deepEqual(
    chapters.map((chapter) => chapter.id),
    ["ch1", "ch10", "ch2.5", "extra", "ch9", "ch10.5", "ch2"],
    "sorting must not mutate the fetched chapter list",
  );
});

test("chapter order preference defaults to latest first and persists", () => {
  const previous = globalThis.localStorage;
  const values = new Map();
  globalThis.localStorage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
  try {
    assert.equal(readChapterOrder(), "desc");
    saveChapterOrder("asc");
    assert.equal(readChapterOrder(), "asc");
    saveChapterOrder("desc");
    assert.equal(readChapterOrder(), "desc");
  } finally {
    if (previous === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = previous;
  }
});
