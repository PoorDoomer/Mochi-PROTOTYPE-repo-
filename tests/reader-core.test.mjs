import { test } from "node:test";
import assert from "node:assert/strict";
import {
  HeightIndex,
  ReaderSession,
  anchorPage,
  estimatedPageSlotHeight,
  nextPagedStep,
  planSpreads,
  previousPagedStep,
} from "../src/reader-core/index.ts";

test("HeightIndex supports O(log N) offsets, lookup and incremental updates", () => {
  const heights = [100, 200, 50, 300, 75, 125];
  const index = new HeightIndex(heights);
  assert.equal(index.size, 6);
  assert.equal(index.totalHeight(), 850);
  assert.equal(index.offsetOf(0), 0);
  assert.equal(index.offsetOf(1), 100);
  assert.equal(index.offsetOf(3), 350);
  assert.equal(index.offsetOf(99), 850);
  assert.equal(index.indexAt(-20), 0);
  assert.equal(index.indexAt(0), 0);
  assert.equal(index.indexAt(99), 0);
  assert.equal(index.indexAt(100), 1);
  assert.equal(index.indexAt(299), 1);
  assert.equal(index.indexAt(300), 2);
  assert.equal(index.indexAt(350), 3);
  assert.equal(index.indexAt(849), 5);
  assert.equal(index.indexAt(10_000), 5);

  const delta = index.setHeight(1, 260);
  assert.equal(delta, 60);
  assert.equal(index.totalHeight(), 910);
  assert.equal(index.offsetOf(2), 360);
  assert.equal(index.indexAt(360), 2);
  assert.equal(index.setHeight(1, 260), 0);
  assert.equal(index.setHeight(-1, 10), 0);
  assert.equal(index.setHeight(99, 10), 0);

  // Random updates stay consistent with the linear reference model.
  let seed = 7;
  const rand = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
  const model = heights.slice();
  const big = new HeightIndex(model.slice());
  for (let step = 0; step < 2000; step++) {
    const at = Math.floor(rand() * model.length);
    const next = 20 + Math.round(rand() * 400);
    model[at] = next;
    big.setHeight(at, next);
    const prefix = model.slice(0, at).reduce((sum, value) => sum + value, 0);
    assert.equal(big.offsetOf(at), prefix);
    const total = model.reduce((sum, value) => sum + value, 0);
    assert.equal(big.totalHeight(), total);
    const probe = Math.floor(rand() * total);
    let expected = 0;
    let passed = 0;
    for (let i = 0; i < model.length; i++) {
      if (passed + model[i] > probe) {
        expected = i;
        break;
      }
      passed += model[i];
      expected = i;
    }
    assert.equal(big.indexAt(probe), expected);
  }

  big.reset([10, 20, 30]);
  assert.equal(big.size, 3);
  assert.equal(big.totalHeight(), 60);
  assert.equal(big.offsetOf(2), 30);
  assert.equal(big.indexAt(35), 2);
  assert.equal(estimatedPageSlotHeight(800, 0.5, 10), 1610);
  assert.equal(estimatedPageSlotHeight(800, undefined, 0), 800 / 0.7);
});

test("smart spreads pair portraits, isolate landscape pages and honor cover offset", () => {
  const portraits = planSpreads(5, () => 0.7);
  assert.deepEqual(portraits, [[0, 1], [2, 3], [4]]);
  const mixed = planSpreads(5, (index) =>
    index === 1 || index === 4 ? 1.6 : 0.7,
  );
  assert.deepEqual(mixed, [[0], [1], [2, 3], [4]]);
  const offset = planSpreads(5, () => 0.7, { offset: true });
  assert.deepEqual(offset, [[0], [1, 2], [3, 4]]);
  assert.deepEqual(planSpreads(0, () => 0.7), []);
  assert.equal(anchorPage(3, 10, 2, mixed), 2);
  assert.equal(anchorPage(2, 10, 2, mixed), 2);
  assert.equal(anchorPage(3, 10, 2, null), 2);
});

test("paged navigation and headless ReaderSession handle edges and chapters", () => {
  const spreads = [[0, 1], [2, 3], [4]];
  assert.equal(nextPagedStep(0, 2, 5, spreads), 2);
  assert.equal(nextPagedStep(2, 2, 5, spreads), 4);
  assert.equal(nextPagedStep(4, 2, 5, spreads), null);
  assert.equal(previousPagedStep(4, 2, 5, spreads), 2);
  assert.equal(previousPagedStep(0, 2, 5, spreads), null);
  assert.equal(nextPagedStep(0, 2, 4), 2);
  assert.equal(nextPagedStep(2, 2, 4), null);

  const session = new ReaderSession({
    pageCount: 20,
    mode: "paged",
    spread: true,
    direction: "rtl",
  });
  const snapshots = [];
  const unsubscribe = session.subscribe((snapshot) =>
    snapshots.push(snapshot.page),
  );
  assert.equal(session.move(1, () => 0.7), "moved");
  assert.equal(session.page, 2);
  assert.equal(session.move(-1, () => 0.7), "moved");
  assert.equal(session.page, 0);
  assert.equal(session.move(-1, () => 0.7), "start");
  session.setLayout({ mode: "webtoon", pageCount: 3 });
  session.setPage(99);
  assert.equal(session.page, 2);
  assert.equal(session.move(1), "end");
  assert.equal(session.move(-1), "moved");
  assert.equal(session.page, 1);
  assert.ok(snapshots.length >= 3);
  unsubscribe();
  session.setPage(0);
  assert.equal(snapshots.at(-1), 1);
});
