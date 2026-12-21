import { test } from "node:test";
import assert from "node:assert/strict";
import {
  PrefetchBrain,
  adaptiveBehindDistance,
  plannedPrefetchDistance,
} from "../src/core/reader/prefetch-brain.ts";
import { decodePreviewToken } from "../src/core/reader/preview-token.ts";

test("PrefetchBrain widens flow reads, settles slow readers and respects save-data/constrained caps", () => {
  const brain = new PrefetchBrain();
  let now = 0;
  brain.recordPage(0, now);
  assert.equal(brain.recommend(now).mode, "balanced");
  for (let page = 1; page <= 4; page++) {
    now += 900;
    brain.recordPage(page, now);
  }
  const flow = brain.recommend(now);
  assert.equal(flow.mode, "flow");
  assert.equal(flow.ahead, 4);
  assert.equal(flow.behind, 0);
  assert.equal(plannedPrefetchDistance(2, flow, {}), 4);
  assert.equal(plannedPrefetchDistance(0, flow, {}), 0);
  assert.equal(plannedPrefetchDistance(2, flow, { saveData: true }), 0);
  assert.equal(
    plannedPrefetchDistance(1, flow, { constrained: true }),
    2,
  );
  assert.equal(plannedPrefetchDistance(2, flow, { maxAhead: 3 }), 3);
  assert.equal(adaptiveBehindDistance(2, flow, {}), 0);

  const slow = new PrefetchBrain();
  now = 0;
  slow.recordPage(0, now);
  for (let page = 1; page <= 3; page++) {
    now += 8000;
    slow.recordPage(page, now);
  }
  const settled = slow.recommend(now + 6000);
  assert.equal(settled.mode, "settled");
  assert.equal(plannedPrefetchDistance(2, settled, {}), 2);
  assert.equal(adaptiveBehindDistance(2, settled, {}), 1);
  assert.equal(slow.stats().transitions, 3);

  // Scroll velocity marks a flowing read even without page transitions.
  const scroller = new PrefetchBrain();
  scroller.recordScroll(4000);
  scroller.recordScroll(5000);
  assert.equal(scroller.recommend(0).mode, "flow");
  scroller.reset();
  assert.equal(scroller.stats().transitions, 0);
  // Idle gaps do not poison dwell averages.
  const idle = new PrefetchBrain();
  idle.recordPage(0, 0);
  idle.recordPage(1, 60_000);
  assert.equal(idle.stats().transitions, 0);
});

test("28-byte preview tokens decode into 7x8 nibbles and reject malformed input", () => {
  // 56 nibbles: values 0..15 repeated; pack two nibbles per byte.
  const raw = new Uint8Array(28);
  for (let i = 0; i < 28; i++) {
    const high = (i * 2) % 16;
    const low = (i * 2 + 1) % 16;
    raw[i] = (high << 4) | low;
  }
  const token = Buffer.from(raw).toString("base64url");
  assert.equal(token.length, 38);
  const decoded = decodePreviewToken(token);
  assert.equal(decoded.width, 7);
  assert.equal(decoded.height, 8);
  assert.deepEqual(
    decoded.values,
    Array.from({ length: 56 }, (_, i) => i % 16),
  );
  assert.equal(decodePreviewToken("short"), null);
  assert.equal(decodePreviewToken("!".repeat(38)), null);
  assert.equal(decodePreviewToken(null), null);
  assert.equal(decodePreviewToken(token.slice(0, 37)), null);
});
