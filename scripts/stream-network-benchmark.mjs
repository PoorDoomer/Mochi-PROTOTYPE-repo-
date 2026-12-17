/**
 * Real-network streaming benchmark for Mochi Open Cinema.
 *
 * Streams the two first public HTTPS films exactly as server/open-cinema.mjs
 * builds them from shared/open-films.json, under the repository's network
 * policy (server/security.mjs safeUrl on every hop, server/local guardedLookup,
 * no credentials, sequential polite requests, bounded bytes and timeouts).
 * Measures time to first byte, cold seek latency and bounded sustained
 * throughput, and embeds the existing localhost engine comparison
 * (scripts/benchmark-native-stream.mjs) for reference.
 *
 * If the network is unreachable the run exits 0 with an explicit SKIPPED report.
 * Evidence: docs/benchmarks/stream-network-v4.1.json and docs/audits/stream-network.md
 */
import { Agent, fetch as undiciFetch } from "undici";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { safeUrl } from "../server/security.mjs";
import { guardedLookup } from "../server/local/index.mjs";
import films from "../shared/open-films.json" with { type: "json" };

const FIRST_BYTES = 256 * 1024;
const SUSTAINED_BYTES = 2 * 1024 * 1024;
const SEEK_BYTES = 64 * 1024;
const SEEK_OFFSET = 1024 * 1024;
const REQUEST_TIMEOUT = 20000;
const agent = new Agent({
  connect: { lookup: guardedLookup },
  headersTimeout: REQUEST_TIMEOUT,
  bodyTimeout: REQUEST_TIMEOUT,
});

async function open(url, headers = {}) {
  let current = safeUrl(url).href;
  const hops = [];
  for (let hop = 0; hop < 4; hop++) {
    const started = performance.now();
    const response = await undiciFetch(current, {
      dispatcher: agent,
      redirect: "manual",
      headers: {
        "User-Agent": "Mochi/4.1 stream benchmark (+https://mochi-media-garden.poordoomer.chat.site)",
        ...headers,
      },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT),
    });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      await response.body?.cancel().catch(() => {});
      if (!location) throw Error("Redirect without a Location header.");
      const next = safeUrl(new URL(location, current).href).href;
      hops.push({ url: current, status: response.status, location: next });
      current = next;
      continue;
    }
    hops.push({ url: current, status: response.status });
    return { response, finalUrl: current, hops, started };
  }
  throw Error("Too many redirects for the benchmark policy.");
}

async function readAtMost(body, limit) {
  const digest = createHash("sha256");
  const reader = body.getReader();
  let bytes = 0,
    firstChunkAt = null;
  try {
    while (bytes < limit) {
      const { done, value } = await reader.read();
      if (done) break;
      firstChunkAt ??= performance.now();
      const slice = value.subarray(0, limit - bytes);
      digest.update(slice);
      bytes += slice.byteLength;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  return { bytes, firstChunkAt, sha256: digest.digest("hex") };
}

async function probe(url) {  const result = {
    url,
    finalUrl: null,
    redirects: [],
    firstByte: null,
    seek: null,
    throughput: null,
    error: null,
  };
  try {
    const head = await open(url, { Range: `bytes=0-${FIRST_BYTES - 1}` });
    const headerMs = performance.now() - head.started;
    result.finalUrl = head.finalUrl;
    result.redirects = head.hops;
    const first = await readAtMost(head.response.body, FIRST_BYTES);
    result.firstByte = {
      httpStatus: head.response.status,
      url: head.finalUrl,
      range: `bytes=0-${FIRST_BYTES - 1}`,
      contentType: head.response.headers.get("content-type"),
      contentRange: head.response.headers.get("content-range"),
      headersMs: +headerMs.toFixed(1),
      firstByteMs: first.firstChunkAt
        ? +(first.firstChunkAt - head.started).toFixed(1)
        : null,
      bytes: first.bytes,
      sha256: first.sha256,
    };

    const seekStart = performance.now();
    const seek = await open(url, {
      Range: `bytes=${SEEK_OFFSET}-${SEEK_OFFSET + SEEK_BYTES - 1}`,
    });
    const seekHeadMs = performance.now() - seekStart;
    const seekData = await readAtMost(seek.response.body, SEEK_BYTES);
    result.seek = {
      httpStatus: seek.response.status,
      url: seek.finalUrl,
      range: `bytes=${SEEK_OFFSET}-${SEEK_OFFSET + SEEK_BYTES - 1}`,
      contentRange: seek.response.headers.get("content-range"),
      headersMs: +seekHeadMs.toFixed(1),
      totalMs: +(
        (seekData.firstChunkAt ?? performance.now()) - seekStart
      ).toFixed(1),
      bytes: seekData.bytes,
    };

    const streamStart = performance.now();
    const stream = await open(url, {
      Range: `bytes=0-${SUSTAINED_BYTES - 1}`,
    });
    const streamHeadersMs = performance.now() - streamStart;
    const sustained = await readAtMost(stream.response.body, SUSTAINED_BYTES);
    const streamEnded = performance.now();
    result.throughput = {
      httpStatus: stream.response.status,
      url: stream.finalUrl,
      range: `bytes=0-${SUSTAINED_BYTES - 1}`,
      headersMs: +streamHeadersMs.toFixed(1),
      totalMs: +(streamEnded - streamStart).toFixed(1),
      bytes: sustained.bytes,
      megabytes: +(sustained.bytes / 1e6).toFixed(3),
      megabytesPerSecond: +(
        sustained.bytes /
        1e6 /
        ((streamEnded - streamStart) / 1000)
      ).toFixed(3),
      sha256: sustained.sha256,
    };
  } catch (error) {
    result.error = String(error?.cause?.code || error?.message || error);
  }
  return result;
}

function runLocalhostComparison() {
  return new Promise((resolve) => {
    const output = path.join(
      os.tmpdir(),
      "mochi-native-stream-" + process.pid + ".json",
    );
    const child = spawn(process.execPath, ["scripts/benchmark-native-stream.mjs"], {
      env: { ...process.env, MOCHI_STREAM_BENCHMARK_OUTPUT: output },
      stdio: ["ignore", "ignore", "pipe"],
    });
    let detail = "";
    child.stderr.on("data", (chunk) => (detail += chunk));
    const timer = setTimeout(() => child.kill(), 240000);
    child.once("error", (error) => {
      clearTimeout(timer);
      resolve({ skipped: true, reason: error.message });
    });
    child.once("exit", async (code) => {
      clearTimeout(timer);
      if (code !== 0) {
        resolve({
          skipped: true,
          reason: "benchmark-native-stream.mjs exited " + code + " " + detail.slice(0, 200),
        });
        return;
      }
      try {
        resolve(JSON.parse(await readFile(output, "utf8")));
      } catch (error) {
        resolve({ skipped: true, reason: "unreadable localhost report: " + error.message });
      }
    });
  });
}

const selected = films.slice(0, 2).map((film) => ({
  film: film.name,
  license: (film.description.match(/CC BY \d+\.\d+/) || ["see THIRD_PARTY_NOTICES.md"])[0],
  url: "https://archive.org/download/" + film.file,
}));
const publicResults = [];
for (const entry of selected) publicResults.push({ ...entry, ...(await probe(entry.url)) });
const reachable = publicResults.some((entry) => !entry.error);
const local = await runLocalhostComparison();
const report = {
  generatedAt: new Date().toISOString(),
  node: process.version,
  platform: process.platform,
  cpu: os.cpus()[0]?.model || "",
  status: reachable ? "MEASURED" : "SKIPPED",
  skippedReason: reachable
    ? null
    : "No public endpoint responded: " + publicResults.map((r) => r.error).join("; "),
  method:
    "Sequential HTTPS range requests to the public open-film endpoints built by server/open-cinema.mjs from shared/open-films.json; first byte, cold seek and bounded 2 MiB sustained throughput per endpoint; plus the existing localhost legacy-vs-native engine comparison as a child process",
  policy:
    "server/security.mjs safeUrl on the initial URL and every redirect hop (HTTPS, no credentials, public hostnames), server/local guardedLookup for DNS, no Authorization/cookies, one request at a time, 20 s per-request timeout, 256 KiB / 64 KiB / 2 MiB byte caps",
  limits: {
    firstBytes: FIRST_BYTES,
    seekBytes: SEEK_BYTES,
    seekOffset: SEEK_OFFSET,
    sustainedBytes: SUSTAINED_BYTES,
    timeoutMs: REQUEST_TIMEOUT,
  },
  catalogue: { source: "shared/open-films.json via server/open-cinema.mjs", endpoints: selected.length },
  public: publicResults,
  localhost: local,
  limitations: [
    "One sample per endpoint; CDN node assignment varies between runs",
    "Throughput is a bounded 2 MiB read over a residential/office link, not a swarm or long-stream study",
    "No codec, decode, DRM, player or device measurement is included",
    "The localhost comparison is the existing synthetic 2,988-byte seed benchmark and cannot speak for Internet swarms",
  ],
};
const destination =
  process.env.MOCHI_STREAM_NETWORK_OUTPUT || "docs/benchmarks/stream-network-v4.1.json";
await writeFile(destination, JSON.stringify(report, null, 2));
const localRows =
  local && !local.skipped
    ? Object.entries(local.results)
        .map(
          ([engine, row]) =>
            `| ${engine} | ${row.metadataP50.toFixed(1)} ms | ${row.firstBytesP50.toFixed(1)} ms | ${row.firstBytesP95.toFixed(1)} ms | ${row.seekP95.toFixed(1)} ms |`,
        )
        .join("\n")
    : `| localhost comparison | SKIPPED: ${local?.reason || "unknown"} | | | |`;
const publicRows = publicResults
  .map((entry) => {
    if (entry.error) return `| ${entry.film} | ${entry.url} | error: ${entry.error} | | | | |`;
    return `| ${entry.film} | ${entry.firstByte.url} | ${entry.firstByte.httpStatus} / ${entry.seek.httpStatus} / ${entry.throughput.httpStatus} | ${entry.firstByte.firstByteMs} ms | ${entry.seek.totalMs} ms | ${entry.throughput.megabytesPerSecond} MB/s | ${entry.throughput.bytes} B |`;
  })
  .join("\n");
const markdown = `# Real-network streaming benchmark

Status **${report.status}** — measured ${report.generatedAt} on ${report.platform} (${report.node}, ${report.cpu}).

${report.method}. Policy: ${report.policy}.

## Public HTTPS endpoints

| Film | Requested URL | HTTP status (first byte / seek / sustained) | Time to first byte | Cold seek (1 MiB offset) | Sustained throughput | Sustained bytes |
| --- | --- | --- | ---: | ---: | ---: | ---: |
${publicRows}

${report.skippedReason ? "Skipped: " + report.skippedReason : ""}

## Existing localhost comparison

| Engine | Metadata P50 | First bytes P50 | First bytes P95 | Seek P95 |
| --- | ---: | ---: | ---: | ---: |
${localRows}

## Limits

${report.limitations.map((line) => "- " + line).join("\n")}

Reproduce with \`node scripts/stream-network-benchmark.mjs\`. The run fails cleanly to a SKIPPED report when the network is unavailable.
`;
await writeFile("docs/audits/stream-network.md", markdown);
console.log(
  JSON.stringify(
    {
      status: report.status,
      endpoints: publicResults.map((entry) => ({
        film: entry.film,
        url: entry.firstByte?.url || entry.url,
        status: entry.firstByte?.httpStatus ?? null,
        firstByteMs: entry.firstByte?.firstByteMs ?? null,
        seekMs: entry.seek?.totalMs ?? null,
        megabytesPerSecond: entry.throughput?.megabytesPerSecond ?? null,
        error: entry.error,
      })),
      localhost: local?.skipped ? { skipped: true, reason: local.reason } : local?.results,
    },
    null,
    2,
  ),
);
