import test from "node:test";
import assert from "node:assert/strict";
import {
  findNavItem,
  mapTocToSpine,
  parseEpubNav,
  parseEpubNcx,
  resolveEpubPath,
} from "../src/core/reader/epub-toc.ts";
import {
  prefetchByteBudget,
  prefetchCandidates,
  selectPrefetchWithinBudget,
} from "../src/core/reader/prefetch-budget.ts";
import {
  comicStripWindow,
  formatLayoutPreset,
  keyboardPagedStep,
  readerKeyAction,
  smartComicSpreads,
  swipeStep,
  tapZoneStep,
} from "../src/core/reader/reader-interaction.ts";

test("EPUB nav and NCX TOCs resolve paths and map to spine indexes", () => {
  const nav =
    '<html xmlns:epub="http://www.idpf.org/2007/ops"><body>' +
    '<nav epub:type="toc"><ol>' +
    '<li><a href="one.xhtml">First lantern</a><ol>' +
    '<li><a href="two.xhtml#shelf">Second shelf</a></li>' +
    "</ol></li></ol></nav></body></html>";
  const navEntries = parseEpubNav(nav, "OEBPS/nav.xhtml");
  assert.equal(navEntries.length, 2);
  assert.equal(navEntries[0].title, "First lantern");
  assert.equal(navEntries[0].path, "OEBPS/one.xhtml");
  assert.equal(navEntries[0].depth, 0);
  assert.equal(navEntries[1].path, "OEBPS/two.xhtml");
  assert.equal(navEntries[1].fragment, "shelf");
  assert.equal(navEntries[1].depth, 1);

  const ncx =
    "<ncx><navMap>" +
    '<navPoint id="p1"><navLabel><text>One</text></navLabel><content src="one.xhtml"/>' +
    '<navPoint id="p2"><navLabel><text>Two</text></navLabel><content src="two.xhtml#shelf"/></navPoint>' +
    "</navPoint></navMap></ncx>";
  const ncxEntries = parseEpubNcx(ncx, "OEBPS/toc.ncx");
  assert.equal(ncxEntries.length, 2);
  assert.equal(ncxEntries[0].title, "One");
  assert.equal(ncxEntries[0].path, "OEBPS/one.xhtml");
  assert.equal(ncxEntries[1].depth, 1);
  assert.equal(ncxEntries[1].fragment, "shelf");

  const mapped = mapTocToSpine(navEntries, [
    "OEBPS/preface.xhtml",
    "OEBPS/one.xhtml",
  ]);
  assert.equal(mapped.length, 1);
  assert.equal(mapped[0].spineIndex, 1);
  assert.equal(resolveEpubPath("../shared/a.xhtml", "OEBPS/text/b.xhtml"), "OEBPS/shared/a.xhtml");
  assert.equal(findNavItem([{ href: "a.xhtml", properties: "" }, { href: "nav.xhtml", properties: "nav" }]), "nav.xhtml");
});

test("prefetch byte budgets scale with quality and select within the envelope", () => {
  const saver = prefetchByteBudget({ quality: "saver", mode: "webtoon", imageWidth: 800 });
  const auto = prefetchByteBudget({ quality: "auto", mode: "webtoon", imageWidth: 1600 });
  const high = prefetchByteBudget({ quality: "high", mode: "webtoon", imageWidth: 2400 });
  const original = prefetchByteBudget({ quality: "original", mode: "webtoon", imageWidth: 2400 });
  assert.ok(saver > 0 && auto > saver && high > auto && original >= high);
  assert.equal(prefetchByteBudget({ quality: "auto", mode: "paged", imageWidth: 1600, saveData: true }), 0);
  assert.ok(prefetchByteBudget({ quality: "auto", mode: "paged", imageWidth: 1600, constrained: true }) < auto);

  const candidates = prefetchCandidates([0, 1, 2, 3], [
    { width: 1200, height: 1800 },
    { width: 1200, height: 1800 },
    { width: 1200, height: 1800 },
    { width: 1200, height: 1800 },
  ], { imageWidth: 1600, quality: "auto" });
  assert.ok(candidates.every((item) => item.estimatedBytes > 0));
  const one = selectPrefetchWithinBudget(candidates, 1);
  assert.equal(one.length, 1, "the immediate next page always wins");
  const two = selectPrefetchWithinBudget(candidates, candidates[0].estimatedBytes * 2 + 1);
  assert.equal(two.length, 2);
  assert.deepEqual(selectPrefetchWithinBudget(candidates, 0), []);
});

test("shared gestures and keyboard honor direction, taps, swipes and smart spreads", () => {
  assert.equal(swipeStep({ dx: -90, dy: 5, direction: "ltr" }), 1);
  assert.equal(swipeStep({ dx: 90, dy: 5, direction: "ltr" }), -1);
  assert.equal(swipeStep({ dx: 90, dy: 5, direction: "rtl" }), 1);
  assert.equal(swipeStep({ dx: 20, dy: 90, direction: "ltr" }), 0);
  assert.equal(tapZoneStep({ xRatio: 0.95, direction: "ltr" }), 1);
  assert.equal(tapZoneStep({ xRatio: 0.95, direction: "rtl" }), -1);
  assert.equal(tapZoneStep({ xRatio: 0.95, direction: "rtl", tapZones: "reverse" }), 1);
  assert.equal(tapZoneStep({ xRatio: 0.5, direction: "ltr" }), 0);
  assert.equal(tapZoneStep({ xRatio: 0.95, direction: "ltr", tapZones: "off" }), 0);
  assert.equal(keyboardPagedStep("ArrowLeft", "rtl"), 1);
  assert.equal(keyboardPagedStep("ArrowRight", "ltr"), 1);
  assert.equal(readerKeyAction("f"), "immersive");
  assert.equal(readerKeyAction("?", {}), "shortcuts");
  assert.equal(readerKeyAction("ArrowRight", { canNext: false }), null);
  assert.equal(readerKeyAction("Home"), "first");
  assert.equal(readerKeyAction("N", { hasNextChapter: true }), "chapter-next");

  assert.deepEqual(formatLayoutPreset("manhwa"), { mode: "webtoon", direction: "ltr", fit: "width" });
  assert.deepEqual(formatLayoutPreset("manhua"), { mode: "webtoon", direction: "ltr", fit: "width" });
  assert.deepEqual(formatLayoutPreset("manga"), { mode: "paged", direction: "rtl", fit: "height" });

  const mixed = smartComicSpreads(5, (index) => (index === 1 ? 1.6 : 0.7));
  assert.deepEqual(mixed, [[0], [1], [2, 3], [4]]);
  assert.deepEqual(smartComicSpreads(5, () => 0.7, { coverAlone: true }), [[0], [1, 2], [3, 4]]);
  const small = comicStripWindow({ page: 2, count: 10, radius: 2 });
  assert.deepEqual(small, { start: 0, end: 9, virtualized: false });
  const large = comicStripWindow({ page: 50, count: 200, radius: 2 });
  assert.deepEqual(large, { start: 48, end: 52, virtualized: true });
});
