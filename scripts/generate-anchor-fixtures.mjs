/**
 * Writes the tiny synthetic EPUB fixtures the reader-anchor tests use. Run
 * `node scripts/generate-anchor-fixtures.mjs` to regenerate them; the output is
 * committed so tests never depend on this script at run time.
 */
import { writeFile, mkdir } from "node:fs/promises";
import { strToU8, zipSync } from "fflate";

const PASSAGE =
  "Mochi carried the folded map across the winter market while lanterns hummed above the frozen canal.";
const OUT = "tests/fixtures/reader";

function epub({ title, spine, chapters }) {
  const manifest = spine
    .map((id, i) => `<item id="${id}" href="chapter${i + 1}.xhtml" media-type="application/xhtml+xml"></item>`)
    .join("");
  const itemrefs = spine.map((id) => `<itemref idref="${id}"></itemref>`).join("");
  const files = {
    mimetype: strToU8("application/epub+zip"),
    "META-INF/container.xml": strToU8(
      '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"></rootfile></rootfiles></container>',
    ),
    "OEBPS/content.opf": strToU8(
      `<?xml version="1.0"?><package version="3.0" xmlns="http://www.idpf.org/2007/opf"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${title}</dc:title><dc:language>en</dc:language></metadata><manifest>${manifest}</manifest><spine>${itemrefs}</spine></package>`,
    ),
  };
  chapters.forEach((html, i) => {
    files[`OEBPS/chapter${i + 1}.xhtml`] = strToU8(
      `<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml" lang="en"><head><title>${title} ${i + 1}</title></head><body>${html}</body></html>`,
    );
  });
  return zipSync(files);
}

const filler = (name) =>
  `<h1>${name}</h1><p>Filler chapter ${name} that is unrelated to the marked passage.</p>`;

const original = {
  title: "The Lantern (first edition)",
  spine: ["ch01", "ch02", "ch03", "ch04"],
  chapters: [
    filler("The Lantern"),
    `<h1>The Winter Market</h1><p>${PASSAGE}</p><p>She counted three bells and turned home.</p>`,
    filler("The Ferry"),
    filler("The Orchard"),
  ],
};
const revised = {
  title: "The Lantern (revised edition)",
  // Four new front chapters push the marked chapter beyond the bounded
  // neighborhood of its old index, and every spine id changed.
  spine: ["r00", "r01", "r02", "r03", "r10", "r11", "r12", "r13"],
  chapters: [
    filler("Author's note"),
    filler("Maps and thanks"),
    filler("A new preface"),
    filler("A second preface"),
    filler("The Lantern, revised"),
    `<h1>The Winter Market, revised</h1><p>${PASSAGE}</p><p>The ending was rewritten.</p>`,
    filler("The Ferry, revised"),
    filler("The Orchard, revised"),
  ],
};
const sameSpine = {
  title: "The Lantern (third printing)",
  spine: original.spine,
  chapters: [
    filler("The Lantern"),
    `<h1>The Winter Market</h1><p>${PASSAGE}</p><p>She counted four bells and turned home.</p>`,
    filler("The Ferry"),
    filler("The Orchard"),
  ],
};
const repeated = {
  title: "The Lantern (collected)",
  spine: ["p01", "p02", "p03", "p04"],
  chapters: [
    filler("The Lantern"),
    `<h1>The Winter Market</h1><p>${PASSAGE}</p>`,
    filler("The Ferry"),
    `<h1>The Return</h1><p>Years later: ${PASSAGE}</p>`,
  ],
};

await mkdir(OUT, { recursive: true });
for (const [name, book] of Object.entries({
  "original.epub": original,
  "revised.epub": revised,
  "revised-same-spine.epub": sameSpine,
  "repeated.epub": repeated,
})) {
  await writeFile(`${OUT}/${name}`, epub(book));
  console.log("wrote", `${OUT}/${name}`);
}
