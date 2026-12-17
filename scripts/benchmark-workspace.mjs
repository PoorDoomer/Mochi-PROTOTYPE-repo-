import { writeFile } from "node:fs/promises";
import assert from "node:assert/strict";
import os from "node:os";
import { pathToFileURL } from "node:url";

const { mergeSnapshots } = await import(
  process.env.MOCHI_MERGE_MODULE
    ? pathToFileURL(process.env.MOCHI_MERGE_MODULE).href
    : "../shared/merge.ts"
);
const results = [];
for (const size of [1000, 10000]) {
  const workspace = {
    deleted: {},
    collections: [],
    annotations: [],
    history: [],
    editionLinks: {},
  };
  const entries = Array.from({ length: size }, (_, i) => ({
    media: { id: `edition:${i}` },
    addedAt: "2026-01-01T00:00:00.000Z",
    progress: i,
    shelf: "In progress",
    position: { kind: "video", seconds: i },
  }));
  const local = { entries, workspace };
  const remote = {
    entries: entries.map((e) => ({
      ...e,
      position: { ...e.position, seconds: 0 },
    })),
    workspace,
  };
  const samples = [];
  for (let run = 0; run < 12; run++) {
    const start = performance.now();
    const merged = mergeSnapshots(local, remote, "local");
    const elapsed = performance.now() - start;
    assert.equal(merged.entries.length, size);
    assert.equal(merged.entries.at(-1).position.seconds, size - 1);
    if (run >= 2) samples.push(elapsed);
  }
  samples.sort((a, b) => a - b);
  results.push({
    entriesPerDevice: size,
    samples,
    p50Ms: samples[4],
    p95Ms: samples[9],
  });
}
const report = {
  node: process.version,
  cpu: os.cpus()[0].model,
  reportedCores: os.cpus().length,
  workload:
    "Fully overlapping libraries, changed video positions; two warmups, ten measured merges per size",
  results,
};
await writeFile(
  process.env.MOCHI_BENCH_OUTPUT || "workspace-benchmark.json",
  JSON.stringify(report, null, 2),
);
console.log(JSON.stringify(report, null, 2));
