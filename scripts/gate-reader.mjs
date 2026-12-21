/**
 * Permanent reader performance/soak gate.
 *
 * Fast default run:
 *   - deterministic paged/vertical/webtoon/comic virtual soak over the real
 *     reader pure helpers (src/core/reader-gate.ts);
 *   - refreshes the accelerated reading and playback soaks and verifies their
 *     drift/leak invariants;
 *   - validates the committed realistic browser benchmark gate evidence.
 *
 * Full run (`--benchmark`):
 *   - also executes the realistic 240-page browser benchmark with gates on,
 *     updating docs/audits/reader-benchmark.json.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const { runReaderGateSimulation } = await import(
  "../src/core/reader-gate.ts"
);
const violations = [];
const runNode = (script, env = {}) =>
  spawnSync(process.execPath, [script], {
    cwd: root,
    env: { ...process.env, ...env },
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });

// Refresh and verify the accelerated reading/playback soak evidence.
const soakScripts = [
  ["reading", "scripts/soak-reading.mjs"],
  ["playback", "scripts/soak-sessions.mjs"],
];
const soaks = {};
for (const [name, script] of soakScripts) {
  const result = runNode(script);
  soaks[name] = { exitCode: result.status ?? 1 };
  if (result.status !== 0) {
    violations.push(name + " soak exited with status " + result.status);
    if (result.stderr) soaks[name].stderr = String(result.stderr).slice(0, 400);
  }
}
try {
  const reading = JSON.parse(
    readFileSync(path.join(root, "docs/benchmarks/reading-soak.json"), "utf8"),
  );
  soaks.reading.status = reading.status;
  soaks.reading.turns = reading.totals?.turns;
  soaks.reading.drift = reading.totals?.drift;
  if (reading.status !== "OK") violations.push("reading soak status is not OK");
  if (reading.totals?.drift !== 0) violations.push("reading soak reported drift");
  if (!(reading.totals?.turns >= 1440))
    violations.push("reading soak ran fewer than 1,440 turns");
} catch (error) {
  violations.push("reading soak evidence is unreadable: " + error.message);
}
try {
  const playback = JSON.parse(
    readFileSync(path.join(root, "docs/benchmarks/playback-soak.json"), "utf8"),
  );
  soaks.playback.leakedListeners = playback.listeners?.leakedAfterDispose;
  soaks.playback.pendingTimers = playback.timers?.pendingAfterDispose;
  soaks.playback.finalPositionMatches = playback.checkpoints?.matchesFinalPosition;
  if (playback.listeners?.leakedAfterDispose !== 0)
    violations.push("playback soak leaked listeners");
  if (playback.timers?.pendingAfterDispose !== 0)
    violations.push("playback soak left pending timers");
  if (!playback.checkpoints?.matchesFinalPosition)
    violations.push("playback soak lost the final checkpoint");
} catch (error) {
  violations.push("playback soak evidence is unreadable: " + error.message);
}

// Head-to-head engine microbenchmarks (Fenwick index vs O(N) scan, streaming
// ZIP vs full unpack, PrefetchBrain throughput).
const sotaRun = runNode("scripts/benchmark-sota.mjs");
let sota = null;
if (sotaRun.status !== 0) {
  violations.push(
    "SOTA head-to-head benchmark failed: " +
      String(sotaRun.stderr || sotaRun.stdout || "")
        .trim()
        .split("\n")
        .slice(-4)
        .join(" | "),
  );
}
try {
  const data = JSON.parse(
    readFileSync(path.join(root, "docs/audits/sota-benchmark.json"), "utf8"),
  );
  sota = {
    status: data.status,
    results: data.results,
    violations: data.violations,
  };
  if (data.status !== "PASS")
    violations.push(...(data.violations || ["SOTA benchmark status not PASS"]));
} catch (error) {
  violations.push("SOTA benchmark evidence unreadable: " + error.message);
}

// Deterministic virtual reader/gate soak.
const simulation = runReaderGateSimulation();
if (simulation.status !== "PASS")
  violations.push(...simulation.violations.map((reason) => "gate: " + reason));

// Validate committed browser benchmark gate evidence when present.
const benchmarkPath = path.join(root, "docs/audits/reader-benchmark.json");
let benchmark = null;
const runBenchmark =
  process.argv.includes("--benchmark") ||
  process.env.MOCHI_GATE_BENCHMARK === "1";
if (runBenchmark) {
  const result = runNode("scripts/benchmark-reader.mjs", {
    MOCHI_BENCH_PROFILE: process.env.MOCHI_BENCH_PROFILE || "realistic",
    MOCHI_BENCH_WRITE: "1",
    MOCHI_BENCH_GATE: "1",
  });
  if (result.status !== 0) {
    const detail = String(result.stderr || result.stdout || "")
      .trim()
      .split("\n")
      .slice(-5)
      .join(" | ")
      .slice(0, 500);
    violations.push(
      "browser benchmark gate exited with status " +
        result.status +
        (detail ? ": " + detail : ""),
    );
  }
}
if (existsSync(benchmarkPath)) {
  try {
    const report = JSON.parse(readFileSync(benchmarkPath, "utf8"));
    benchmark = {
      profile: report.profile,
      samples: report.samples,
      gate: report.gate || null,
      path: "docs/audits/reader-benchmark.json",
    };
    if (!report.gate) violations.push("browser benchmark evidence has no gate");
    else if (!report.gate.passed)
      violations.push(
        "browser benchmark gate failed: " +
          (report.gate.violations || []).slice(0, 5).join("; "),
      );
    if (runBenchmark) {
      const benchViolations = report.gate?.violations || [];
      for (const reason of benchViolations)
        violations.push("benchmark: " + reason);
    }
  } catch (error) {
    violations.push("browser benchmark evidence is unreadable: " + error.message);
  }
} else if (!runBenchmark) {
  violations.push("missing docs/audits/reader-benchmark.json evidence");
}

const report = {
  generatedAt: new Date().toISOString(),
  node: process.version,
  platform: process.platform,
  cpu: os.cpus()[0]?.model || "",
  status: violations.length ? "FAIL" : "PASS",
  scope:
    "Deterministic Node gate: virtual reader window/prefetch/spread/comic URL soak over real pure helpers, accelerated reading/playback soaks, and committed realistic browser benchmark gate evidence. Use --benchmark to re-run the 240-page browser benchmark with gates enabled.",
  soaks,
  sota,
  simulation,
  benchmark,
  violations: [...new Set(violations)].slice(0, 40),
};
await mkdir(path.join(root, "docs/audits"), { recursive: true });
await writeFile(
  path.join(root, "docs/audits/reader-release-gate.json"),
  JSON.stringify(report, null, 2) + "\n",
);
const markdown = `# Reader performance & soak release gate

Generated ${report.generatedAt} on ${report.platform} (${report.node}, ${report.cpu}).

- Overall status: \`${report.status}\`
- ${report.scope}

| Area | Result |
| --- | --- |
| Paged virtual soak | ${simulation.stats.pagedTurns} turns, max prefetch ${simulation.stats.pagedMaxTargets} |
| Vertical/webtoon virtual soak | ${simulation.stats.verticalSteps} shifts, max mounted window ${simulation.stats.verticalMaxWindow} |
| Text resume soak | ${simulation.stats.textTurns} turns, ${simulation.stats.textDrift} drift |
| Comic object-URL soak | ${simulation.stats.comicCreated} created, ${simulation.stats.comicRevoked} revoked, max live ${simulation.stats.comicMaxLive} |
| Reading soak evidence | ${soaks.reading.status} · ${soaks.reading.turns} turns · drift ${soaks.reading.drift} |
| Playback soak evidence | leaked listeners ${soaks.playback.leakedListeners} · pending timers ${soaks.playback.pendingTimers} · final checkpoint ${soaks.playback.finalPositionMatches} |
| Browser benchmark evidence | ${benchmark ? `${benchmark.profile} · ${benchmark.samples} sample(s) · gate ${benchmark.gate?.passed ? "PASS" : "FAIL"}` : "not present"} |
| Head-to-head engine benchmark | ${sota ? `${sota.status} · Fenwick lookup ${sota.results?.heightIndexLookupSpeedup}× faster · streaming ZIP open ${sota.results?.streamingOpenMs} ms vs ${sota.results?.fullUnzipMs} ms full unpack · ${(sota.results?.streamingMemoryRatio * 100).toFixed(1)}% bytes read` : "not present"} |

${report.violations.length ? "## Violations\n\n" + report.violations.map((v) => "- " + v).join("\n") : "No violations."}
`;
await writeFile(
  path.join(root, "docs/audits/reader-release-gate.md"),
  markdown,
);
console.log(
  JSON.stringify(
    {
      status: report.status,
      simulation: simulation.stats,
      soaks,
      sota,
      benchmark,
      violations: report.violations,
    },
    null,
    2,
  ),
);
if (violations.length) process.exitCode = 1;
