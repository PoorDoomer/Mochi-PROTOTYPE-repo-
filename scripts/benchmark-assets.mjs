import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { assetBytes } from "../server/assets.mjs";

const size = 4603774;
const mode = process.argv[2];
if (mode) {
  const input = Buffer.alloc(size);
  for (let i = 0; i < size; i++) input[i] = (i * 17) % 256;
  const encoded = input.toString("base64");
  const t = performance.now();
  const result =
    mode === "before"
      ? Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0))
      : assetBytes("large", encoded);
  const elapsed = performance.now() - t;
  assert.equal(Buffer.compare(input, result), 0);
  console.log(
    JSON.stringify({ ms: elapsed, peakKiB: process.resourceUsage().maxRSS }),
  );
} else {
  const measurements = { before: [], after: [] };
  for (let i = 0; i < 6; i++) {
    for (const impl of i % 2 ? ["after", "before"] : ["before", "after"]) {
      const r = spawnSync(
        process.execPath,
        [fileURLToPath(import.meta.url), impl],
        { encoding: "utf8" },
      );
      assert.equal(r.status, 0, r.stderr);
      measurements[impl].push(JSON.parse(r.stdout));
    }
  }
  const median = (values) => {
    values.sort((a, b) => a - b);
    return +((values[2] + values[3]) / 2).toFixed(2);
  };
  console.log(
    JSON.stringify(
      {
        conditions:
          "Six fresh processes per implementation, alternating order. Synthetic byte pattern. Decode time excludes validation. Peak RSS includes process and input.",
        size,
        node: process.version,
        platform: process.platform,
        results: Object.fromEntries(
          Object.entries(measurements).map(([k, v]) => [
            k,
            {
              medianMs: median(v.map((r) => r.ms)),
              medianPeakKiB: median(v.map((r) => r.peakKiB)),
            },
          ]),
        ),
      },
      null,
      2,
    ),
  );
}
