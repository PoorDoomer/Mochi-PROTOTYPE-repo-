// Deterministic, offline-safe source health report.
//
//   node scripts/check-source-health.mjs           # recorded fixtures, no network
//   node scripts/check-source-health.mjs --live    # opt-in bounded reachability check
//   node scripts/check-source-health.mjs --live --timeout=6000
//
// The recorded cases (tests/fixtures/source-health-recorded.json) reproduce the
// observations in docs/verification-v4.md: MangaDex refused a request, Europe PMC
// timed out, Torrentio configuration links were rejected and catalogs returned
// malformed rows. Live mode is strictly opt-in, sequential, bounded, needs no
// account and exits 0 with status "SKIPPED" for sources it cannot reach offline.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { sourceHealthVerdict, sourceHealthReport } from "../server/providers.mjs";
import { remote, SourceHttpError } from "../server/security.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const fixtures = path.join(root, "tests/fixtures/source-health-recorded.json");
const args = process.argv.slice(2);
const live = args.includes("--live");
const timeoutArg = args.find((arg) => arg.startsWith("--timeout="));
const timeout = Math.min(
  15000,
  Math.max(2000, Number(timeoutArg?.split("=")[1]) || 8000),
);

async function liveSample(endpoint) {
  try {
    await remote(endpoint, timeout, "text/html, application/json, */*");
    return { httpStatus: 200, reachable: true };
  } catch (error) {
    if (error instanceof SourceHttpError)
      return { httpStatus: error.status, error: error.message };
    const message =
      typeof error?.message === "string" ? error.message : "Source unavailable.";
    if (/timeout|timed out|aborted/i.test(message))
      return { timedOut: true, error: message };
    return { offline: true, error: message };
  }
}

const recorded = JSON.parse(await readFile(fixtures, "utf8"));
const cases = Array.isArray(recorded.cases) ? recorded.cases : [];

if (!live) {
  const report = sourceHealthReport(
    cases.map((item) => ({
      id: item.id,
      name: item.name,
      source: item.source,
      recordedAt: item.recordedAt,
      sample: item.sample,
    })),
  );
  console.log(
    JSON.stringify(
      {
        ...report,
        mode: "fixture",
        recordedFrom: recorded.recordedFrom,
        recordedAt: recorded.recordedAt,
        note: "Offline classification of recorded samples. No network request was made.",
      },
      null,
      2,
    ),
  );
} else {
  const sources = [];
  for (const item of cases) {
    if (typeof item.source !== "string" || !/^https:/i.test(item.source)) {
      sources.push({
        id: item.id,
        name: item.name,
        source: item.source || "",
        recordedAt: new Date().toISOString(),
        state: sourceHealthVerdict(item.sample || {}).state,
        reason: "recorded-only",
        retryable: false,
        message: "This case has no probe endpoint; the recorded verdict was reused.",
      });
      continue;
    }
    const sample = await liveSample(item.source);
    if (sample.offline) {
      sources.push({
        id: item.id,
        name: item.name,
        source: item.source,
        recordedAt: new Date().toISOString(),
        status: "SKIPPED",
        state: null,
        reason: "offline",
        retryable: true,
        message: sample.error,
      });
      continue;
    }
    sources.push({
      id: item.id,
      name: item.name,
      source: item.source,
      recordedAt: new Date().toISOString(),
      ...sourceHealthVerdict(sample),
    });
  }
  console.log(
    JSON.stringify(
      {
        report: "mochi-source-health/1",
        mode: "live",
        summary: {
          healthy: sources.filter((entry) => entry.state === "healthy").length,
          degraded: sources.filter((entry) => entry.state === "degraded").length,
          dead: sources.filter((entry) => entry.state === "dead").length,
          skipped: sources.filter((entry) => entry.status === "SKIPPED").length,
        },
        sources,
        note: "Opt-in live reachability check. Skipped entries were unreachable from this machine.",
      },
      null,
      2,
    ),
  );
}
