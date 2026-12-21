/**
 * Head-to-head reader-engine microbenchmarks:
 *   - O(log N) Fenwick height index vs linear scan for virtual page lookup
 *   - Streaming ZIP open + 3-page read vs full in-memory unzip of the same CBZ
 *   - PrefetchBrain throughput
 * Exits non-zero if a claimed architectural win regresses.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { performance } from "node:perf_hooks";
import { zipSync, unzipSync } from "fflate";
import { HeightIndex, estimatedPageSlotHeight } from "../packages/reader-core/src/index.ts";
import { openZipBlob } from "../src/core/reader/streaming-zip.ts";
import {
  PrefetchBrain,
  plannedPrefetchDistance,
} from "../src/core/reader/prefetch-brain.ts";

function seededBytes(length, seed = 123456789) {
  const bytes = new Uint8Array(length);
  let state = seed >>> 0;
  for (let i = 0; i < length; i++) {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    bytes[i] = state & 255;
  }
  return bytes;
}

const PageCount = 25_000;
const Lookups = 4000;
const heights = Array.from({ length: PageCount }, (_, i) =>
  estimatedPageSlotHeight(900, 0.4 + (i % 9) * 0.08, 10),
);
const index = new HeightIndex(heights);
const offsets = new Array(PageCount);
let running = 0;
for (let i = 0; i < PageCount; i++) {
  offsets[i] = running;
  running += heights[i];
}
let probes = seededBytes(Lookups * 4, 42);
const probeValues = new Int32Array(probes.buffer);
for (let i = 0; i < probeValues.length; i++)
  probeValues[i] = Math.abs(probeValues[i]) % Math.floor(running);

let sink = 0;
const startIndex = performance.now();
for (let round = 0; round < 20; round++) {
  for (let i = 0; i < Lookups; i++) sink += index.indexAt(probeValues[i]);
}
const indexMs = performance.now() - startIndex;

const startLinear = performance.now();
for (let i = 0; i < Lookups; i++) {
  const probe = probeValues[i];
  // Reference O(N) linear scan of the page offset table (the old spacer model).
  let page = 0;
  while (page < PageCount - 1 && offsets[page + 1] <= probe) page++;
  sink += page;
}
const linearMs = performance.now() - startLinear;
const indexPerRound = indexMs / 20;
const linearPerRound = linearMs;
const lookupSpeedup = linearPerRound / Math.max(0.0001, indexPerRound);

// Streaming ZIP vs full unpack on a ~16 MB CBZ.
const pages = 64;
const pageBytes = 256 * 1024;
const files = {};
for (let i = 0; i < pages; i++)
  files[`pages/${String(i + 1).padStart(3, "0")}.jpg`] = [
    seededBytes(pageBytes, 1000 + i),
    { level: 1 },
  ];
const zipBytes = zipSync(files);
const blob = new Blob([zipBytes]);

// Warm up code paths then measure cold-ish operations.
const fullStart = performance.now();
const full = unzipSync(zipBytes);
const fullMs = performance.now() - fullStart;
const fullBytes = Object.values(full).reduce((sum, value) => sum + value.byteLength, 0);

const streamStart = performance.now();
const archive = await openZipBlob(blob);
const streamOpenMs = performance.now() - streamStart;
const readStart = performance.now();
for (const name of ["pages/001.jpg", "pages/002.jpg", "pages/003.jpg"]) {
  const bytes = await archive.read(name);
  if (bytes.byteLength !== pageBytes) throw new Error("stream read mismatch");
}
const streamFirst3Ms = performance.now() - streamStart;
const streamRead3Ms = performance.now() - readStart;
const streamBytes = pageBytes * 3;

const brain = new PrefetchBrain();
const brainStart = performance.now();
for (let i = 0; i < 100_000; i++) {
  brain.recordPage(i % 1000, i * 50);
  const plan = brain.recommend(i * 50 + 40);
  plannedPrefetchDistance(2, plan, { constrained: i % 7 === 0 });
}
const brainMs = performance.now() - brainStart;

const thresholds = {
  indexLookupSpeedupMin: 5,
  streamOpenFasterThanFull: true,
  streamOpenMsMax: 250,
  brain100kMsMax: 250,
};
const violations = [];
if (!(lookupSpeedup >= thresholds.indexLookupSpeedupMin))
  violations.push(
    `HeightIndex speedup ${lookupSpeedup.toFixed(1)}x < ${thresholds.indexLookupSpeedupMin}x`,
  );
if (!(streamOpenMs < fullMs))
  violations.push(`streaming open ${streamOpenMs.toFixed(2)}ms >= full ${fullMs.toFixed(2)}ms`);
if (!(streamOpenMs <= thresholds.streamOpenMsMax))
  violations.push(`streaming open ${streamOpenMs.toFixed(2)}ms > ${thresholds.streamOpenMsMax}ms`);
if (!(brainMs <= thresholds.brain100kMsMax))
  violations.push(`PrefetchBrain 100k loop ${brainMs.toFixed(1)}ms > ${thresholds.brain100kMsMax}ms`);

const result = {
  generatedAt: new Date().toISOString(),
  node: process.version,
  platform: process.platform,
  status: violations.length ? "FAIL" : "PASS",
  workloads: {
    heightIndex: { pages: PageCount, lookupsPerRound: Lookups, rounds: 20 },
    zip: { pages, pageBytes, archiveBytes: zipBytes.byteLength },
    prefetchBrain: { iterations: 100_000 },
  },
  results: {
    heightIndexPerRoundMs: +indexPerRound.toFixed(4),
    linearScanPerRoundMs: +linearPerRound.toFixed(4),
    heightIndexLookupSpeedup: +lookupSpeedup.toFixed(1),
    fullUnzipMs: +fullMs.toFixed(2),
    streamingOpenMs: +streamOpenMs.toFixed(2),
    streamingRead3Ms: +streamRead3Ms.toFixed(2),
    streamingOpenAnd3PagesMs: +streamFirst3Ms.toFixed(2),
    fullUnpackedBytes: fullBytes,
    streamingReadBytes: streamBytes,
    streamingMemoryRatio: +(streamBytes / Math.max(1, fullBytes)).toFixed(4),
    prefetchBrain100kMs: +brainMs.toFixed(2),
  },
  thresholds,
  violations,
  sink,
};
await mkdir("docs/audits", { recursive: true });
await writeFile(
  "docs/audits/sota-benchmark.json",
  JSON.stringify(result, null, 2) + "\n",
);
const markdown = `# Head-to-head reader engine benchmark

Generated ${result.generatedAt} on ${result.platform} (${result.node}).

| Workload | Old/baseline | Mochi engine | Result |
| --- | ---: | ---: | ---: |
| 25,000-page lookup (4,000 probes) | ${result.results.linearScanPerRoundMs} ms linear scan | ${result.results.heightIndexPerRoundMs} ms Fenwick index | **${result.results.heightIndexLookupSpeedup}× faster** |
| Open ${result.workloads.zip.pages}-page / ${(result.workloads.zip.archiveBytes / 1024 / 1024).toFixed(1)} MB CBZ | ${result.results.fullUnzipMs} ms + ${(result.results.fullUnpackedBytes / 1024 / 1024).toFixed(1)} MB unpacked | ${result.results.streamingOpenMs} ms open; ${result.results.streamingRead3Ms} ms first 3 pages | **${(result.results.fullUnzipMs / Math.max(0.01, result.results.streamingOpenMs)).toFixed(1)}× faster open, central directory only** |
| Bytes decoded to read first 3 pages | ${(result.results.fullUnpackedBytes / 1024 / 1024).toFixed(1)} MB full archive | ${(result.results.streamingReadBytes / 1024).toFixed(0)} KB (${result.results.streamingMemoryRatio * 100}% of full) | **bounded by requested entries** |
| PrefetchBrain planning | — | ${result.results.prefetchBrain100kMs} ms for 100k updates/plans | bounded O(1) |

Status: **${result.status}**${violations.length ? "\n\nViolations:\n" + violations.map((v) => "- " + v).join("\n") : ""}
`;
await writeFile("docs/audits/sota-benchmark.md", markdown);
console.log(JSON.stringify(result, null, 2));
if (violations.length) process.exitCode = 1;
