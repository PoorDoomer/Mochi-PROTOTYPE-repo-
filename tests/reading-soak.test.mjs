import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { paginate, pageForOffset } from "../src/core/textPages.ts";
import { pageAnchor } from "../src/core/journeys.ts";

test("hundreds of reading turns resume from the stored offset without page drift", () => {
  for (const book of ["alice", "pride"]) {
    const text = readFileSync("public/assets/" + book + ".txt", "utf8");
    const { starts, chapters } = paginate(text);
    const pages = starts.length;
    assert.ok(pages > 5 && chapters.length > 5);
    let page = 0,
      checkpoint = null;
    for (let turn = 1; turn <= 720; turn++) {
      if (turn % 97 === 0)
        page = chapters[(turn / 97) % chapters.length].page;
      else if (turn % 41 === 0) page = pageAnchor(page - 3, pages, 1);
      else page = pageAnchor(page + 1, pages, 1);
      checkpoint = { page, textOffset: starts[page] };
      assert.equal(pageForOffset(starts, checkpoint.textOffset), page);
      assert.ok(!/[\uDC00-\uDFFF]/.test(text[starts[page]]));
      // A reopen rebuilds the page from the stored offset only.
      page = pageForOffset(starts, checkpoint.textOffset);
      assert.equal(page, checkpoint.page);
    }
  }
});
