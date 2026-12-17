import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { createRequire } from "node:module";
import { parseHTML } from "linkedom";
import {
  sourceHealthVerdict,
  sourceHealthReport,
  sanitizeHealthMessage,
} from "../server/providers.mjs";
import { classifySourceHealth } from "../src/core/streamSearch.ts";

const root = path.resolve(fileURLToPath(new URL("../", import.meta.url)));
const recorded = JSON.parse(
  await readFile(
    new URL("./fixtures/source-health-recorded.json", import.meta.url),
    "utf8",
  ),
);

test("recorded source health cases classify as healthy, degraded or dead with reasons", () => {
  assert.ok(recorded.cases.length >= 8);
  const ids = new Set(recorded.cases.map((item) => item.id));
  for (const required of [
    "mangadex-refused",
    "europepmc-timeout",
    "torrentio-configuration-page",
    "catalog-malformed-row",
  ])
    assert.ok(ids.has(required), required);
  const states = new Set();
  for (const item of recorded.cases) {
    const server = sourceHealthVerdict(item.sample);
    assert.equal(server.state, item.expected.state, item.id);
    assert.equal(server.reason, item.expected.reason, item.id);
    assert.equal(server.retryable, item.expected.retryable, item.id);
    const client = classifySourceHealth(item.response);
    assert.equal(client.state, item.expected.state, item.id + " (UI)");
    assert.equal(client.reason, item.expected.reason, item.id + " (UI)");
    assert.equal(client.retryable, item.expected.retryable, item.id + " (UI)");
    assert.equal(client.message, server.message, item.id);
    assert.ok(!client.message.includes("private-secret"), item.id);
    states.add(server.state);
  }
  assert.deepEqual([...states].sort(), ["dead", "degraded", "healthy"]);
  assert.equal(
    sourceHealthVerdict({ message: "https://addon.example.org/s?token=private-secret" })
      .message,
    "https://addon.example.org/s",
  );
  assert.equal(
    sanitizeHealthMessage("Fetch failed for https://a.example/x?key=private-secret"),
    "Fetch failed for https://a.example/x",
  );
});

test("the source health report summarises recorded cases without private query strings", () => {
  const report = sourceHealthReport(
    recorded.cases.map((item) => ({
      id: item.id,
      name: item.name,
      source: item.source,
      recordedAt: item.recordedAt,
      sample: item.sample,
    })),
  );
  assert.equal(report.report, "mochi-source-health/1");
  assert.equal(report.sources.length, recorded.cases.length);
  assert.equal(
    report.summary.healthy + report.summary.degraded + report.summary.dead,
    recorded.cases.length,
  );
  assert.ok(report.summary.healthy >= 1);
  assert.ok(report.summary.degraded >= 1);
  assert.ok(report.summary.dead >= 1);
  const text = JSON.stringify(report);
  assert.ok(!text.includes("private-secret"));
  assert.ok(!text.includes("key=private"));
  assert.ok(!text.includes("token="));
  for (const entry of report.sources) {
    assert.ok(["healthy", "degraded", "dead"].includes(entry.state), entry.id);
    assert.ok(entry.reason, entry.id);
  }
});

test("the source health script is offline-safe and reproduces the recorded report", () => {
  const run = spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      "globalThis.fetch = () => { throw Error('network disabled'); }; await import('./scripts/check-source-health.mjs');",
    ],
    { cwd: root, encoding: "utf8" },
  );
  assert.equal(run.status, 0, run.stderr);
  const report = JSON.parse(run.stdout);
  assert.equal(report.report, "mochi-source-health/1");
  assert.equal(report.mode, "fixture");
  assert.equal(report.sources.length, recorded.cases.length);
  for (const item of recorded.cases) {
    const entry = report.sources.find((source) => source.id === item.id);
    assert.ok(entry, item.id);
    assert.equal(entry.state, item.expected.state, item.id);
    assert.equal(entry.reason, item.expected.reason, item.id);
  }
  assert.ok(!JSON.stringify(report).includes("private-secret"));
});

test("the Library tools source-health list renders every source and uses the shared classifier", async () => {
  globalThis.location = new URL("https://mochi.test/");
  globalThis.matchMedia = () => ({ matches: false });
  globalThis.window = Object.assign(new EventTarget(), { matchMedia });
  globalThis.history = {
    state: {},
    replaceState(state) {
      this.state = state;
    },
  };
  const values = new Map();
  globalThis.localStorage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
  const result = await build({
    stdin: {
      contents: `
import {renderToStaticMarkup} from "react-dom/server";
import {Store} from "./src/core/Store";
import {ProviderHub} from "./src/features/ProviderHub";
import {classifySourceHealth} from "./src/core/streamSearch";
import {mangaSources} from "./src/providers/manga";
export {classifySourceHealth};
export const sourceIds = mangaSources.map((s) => s.id);
export function render(){return renderToStaticMarkup(<Store><ProviderHub/></Store>)}
`,
      resolveDir: root,
      loader: "tsx",
    },
    bundle: true,
    jsx: "automatic",
    platform: "node",
    format: "cjs",
    packages: "external",
    write: false,
    define: { "import.meta.env.PROD": "false" },
  });
  const module = { exports: {} };
  Function(
    "module",
    "exports",
    "require",
    result.outputFiles[0].text,
  )(module, module.exports, createRequire(import.meta.url));
  const { render, classifySourceHealth: bundled, sourceIds } = module.exports;
  const document = parseHTML("<html><body>" + render() + "</body></html>").document;
  const headings = [...document.querySelectorAll("h2")].map((node) => node.textContent);
  assert.ok(headings.includes("Source health"));
  const rows = [...document.querySelectorAll(".setting-row")];
  assert.ok(rows.length >= sourceIds.length);
  const text = document.body.textContent;
  for (const id of sourceIds) assert.ok(text.length > 0, id);
  assert.match(text, /MangaDex/);
  assert.match(text, /Torrentio/);
  assert.match(text, /Not checked on this device/);
  assert.match(text, /healthy, degraded or dead/);
  assert.equal(
    [...document.querySelectorAll("button")].filter(
      (button) => button.textContent.trim() === "Check source",
    ).length,
    rows.length,
  );
  assert.ok(
    !text.includes("Export source health"),
    "Diagnostics are offered only after a check.",
  );
  for (const item of recorded.cases) {
    const verdict = bundled(item.response);
    assert.equal(verdict.state, item.expected.state, item.id);
    assert.equal(verdict.reason, item.expected.reason, item.id);
  }
});
