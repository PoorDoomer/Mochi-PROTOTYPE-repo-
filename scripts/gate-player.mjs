/**
 * Permanent streaming-player SOTA release gate.
 *
 * Runs the player-core unit suites and the deterministic head-to-head
 * benchmark, then verifies the committed evidence. Writes
 * docs/audits/player-release-gate.{json,md} and exits non-zero on regressions.
 */
import { spawnSync } from "node:child_process";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const violations = [];
const unitFiles = [
  "tests/player-core.test.mjs",
  "tests/player-subtitles.test.mjs",
  "tests/player-segments.test.mjs",
  "tests/player-audio.test.mjs",
  "tests/player-video-shaders.test.mjs",
  "tests/player-native-subtitles.test.mjs",
  "tests/player-skip-fetch.test.mjs",
  "tests/player-mpv.test.mjs",
];
const unit = spawnSync(process.execPath, ["--test", ...unitFiles], {
  cwd: root,
  encoding: "utf8",
  maxBuffer: 64 * 1024 * 1024,
});
const unitPass = unit.status === 0;
if (!unitPass)
  violations.push(
    "player-core unit tests failed: " +
      String(unit.stderr || unit.stdout || "")
        .trim()
        .split("\n")
        .slice(-6)
        .join(" | ")
        .slice(0, 600),
  );

const bench = spawnSync(process.execPath, ["scripts/benchmark-player-sota.mjs"], {
  cwd: root,
  encoding: "utf8",
  maxBuffer: 64 * 1024 * 1024,
});
let benchmark = null;
try {
  benchmark = JSON.parse(
    await readFile(path.join(root, "docs/audits/player-sota-benchmark.json"), "utf8"),
  );
} catch {}
if (bench.status !== 0) {
  violations.push(
    "player SOTA benchmark failed: " +
      String(bench.stderr || bench.stdout || "")
        .trim()
        .split("\n")
        .slice(-4)
        .join(" | ")
        .slice(0, 600),
  );
}
if (!benchmark) violations.push("player benchmark evidence is missing");
else if (benchmark.status !== "PASS")
  violations.push(
    ...(benchmark.violations || ["player benchmark status is not PASS"]),
  );

const report = {
  generatedAt: new Date().toISOString(),
  node: process.version,
  platform: process.platform,
  cpu: os.cpus()[0]?.model || "",
  status: violations.length ? "FAIL" : "PASS",
  scope:
    "Deterministic Node gate: @mochi/player-core release intelligence, subtitle engine, timeline/skip segments, playback state machine, and 1,000-seek/50-track-swap/19-episode-switch soak.",
  unit: { passed: unitPass, files: unitFiles },
  benchmark: benchmark
    ? {
        status: benchmark.status,
        results: benchmark.results,
        thresholds: benchmark.thresholds,
        violations: benchmark.violations,
      }
    : null,
  violations: [...new Set(violations)].slice(0, 40),
};
await mkdir(path.join(root, "docs/audits"), { recursive: true });
await writeFile(
  path.join(root, "docs/audits/player-release-gate.json"),
  JSON.stringify(report, null, 2) + "\n",
);
const markdown = `# Streaming player release gate

Generated ${report.generatedAt} on ${report.platform} (${report.node}, ${report.cpu}).

- Overall status: \`${report.status}\`
- ${report.scope}

| Area | Result |
| --- | --- |
| Player-core unit suites | ${unitPass ? "PASS" : "FAIL"} (${unitFiles.length} files) |
| Release parse / rank / fingerprint | ${benchmark?.results?.releaseParseMs ?? "—"} ms / ${benchmark?.results?.releaseRankMs ?? "—"} ms / ${benchmark?.results?.fingerprintMs ?? "—"} ms |
| Subtitle parse / lookup | ${benchmark?.results?.subtitleParseMs ?? "—"} ms / ${benchmark?.results?.subtitleLookupMs ?? "—"} ms |
| Segments / state machine / soak | ${benchmark?.results?.segmentMs ?? "—"} ms / ${benchmark?.results?.stateMachineMs ?? "—"} ms / ${benchmark?.results?.soakMs ?? "—"} ms |

${report.violations.length ? "## Violations\n\n" + report.violations.map((violation) => "- " + violation).join("\n") : "No violations."}
`;
await writeFile(
  path.join(root, "docs/audits/player-release-gate.md"),
  markdown,
);
console.log(JSON.stringify({ status: report.status, unit: report.unit, benchmark: report.benchmark, violations: report.violations }, null, 2));
if (violations.length) process.exitCode = 1;
