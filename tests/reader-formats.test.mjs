import { test } from "node:test";
import assert from "node:assert/strict";
import {
  clampProgress,
  comicUrlWindow,
  epubColumnPageCount,
  epubFontFamily,
  epubSearchMatches,
  pdfFitScale,
  pdfSearchPages,
  pdfStepZoom,
  pdfTextLayerPosition,
  readerErrorMessage,
} from "../src/core/reader-formats.ts";

test("PDF fit modes compute bounded scales from page and viewport sizes", () => {
  const base = {
    pageWidth: 400,
    pageHeight: 500,
    viewportWidth: 800,
    viewportHeight: 600,
    zoom: 1.2,
  };
  assert.equal(pdfFitScale({ ...base, fit: "page" }), 1.2);
  assert.equal(pdfFitScale({ ...base, fit: "width" }), 2);
  assert.equal(pdfFitScale({ ...base, fit: "actual" }), 1);
  assert.equal(pdfFitScale({ ...base, fit: "custom" }), 1.2);
  assert.equal(pdfFitScale({ ...base, fit: "custom", zoom: 99 }), 5);
  assert.equal(pdfFitScale({ ...base, fit: "custom", zoom: 0.01 }), 0.25);
  // Tall narrow pages fit by height in page mode.
  assert.equal(
    pdfFitScale({
      pageWidth: 200,
      pageHeight: 2000,
      viewportWidth: 800,
      viewportHeight: 600,
      fit: "page",
      zoom: 1,
    }),
    0.3,
  );
  assert.equal(pdfStepZoom(1, 1), 1.25);
  assert.equal(pdfStepZoom(0.25, -1), 0.25);
  assert.equal(pdfStepZoom(5, 1), 5);
});

test("PDF text layer positions combine viewport and glyph transforms", () => {
  const identity = [1, 0, 0, 1, 0, 0];
  const scaled = [2, 0, 0, 2, 10, 20];
  const item = [1, 0, 0, 1, 5, 100];
  const plain = pdfTextLayerPosition(identity, item, 0.8);
  assert.equal(plain.left, 5);
  assert.equal(plain.top, 99.2);
  assert.equal(plain.fontSize, 1);
  assert.equal(plain.angle, 0);
  const larger = pdfTextLayerPosition(scaled, item, 0.8);
  assert.equal(larger.left, 20);
  assert.equal(larger.top, 218.4);
  assert.equal(larger.fontSize, 2);
  assert.ok(Math.abs(larger.angle) < 1e-9);
});

test("PDF and EPUB search helpers count literal case-insensitive matches", () => {
  assert.deepEqual(
    pdfSearchPages(["Paper paper PAPER", "nothing", "A paper page"], "paper"),
    [
      { page: 0, count: 3 },
      { page: 2, count: 1 },
    ],
  );
  assert.deepEqual(pdfSearchPages(["text"], ""), []);
  const epub = epubSearchMatches(
    ["A small cat reads a book by the window.", "The cat naps by the window."],
    "CAT",
  );
  assert.equal(epub.length, 2);
  assert.deepEqual(
    epub.map((hit) => hit.page),
    [0, 1],
  );
  assert.ok(epub[0].excerpt.toLowerCase().includes("cat"));
  assert.equal(epubSearchMatches(["a"], "zzz").length, 0);
  assert.equal(epubSearchMatches(["a a a a"], "a", 2).length, 2);
  assert.equal(epubFontFamily("serif"), "Georgia,serif");
  assert.equal(epubFontFamily("sans"), "system-ui,sans-serif");
  assert.equal(epubFontFamily("dyslexic"), "system-ui,sans-serif");
  assert.equal(epubColumnPageCount(0, 800), 1);
  assert.equal(epubColumnPageCount(800, 800), 1);
  assert.equal(epubColumnPageCount(801, 800), 2);
  assert.equal(epubColumnPageCount(2400, 800), 3);
});

test("reader error responses surface server messages and progress stays clamped", async () => {
  const actionable =
    "This archive item requires lending access; choose a public edition.";
  assert.equal(
    await readerErrorMessage(
      new Response(JSON.stringify({ error: actionable }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      }),
      "The reading file is unavailable.",
    ),
    actionable,
  );
  assert.equal(
    await readerErrorMessage(
      new Response("Temporary failure", { status: 503 }),
      "The reading file is unavailable.",
    ),
    "The reading file is unavailable.",
  );
  assert.equal(
    await readerErrorMessage(
      new Response(
        JSON.stringify({ error: "x".repeat(100) }),
        { headers: { "Content-Length": String(70 * 1024) } },
      ),
      "fallback",
    ),
    "fallback",
  );
  assert.equal(clampProgress(120, 100), 100);
  assert.equal(clampProgress(-4, 100), 0);
  assert.equal(clampProgress(Number.NaN, 100), 0);
  assert.equal(clampProgress(37.6, 100), 38);
});

test("comic object-URL windows stay bounded and include spread neighbours", () => {
  assert.deepEqual(comicUrlWindow({ page: 0, count: 4, radius: 2 }), [0, 1, 2]);
  assert.deepEqual(comicUrlWindow({ page: 2, count: 10, radius: 2 }), [
    0, 1, 2, 3, 4,
  ]);
  assert.deepEqual(
    comicUrlWindow({ page: 2, count: 10, radius: 2, spread: true }),
    [0, 1, 2, 3, 4, 5],
  );
  assert.deepEqual(comicUrlWindow({ page: 9, count: 10, radius: 2 }), [
    7, 8, 9,
  ]);
  assert.deepEqual(comicUrlWindow({ page: 0, count: 0, radius: 2 }), []);
  for (let page = 0; page < 100; page++) {
    const window = comicUrlWindow({ page, count: 100, radius: 2 });
    assert.ok(window.length <= 5);
    assert.ok(window.includes(page));
  }
});
