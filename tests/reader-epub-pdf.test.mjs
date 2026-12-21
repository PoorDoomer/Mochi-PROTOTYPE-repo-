import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildEpubCfi,
  normalizeEpubCfi,
  parseEpubCfi,
} from "../src/core/reader/epub-cfi.ts";
import {
  extractPdfReferences,
  findPdfReferenceTarget,
} from "../src/core/reader/pdf-references.ts";

test("EPUB CFI generation round-trips spine and character offsets", () => {
  const cfi = buildEpubCfi({ spineIndex: 2, charOffset: 150 });
  assert.equal(cfi, "epubcfi(/6/6!/4/2/300)");
  assert.deepEqual(parseEpubCfi(cfi), {
    spineIndex: 2,
    charOffset: 150,
    cfi,
  });
  assert.equal(normalizeEpubCfi(cfi), cfi);
  assert.equal(buildEpubCfi({ spineIndex: -5, charOffset: -10 }), "epubcfi(/6/2!/4/2/0)");
  assert.equal(parseEpubCfi("epubcfi(/6/3!/4/2/10)"), null);
  assert.equal(parseEpubCfi("epubcfi(bad)"), null);
  assert.equal(parseEpubCfi("not a cfi"), null);
  assert.equal(normalizeEpubCfi("epubcfi(/6/x!/4/2/1)"), null);
});

test("PDF reference extraction dedupes labels and finds caption/reference targets", () => {
  const refs = extractPdfReferences(
    "As shown in Fig. 3 and Table 2, see [12], [12], Eq. (4). Figure 3 again.",
  );
  const kinds = refs.map((ref) => ref.kind).sort();
  assert.deepEqual(kinds, ["citation", "equation", "figure", "table"]);
  const citations = refs.filter((ref) => ref.kind === "citation");
  assert.equal(citations.length, 1);
  assert.equal(citations[0].label, "[12]");
  assert.equal(extractPdfReferences("").length, 0);
  const figure = refs.find((ref) => ref.kind === "figure");
  assert.equal(figure.label, "Fig. 3");
  const pages = [
    "As shown in Fig. 3, results improve.",
    "References\n[12] A. Author, 2024.",
    "Fig. 3: Accuracy chart\nTable 2: Results",
  ];
  const figureTarget = findPdfReferenceTarget([pages[0], pages[2]], figure, {
    excludePage: 0,
  });
  assert.equal(figureTarget.page, 1);
  const citationTarget = findPdfReferenceTarget(pages, citations[0], {
    excludePage: 0,
  });
  assert.equal(citationTarget.page, 1);
  const table = refs.find((ref) => ref.kind === "table");
  const tableTarget = findPdfReferenceTarget(pages, table, { excludePage: 0 });
  assert.equal(tableTarget.page, 2);
  assert.equal(
    findPdfReferenceTarget(["nothing"], figure, { excludePage: 0 }),
    null,
  );
});
