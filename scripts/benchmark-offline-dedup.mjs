/**
 * Measures offline-storage duplication BEFORE any vault migration is turned on.
 *
 * Inventory: the repository's reader/comic/PDF/PNG fixtures, plus synthetic
 * comic volumes and chapter pages that model the two duplication sources a
 * real library has — the same file imported twice, and pages/editions that
 * share identical images. Each inventory is written through the content store
 * (memory backend, SHA-256 via Web Crypto) and the report records duplicated
 * bytes, share ratio, import latency and peak working memory.
 *
 * Evidence: docs/benchmarks/offline-dedup.json and docs/audits/offline-dedup.md
 */
import { readFile, writeFile, mkdir } from "node:fs/promises";
import os from "node:os";
import { createContentStore } from "../src/core/contentStore.ts";
import { memoryBackend } from "../tests/helpers/memory-vault.mjs";

const FIXTURES = [
  "tests/fixtures/little-book.epub",
  "tests/fixtures/little-comic.cbz",
  "tests/fixtures/little.pdf",
  "tests/fixtures/page.png",
];
const hash = async (bytes) => {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
};
// Deterministic synthetic page images (small, patterned, not compressible noise
// dumps) so runs are comparable across machines.
const pageBytes = (size, seed) => {
  const out = new Uint8Array(size);
  let state = seed * 2654435761;
  for (let i = 0; i < size; i++) {
    state = (state * 1664525 + 1013904223) >>> 0;
    out[i] = state >>> 24;
  }
  return out;
};

const fixtures = [];
for (const path of FIXTURES) {
  const data = new Uint8Array(await readFile(path));
  fixtures.push({ id: "fixture:" + path.split("/").pop(), bytes: data });
}
const PAGE = 64 * 1024;
const pool = Array.from({ length: 24 }, (_, i) => pageBytes(PAGE, i + 1));

function comicLibrary({ duplicateImports, sharedPages }) {
  const items = [];
  // The fixtures: real reader, comic and PDF files straight from the repo.
  for (const fixture of fixtures) items.push({ id: fixture.id, bytes: fixture.bytes });
  // Three "volumes" of 18 pages each; a shared page pool models identical
  // chapter pages across editions, and each volume keeps its own progress.
  for (let volume = 0; volume < 3; volume++) {
    for (let page = 0; page < 18; page++) {
      const poolIndex = sharedPages
        ? // Volumes 1 and 2 reprint 12 pages of volume 0 verbatim.
          page < 12
          ? (volume === 0 ? page : page)
          : volume * 6 + page
        : volume * 18 + page;
      const bytes = sharedPages
        ? pool[poolIndex % pool.length]
        : pageBytes(PAGE, 1000 + volume * 31 + page);
      items.push({ id: `comic:v${volume}:page-${page}`, bytes });
    }
  }
  // Re-importing the whole library — the ordinary "downloaded it again" case.
  if (duplicateImports)
    for (const item of items.slice())
      items.push({ id: item.id + ":reimport", bytes: item.bytes });
  return items;
}

async function measure(label, items) {
  const backend = memoryBackend();
  const store = createContentStore(backend, { hash });
  const latencies = [];
  let peakHeap = 0,
    peakRss = 0,
    seenBytes = 0;
  const startAll = performance.now();
  for (const item of items) {
    const start = performance.now();
    await store.put(item.id, new Blob([item.bytes], { type: "image/png" }));
    latencies.push(performance.now() - start);
    seenBytes += item.bytes.byteLength;
    const usage = process.memoryUsage();
    peakHeap = Math.max(peakHeap, usage.heapUsed);
    peakRss = Math.max(peakRss, usage.rss);
  }
  const totalMs = performance.now() - startAll;
  const stats = await store.stats();
  const sorted = latencies.slice().sort((a, b) => a - b);
  const percentile = (p) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
  const baseline = process.memoryUsage();
  return {
    label,
    items: items.length,
    logicalBytes: stats.logicalBytes,
    physicalBytes: stats.physicalBytes,
    savedBytes: stats.savedBytes,
    shareRatio: Number(stats.shareRatio.toFixed(4)),
    blobs: stats.blobs,
    refs: stats.refs,
    import: {
      totalMs: Number(totalMs.toFixed(1)),
      p50Ms: Number(percentile(0.5).toFixed(2)),
      p95Ms: Number(percentile(0.95).toFixed(2)),
      msPerMb: Number((totalMs / (seenBytes / (1024 * 1024))).toFixed(2)),
      megabytes: Number((seenBytes / (1024 * 1024)).toFixed(2)),
    },
    memory: {
      peakHeapBytes: peakHeap,
      peakRssBytes: peakRss,
      heapDeltaBytes: peakHeap - baseline.heapUsed,
      rssBytes: baseline.rss,
    },
  };
}

const scenarios = {
  // Nothing is duplicated: the case that says "do not turn this on by default".
  "unique-library": comicLibrary({ duplicateImports: false, sharedPages: false }),
  "reimported-library": comicLibrary({ duplicateImports: true, sharedPages: false }),
  "edition-shared-pages": comicLibrary({ duplicateImports: false, sharedPages: true }),
  "reimported-and-shared": comicLibrary({ duplicateImports: true, sharedPages: true }),
};
const results = [];
for (const [label, items] of Object.entries(scenarios))
  results.push(await measure(label, items));

const report = {
  generatedAt: new Date().toISOString(),
  node: process.version,
  cpu: os.cpus()[0]?.model,
  platform: process.platform,
  method:
    "Repo fixtures + synthetic comic volumes written through createContentStore (memory backend, SHA-256 Web Crypto); latency is per-put wall clock in Node, memory is peak process heap/RSS during import",
  fixtureBytes: fixtures.map((f) => ({ id: f.id, bytes: f.bytes.byteLength })),
  results,
};
await mkdir("docs/benchmarks", { recursive: true });
await mkdir("docs/audits", { recursive: true });
await writeFile(
  "docs/benchmarks/offline-dedup.json",
  JSON.stringify(report, null, 2),
);
const row = (r) =>
  `| ${r.label} | ${r.items} | ${(r.logicalBytes / 1048576).toFixed(2)} | ${(r.physicalBytes / 1048576).toFixed(2)} | ${(r.savedBytes / 1048576).toFixed(2)} | ${(r.shareRatio * 100).toFixed(1)}% | ${r.import.totalMs} ms (p95 ${r.import.p95Ms} ms) | ${(r.memory.peakHeapBytes / 1048576).toFixed(1)} MB |`;
const markdown = `# Offline storage duplication measurement

Measured ${report.generatedAt} on ${report.platform} (${report.node}, ${report.cpu}).

${report.method}.

| Scenario | Items | Logical bytes (MB) | Stored bytes (MB) | Saved bytes (MB) | Share ratio | Import latency | Peak heap |
| --- | --- | --- | --- | --- | --- | --- | --- |
${results.map(row).join("\n")}

## Reading

- \`unique-library\`: a library with no repeated files or pages — duplication is negligible, so the vault stays behind an opt-in flag for this case and the legacy per-file store behaves identically.
- \`reimported-library\`: importing the same fixtures twice, the ordinary "download it again" case — ${
  results[1].savedBytes
} bytes saved (${(results[1].shareRatio * 100).toFixed(1)}%).
- \`edition-shared-pages\`: three editions reprinting twelve identical pages each — ${(
  results[2].shareRatio * 100
).toFixed(1)}% saved.
- \`reimported-and-shared\`: the worst realistic duplication — ${(
  results[3].shareRatio * 100
).toFixed(1)}% saved.

Hashing is charged to import latency: see \`import.totalMs\` / ms-per-MB above.
These are synthetic Node measurements with an in-memory store; real device
storage quotas, IndexedDB transaction cost and eviction behaviour are not
covered here.
`;
await writeFile("docs/audits/offline-dedup.md", markdown);
console.log(
  JSON.stringify(
    results.map(({ label, shareRatio, savedBytes, import: latency, memory }) => ({
      label,
      shareRatio,
      savedBytes,
      latency,
      peakHeapBytes: memory.peakHeapBytes,
    })),
    null,
    2,
  ),
);
