import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

process.chdir(fileURLToPath(new URL("..", import.meta.url)));
const directory = await mkdtemp(path.join(os.tmpdir(), "mochi-bench-"));
const reports = {};
try {
  for (const [name, script, env] of [
    [
      "mergeBefore",
      "benchmark-workspace.mjs",
      {
        MOCHI_MERGE_MODULE: path.resolve("tests/benchmarks/baseline-merge.mjs"),
      },
    ],
    ["mergeAfter", "benchmark-workspace.mjs", {}],
    [
      "queueBefore",
      "benchmark-downloads.mjs",
      { MOCHI_QUEUE_MODULE: "tests/benchmarks/baseline-downloads.ts" },
    ],
    ["queueAfter", "benchmark-downloads.mjs", {}],
  ]) {
    const output = path.join(directory, name + ".json");
    const run = spawnSync(process.execPath, ["scripts/" + script], {
      env: { ...process.env, ...env, MOCHI_BENCH_OUTPUT: output },
      encoding: "utf8",
    });
    if (run.error || run.status !== 0)
      throw run.error || Error(run.stderr || run.stdout);
    reports[name] = JSON.parse(await readFile(output, "utf8"));
    console.log(name, "complete");
  }
  const report = {
    measuredAt: new Date().toISOString(),
    cpu: os.cpus()[0].model,
    reportedCores: os.cpus().length,
    baselineCommit: "042e10437fa1680a3df09567f3c2572fb54a7bcd",
    limits:
      "Sequential isolated CPU/serialization benchmarks, two warmups and ten measurements; memory-backed localStorage, not network or disk latency. Ten samples do not establish P99.",
    ...reports,
  };
  const destination =
    process.env.MOCHI_BENCH_OUTPUT || "benchmark-comparison.json";
  await writeFile(destination, JSON.stringify(report, null, 2) + "\n");
  console.log("Report:", destination);
} finally {
  await rm(directory, { recursive: true, force: true });
}
