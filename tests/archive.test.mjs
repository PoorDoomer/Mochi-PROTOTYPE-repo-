import { test } from "node:test";
import assert from "node:assert/strict";
import { zipSync, strToU8 } from "fflate";
import { unpack } from "../src/core/archive.ts";
test("archives reject traversal and oversized inflation before opening", () => {
  assert.throws(
    () => unpack(zipSync({ "../outside.txt": strToU8("no") })),
    /unsafe/,
  );
  assert.throws(
    () => unpack(zipSync({ "large.txt": new Uint8Array(21 * 1024 * 1024) })),
    /limits/,
  );
  const files = unpack(zipSync({ "chapter.txt": strToU8("safe") }));
  assert.equal(new TextDecoder().decode(files["chapter.txt"]), "safe");
});
