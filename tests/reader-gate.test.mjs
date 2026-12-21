import { test } from "node:test";
import assert from "node:assert/strict";
import { runReaderGateSimulation } from "../src/core/reader-gate.ts";

test("permanent reader gate soak keeps windows, prefetch, comic URLs and text resume bounded", () => {
  const result = runReaderGateSimulation({ pages: 1200, steps: 1500 });
  assert.deepEqual(result.violations, []);
  assert.equal(result.status, "PASS");
  assert.ok(result.stats.pagedTurns >= 1500 * 3);
  assert.ok(result.stats.pagedMaxTargets <= 4);
  assert.ok(result.stats.verticalMaxWindow <= 9);
  assert.ok(result.stats.verticalSteps >= 1500 * 6);
  assert.equal(result.stats.textDrift, 0);
  assert.ok(result.stats.textTurns >= 1500);
  assert.ok(result.stats.comicMaxLive <= 6);
  assert.ok(result.stats.comicRevoked > 0);
  assert.ok(result.stats.pdfChecks >= 3);
  assert.ok(result.stats.epubChecks >= 2);
  assert.deepEqual(
    runReaderGateSimulation({ pages: 1200, steps: 1500 }).stats,
    result.stats,
  );
});
