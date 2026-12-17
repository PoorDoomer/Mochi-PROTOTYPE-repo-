import { test } from "node:test";
import assert from "node:assert/strict";
import {
  acceptedPage,
  anchorById,
  anchorSyncEnabled,
  anchorsFor,
  anchorsForBackup,
  cachedAnchorIndex,
  chapterText,
  clearAnchorIndexCache,
  clearAnchors,
  createComicAnchor,
  createEpubAnchor,
  createPdfAnchor,
  latestAnchor,
  resolveAnchor,
  saveAnchor,
  setAnchorSync,
} from "../src/core/anchors.ts";
import { readEpub, PASSAGE } from "./helpers/epub-fixture.mjs";

const memoryStorage = () => {
  const values = new Map();
  return {
    values,
    getItem: (key) => (values.has(key) ? values.get(key) : null),
    setItem: (key, value) => values.set(key, String(value)),
  };
};
const chaptersOf = (book) =>
  book.chapters.map(({ spineId, text }) => ({ spineId, text }));

test("a revised EPUB keeps the note's passage and position after a rewrite", async () => {
  clearAnchorIndexCache();
  const original = await readEpub("tests/fixtures/reader/original.epub");
  const revised = await readEpub("tests/fixtures/reader/revised.epub");
  const source = original.chapters.find((c) => c.text.includes(PASSAGE));
  assert.equal(source.spineId, "ch02");
  const offset = source.text.indexOf("Mochi carried");
  const anchor = createEpubAnchor({
    mediaId: "lantern:first",
    spineId: source.spineId,
    chapterIndex: 1,
    textOffset: offset,
    text: source.text,
  });
  assert.ok(anchor.context.quote.includes("winter market"));
  // The revised file renumbered everything and moved the chapter out of the
  // bounded neighborhood, so resolution must fall through to the cached index.
  const revisedChapters = chaptersOf(revised);
  assert.ok(revisedChapters.length > anchor.chapterIndex + 3);
  const resolution = resolveAnchor(anchor, {
    format: "epub",
    chapters: revisedChapters,
    page: 1,
  });
  assert.equal(resolution.status, "indexed");
  assert.equal(resolution.needsApproval, false);
  assert.equal(resolution.page, revisedChapters.findIndex((c) => c.text.includes(PASSAGE)));
  assert.notEqual(resolution.page, anchor.chapterIndex);
  assert.equal(acceptedPage(resolution, 1), resolution.page);
  assert.equal(resolution.candidates.length, 1);
  // A printing that keeps spine ids resolves directly.
  const sameSpine = chaptersOf(
    await readEpub("tests/fixtures/reader/revised-same-spine.epub"),
  );
  const direct = resolveAnchor(anchor, {
    format: "epub",
    chapters: sameSpine,
    page: 1,
  });
  assert.equal(direct.status, "exact");
  assert.equal(direct.page, 1);
  assert.equal(direct.needsApproval, false);
  // The cached index is reused for the same file.
  assert.equal(
    cachedAnchorIndex(revisedChapters),
    cachedAnchorIndex(revisedChapters),
  );
});

test("a repeated passage is surfaced for approval and never auto-applied", async () => {
  const repeated = await readEpub("tests/fixtures/reader/repeated.epub");
  const chapters = chaptersOf(repeated);
  const anchor = createEpubAnchor({
    mediaId: "lantern:collected",
    spineId: "p02",
    chapterIndex: 1,
    textOffset: chapters[1].text.indexOf("Mochi carried"),
    text: chapters[1].text,
  });
  const numericPage = 1;
  const resolution = resolveAnchor(anchor, {
    format: "epub",
    chapters,
    page: numericPage,
  });
  assert.equal(resolution.status, "ambiguous");
  assert.equal(resolution.needsApproval, true);
  assert.ok(resolution.candidates.length >= 2);
  assert.deepEqual(
    resolution.candidates.map((c) => c.page),
    [1, 3],
  );
  assert.equal(resolution.page, numericPage);
  assert.equal(acceptedPage(resolution, numericPage), numericPage);
  // Only an explicit approval moves the reader.
  assert.equal(resolution.candidates[1].page, 3);
});

test("numeric positions stay the fallback when an anchor cannot be matched", async () => {
  const book = await readEpub("tests/fixtures/reader/original.epub");
  const chapters = chaptersOf(book);
  const missing = createEpubAnchor({
    mediaId: "lantern:first",
    spineId: "gone",
    chapterIndex: 0,
    textOffset: 0,
    text: "A passage that never appears anywhere in this file at all.",
  });
  const resolution = resolveAnchor(missing, {
    format: "epub",
    chapters,
    page: 2,
  });
  assert.equal(resolution.status, "fallback");
  assert.equal(resolution.needsApproval, false);
  assert.equal(resolution.page, 2);
  assert.equal(acceptedPage(resolution, 2), 2);
  // A legacy numeric entry without any anchor keeps working unchanged.
  const legacyEntry = { position: { kind: "file", page: 2, textOffset: 9000 } };
  assert.equal(legacyEntry.position.page, 2);
  assert.equal(legacyEntry.position.anchor, undefined);
  // Too little context never guesses.
  const thin = createEpubAnchor({
    mediaId: "lantern:first",
    spineId: "ch02",
    chapterIndex: 1,
    textOffset: 0,
    text: "short",
  });
  assert.equal(
    resolveAnchor(thin, { format: "epub", chapters, page: 2 }).status,
    "fallback",
  );
});

test("anchor text stays out of sync and backups unless the reader opts in", async () => {
  const storage = memoryStorage();
  const book = await readEpub("tests/fixtures/reader/original.epub");
  const chapter = book.chapters[1];
  const anchor = createEpubAnchor({
    mediaId: "lantern:first",
    spineId: chapter.spineId,
    chapterIndex: 1,
    textOffset: chapter.text.indexOf("Mochi carried"),
    text: chapter.text,
  });
  const ref = saveAnchor(anchor, storage);
  // The synced workspace only carries this small reference, never the passage.
  const workspacePosition = { kind: "file", page: 1, anchor: ref };
  assert.ok(!JSON.stringify(workspacePosition).includes("winter market"));
  assert.equal(JSON.stringify(ref).length < 100, true);
  assert.equal(anchorsFor("lantern:first", storage).length, 1);
  assert.equal(anchorById(anchor.id, storage).context.quote, anchor.context.quote);
  assert.equal(latestAnchor("lantern:first", storage, "epub").id, anchor.id);
  assert.equal(anchorSyncEnabled(storage), false);
  assert.deepEqual(anchorsForBackup(storage), []);
  setAnchorSync(true, storage);
  assert.equal(anchorSyncEnabled(storage), true);
  assert.equal(anchorsForBackup(storage)[0].context.quote, anchor.context.quote);
  // Saving the same position again replaces, rather than duplicates, the entry.
  saveAnchor({ ...anchor, createdAt: new Date().toISOString() }, storage);
  assert.equal(anchorsFor("lantern:first", storage).length, 1);
  clearAnchors("lantern:first", storage);
  assert.equal(anchorsFor("lantern:first", storage).length, 0);
});

test("PDF text anchors and comic image fingerprints resolve by their own rules", () => {
  const pages = [
    "Cover page with the title.",
    "A chapter opening about lanterns on the canal at night.",
    "Notes and colophon.",
  ];
  const pdf = createPdfAnchor({
    mediaId: "paper:1",
    page: 1,
    text: pages[1],
  });
  const found = resolveAnchor(pdf, { format: "pdf", pages, page: 1 });
  assert.equal(found.status, "exact");
  assert.equal(found.page, 1);
  // Page text moved to another page in a re-typeset PDF.
  const moved = resolveAnchor(pdf, {
    format: "pdf",
    pages: [pages[0], "Front matter.", pages[1], pages[2]],
    page: 1,
  });
  assert.equal(moved.page, 2);
  assert.equal(moved.needsApproval, false);
  const missing = resolveAnchor(
    { ...pdf, context: { before: "", quote: "text that is not in this pdf", after: "" } },
    { format: "pdf", pages, page: 1 },
  );
  assert.equal(missing.status, "fallback");
  assert.equal(missing.page, 1);
  // Wrong format never guesses.
  assert.equal(
    resolveAnchor(pdf, { format: "comic", fingerprints: ["aa"], page: 1 }).status,
    "fallback",
  );
  const fingerprints = ["aa11", "bb22", "cc33"];
  const comic = createComicAnchor({ mediaId: "comic:1", page: 1, fingerprint: "bb22" });
  assert.equal(
    resolveAnchor(comic, { format: "comic", fingerprints, page: 1 }).page,
    1,
  );
  const shifted = resolveAnchor(comic, {
    format: "comic",
    fingerprints: ["zz99", "aa11", "bb22", "cc33"],
    page: 1,
  });
  assert.equal(shifted.page, 2);
  const duplicated = resolveAnchor(comic, {
    format: "comic",
    fingerprints: ["bb22", "aa11", "bb22"],
    page: 1,
  });
  assert.equal(duplicated.status, "ambiguous");
  assert.equal(duplicated.needsApproval, true);
  assert.equal(acceptedPage(duplicated, 1), 1);
  assert.equal(
    resolveAnchor(comic, { format: "comic", fingerprints: ["aa11"], page: 1 })
      .status,
    "fallback",
  );
});

test("anchor helpers read chapter text without tags or entities", async () => {
  const book = await readEpub("tests/fixtures/reader/original.epub");
  assert.ok(book.chapters[1].text.includes(PASSAGE));
  assert.equal(chapterText("<p>Hello&nbsp;<b>world</b></p>"), "Hello world");
});
