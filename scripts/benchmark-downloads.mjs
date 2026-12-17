import { queueHarness } from "../tests/helpers/download-harness.mjs";
import { writeFile } from "node:fs/promises";
import assert from "node:assert/strict";
const samples = [];
for (let i = 0; i < 12; i++) {
  const h = await queueHarness(
    process.env.MOCHI_QUEUE_MODULE || "src/core/downloads.ts",
  );
  try {
    const batch = Array.from({ length: 1000 }, (_, n) => ({
      media: {
        id: "edition:" + n,
        title: "Example chapter collection",
        description: "Representative title metadata ".repeat(20),
      },
      source: "example",
      chapter: String(n),
    }));
    const start = performance.now();
    if (h.queue.enqueueMany) h.queue.enqueueMany(batch);
    else batch.forEach((t) => h.queue.enqueue(t.media, t.source, t.chapter));
    const ms = performance.now() - start;
    assert.equal(h.queue.useDownloads().length, 1000);
    if (i >= 2)
      samples.push({
        ms,
        persistentWrites: h.writes.length,
        serializedCharacters: h.writes.reduce((a, b) => a + b, 0),
      });
  } finally {
    h.close();
  }
}
const sorted = samples.map((s) => s.ms).sort((a, b) => a - b);
const result = {
  node: process.version,
  workload:
    "Queue 1,000 chapters while offline, same metadata, two warmups and ten measured batches; in-memory localStorage isolates serialization from disk",
  p50Ms: sorted[4],
  p95Ms: sorted[9],
  samples,
};
await writeFile(
  process.env.MOCHI_BENCH_OUTPUT || "downloads-benchmark.json",
  JSON.stringify(result, null, 2),
);
console.log(JSON.stringify(result, null, 2));
