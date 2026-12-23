import { test } from "node:test";
import assert from "node:assert/strict";
import {
  canonicalDiscoverySearch,
  normalizeDiscoveryFormat,
} from "../src/core/discovery-url.ts";

test("discovery URLs accept type as a first-class kind alias", () => {
  assert.equal(
    canonicalDiscoverySearch("?type=manga&format=manhwa&q=garden"),
    "?kind=manga&format=manhwa&q=garden",
  );
  assert.equal(canonicalDiscoverySearch("?type=book"), "?kind=book");
  assert.equal(canonicalDiscoverySearch("?type=movie&source=builtin"), "?kind=movie&source=builtin");
});

test("legacy manhwa/manhua/webtoon kind values normalize to manga + format", () => {
  assert.equal(
    canonicalDiscoverySearch("?kind=manhwa"),
    "?kind=manga&format=manhwa",
  );
  assert.equal(
    canonicalDiscoverySearch("?kind=manhua&source=builtin"),
    "?kind=manga&format=manhua&source=builtin",
  );
  assert.equal(
    canonicalDiscoverySearch("?kind=webtoon&q=tower"),
    "?kind=manga&format=webtoon&q=tower",
  );
});

test("canonical URLs are stable and preserve unrelated filters", () => {
  assert.equal(
    canonicalDiscoverySearch("?q=garden"),
    "?q=garden",
  );
  assert.equal(
    canonicalDiscoverySearch("?kind=manga&format=manhwa"),
    "?kind=manga&format=manhwa",
  );
  assert.equal(
    canonicalDiscoverySearch("?kind=manga&format=bad&author=Kim"),
    "?kind=manga&author=Kim",
  );
  assert.equal(canonicalDiscoverySearch(""), "");
  assert.equal(normalizeDiscoveryFormat("manhwa"), "manhwa");
  assert.equal(normalizeDiscoveryFormat("Manhwa"), "");
  assert.equal(normalizeDiscoveryFormat("bad"), "");
});
