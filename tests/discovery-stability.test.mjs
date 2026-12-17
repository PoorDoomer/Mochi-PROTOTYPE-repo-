import assert from "node:assert/strict";
import { test } from "node:test";
import {
  recommendations,
  appendRecommendations,
} from "../src/core/discovery.ts";
const title = (id, kind = "manga") => ({
  id,
  title: id,
  creator: "Test",
  kind,
  source: "demo",
  tags: ["Fantasy"],
  cover: "",
  mangaSource: "reader",
  sourceId: id,
});
test("new catalogs append without moving or repeating a pick and filters can start a fresh order", () => {
  const seed = "2026-12-17";
  const first = recommendations([title("Moon"), title("Night")], [], seed);
  const late = recommendations(
    [title("Day", "anime"), title("Moon"), title("Night")],
    [],
    seed,
  );
  const merged = appendRecommendations(first, late);
  assert.deepEqual(merged.slice(0, 2), first);
  assert.equal(merged.length, 3);
  assert.equal(merged[2].media.id, "Day");
  assert.deepEqual(
    appendRecommendations(merged, late.slice(0, 1)),
    late.slice(0, 1),
  );
  assert.deepEqual(
    recommendations([title("Night"), title("Moon")], [], seed),
    first,
  );
});
