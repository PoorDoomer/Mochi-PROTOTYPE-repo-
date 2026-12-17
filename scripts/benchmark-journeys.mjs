import { setTimeout as wait } from "node:timers/promises";
import assert from "node:assert/strict";
import { streamSearch } from "../src/core/streamSearch.ts";

const sources = [20, 80, 300].map((delay) => ({
  id: String(delay),
  name: "Source " + delay,
  delay,
}));
async function request({ delay }) {
  await wait(delay);
  return { streams: [{ url: "https://example.com/" + delay + ".mp4" }] };
}
const observations = { batch: [], progressive: [] };
for (let i = 0; i < 11; i++) {
  for (const mode of i % 2
    ? ["batch", "progressive"]
    : ["progressive", "batch"]) {
    const start = performance.now();
    let first,
      urls = [];
    function publish({ streams }) {
      if (streams.length) first ??= performance.now() - start;
      urls.push(...streams.map((s) => s.url));
    }
    if (mode === "batch") {
      for (const result of await Promise.allSettled(sources.map(request)))
        if (result.status === "fulfilled") publish(result.value);
    } else
      await streamSearch(
        sources,
        request,
        new AbortController().signal,
        publish,
      );
    assert.deepEqual(
      urls.sort(),
      sources.map((s) => "https://example.com/" + s.delay + ".mp4").sort(),
    );
    if (i) observations[mode].push(first);
  }
}
console.log(
  JSON.stringify(
    {
      conditions:
        "Synthetic 20/80/300 ms successful sources. Alternating order, one warmup and ten samples per mode. Time to first usable stream at UI callback, excludes rendering and playback.",
      node: process.version,
      results: Object.fromEntries(
        Object.entries(observations).map(([k, samples]) => {
          samples.sort((a, b) => a - b);
          return [
            k,
            {
              samples: samples.length,
              p50ms: +samples[4].toFixed(2),
              p95ms: +samples[9].toFixed(2),
            },
          ];
        }),
      ),
    },
    null,
    2,
  ),
);
