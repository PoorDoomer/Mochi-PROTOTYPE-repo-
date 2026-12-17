/** Reads a synthetic EPUB fixture the way the reader does: spine order + text. */
import { readFile } from "node:fs/promises";
import { unzipSync, strFromU8 } from "fflate";
import { chapterText } from "../../src/core/anchors.ts";

export async function readEpub(path) {
  const files = unzipSync(new Uint8Array(await readFile(path)));
  const opf = strFromU8(files["OEBPS/content.opf"]);
  const manifest = new Map(
    [...opf.matchAll(/<item id="([^"]+)" href="([^"]+)"/g)].map((m) => [
      m[1],
      m[2],
    ]),
  );
  const spine = [...opf.matchAll(/<itemref idref="([^"]+)"/g)].map((m) => m[1]);
  const chapters = spine.map((idref) => {
    const html = strFromU8(files["OEBPS/" + manifest.get(idref)]);
    return {
      spineId: idref,
      html,
      text: chapterText(html.replace(/^[\s\S]*<body>|<\/body>[\s\S]*$/g, "")),
    };
  });
  return { chapters };
}

export const PASSAGE =
  "Mochi carried the folded map across the winter market while lanterns hummed above the frozen canal.";
