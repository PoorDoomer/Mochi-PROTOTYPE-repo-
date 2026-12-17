import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  FIXTURES,
  runFixture,
  ADDON_ENDPOINT,
} from "../sdk/manga-addon/fixtures.mjs";
import {
  probeAddon,
  PROBE_LIMITS,
  PROBE_STEPS,
  sanitizeUrl,
  sniffImage,
} from "../sdk/manga-addon/probe.mjs";

const root = path.resolve(fileURLToPath(new URL("../", import.meta.url)));

test("every recorded fixture fails or completes at the expected probe step", async () => {
  for (const fixture of FIXTURES) {
    const { report, pass } = await runFixture(fixture);
    assert.equal(pass, true, `${fixture.name}: ${JSON.stringify(report.violations)}`);
    const names = report.steps.map((step) => step.step);
    assert.deepEqual(names, PROBE_STEPS.slice(0, names.length), fixture.name);
    for (const step of report.steps) {
      assert.ok(Number.isFinite(step.ms) && step.ms >= 0, fixture.name);
      assert.equal(typeof step.ok, "boolean", fixture.name);
    }
    if (report.ok) {
      assert.equal(report.failingStep, null, fixture.name);
      assert.equal(report.violations.length, 0, fixture.name);
      assert.deepEqual(names, [...PROBE_STEPS], fixture.name);
    } else {
      assert.equal(report.failingStep, names.at(-1), fixture.name);
      assert.equal(report.steps.at(-1).ok, false, fixture.name);
      assert.ok(report.violations.length >= 1, fixture.name);
    }
    assert.ok(
      !JSON.stringify(report).includes("private-config"),
      `${fixture.name} leaked a private query string`,
    );
    assert.ok(!/endpoint":"[^"]*\?/.test(JSON.stringify(report)), fixture.name);
  }
  assert.ok(FIXTURES.length >= 12);
});

test("a working fixture completes the bounded story through offline resume deterministically", async () => {
  const first = await runFixture(FIXTURES.find((f) => f.name === "working"));
  const second = await runFixture(FIXTURES.find((f) => f.name === "working"));
  const report = first.report;
  assert.equal(report.ok, true);
  assert.equal(report.failingStep, null);
  assert.deepEqual(
    report.steps.map((step) => step.step),
    [...PROBE_STEPS],
  );
  assert.equal(report.summary.titles, 1);
  assert.ok(report.summary.titles <= PROBE_LIMITS.titles);
  assert.equal(report.summary.chapters, 2);
  assert.ok(report.summary.chapters <= PROBE_LIMITS.chapters);
  assert.equal(report.summary.pages, 4);
  assert.ok(report.summary.pages <= PROBE_LIMITS.chapters * PROBE_LIMITS.pagesPerChapter);
  assert.equal(report.summary.decodedPages, 4);
  assert.ok(report.summary.bytes > 0);
  assert.ok(report.summary.bytes <= PROBE_LIMITS.totalImageBytes);
  assert.equal(report.summary.packageSha256.length, 64);
  const resume = report.steps.at(-1);
  assert.equal(resume.detail.networkCalls, 0);
  assert.equal(resume.detail.pages, 4);
  const shape = (value) =>
    JSON.stringify([
      value.steps.map((step) => [step.step, step.ok, step.detail]),
      value.summary.packageSha256,
      value.summary.bytes,
      value.summary.transportCalls,
    ]);
  assert.equal(shape(first.report), shape(second.report));
});

test("expired image links recover through one bounded pages refresh and stop when they do not", async () => {
  const recovered = await runFixture(
    FIXTURES.find((f) => f.name === "expired-image"),
  );
  assert.equal(recovered.report.ok, true);
  assert.equal(recovered.report.recovery.length, 2);
  for (const entry of recovered.report.recovery) {
    assert.equal(entry.action, "refreshed-pages");
    assert.equal(entry.recovered, true);
    assert.match(entry.reason, /HTTP 403/);
  }
  const dead = await runFixture(
    FIXTURES.find((f) => f.name === "expired-image-unrecoverable"),
  );
  assert.equal(dead.report.ok, false);
  assert.equal(dead.report.failingStep, "decode");
  assert.equal(dead.report.recovery.length, 1);
  assert.equal(dead.report.recovery[0].recovered, false);
  assert.equal(dead.report.steps.at(-1).step, "decode");
});

test("the probe never touches the network: a throwing fetch leaves every fixture result unchanged", async () => {
  const offline = async () => {
    throw new Error("Tests must not use the network.");
  };
  const previous = globalThis.fetch;
  globalThis.fetch = offline;
  try {
    for (const fixture of FIXTURES) {
      const { report, pass } = await runFixture(fixture);
      assert.equal(pass, true, fixture.name);
      assert.equal(
        report.steps.every((step) => step.detail?.networkCalls === undefined || step.detail.networkCalls === 0),
        true,
        fixture.name,
      );
    }
    const report = await probeAddon({
      endpoint: ADDON_ENDPOINT,
      transport: offline,
      fixture: "offline-transport",
    });
    assert.equal(report.ok, false);
    assert.equal(report.failingStep, "manifest");
    assert.equal(report.networkError, true);
    assert.equal(report.violations[0].type, "network");
    assert.equal(report.summary.transportCalls, 1);
  } finally {
    globalThis.fetch = previous;
  }
});

test("probe diagnostics are sanitized and the production URL policy is enforced before any request", async () => {
  assert.equal(
    sanitizeUrl("https://addon.example.org/images/1.png?sig=private#x"),
    "https://addon.example.org/images/1.png",
  );
  assert.equal(sanitizeUrl("not a url"), null);
  assert.equal(sniffImage(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])), "image/png");
  assert.equal(sniffImage(new Uint8Array([255, 216, 255, 224])), "image/jpeg");
  assert.equal(
    sniffImage(new Uint8Array([82, 73, 70, 70, 0, 0, 0, 0, 87, 69, 66, 80])),
    "image/webp",
  );
  assert.equal(
    sniffImage(
      new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112, 97, 118, 105, 102]),
    ),
    "image/avif",
  );
  assert.equal(sniffImage(new TextEncoder().encode("<html>")), null);
  const transport = async () => {
    throw new Error("No request may be sent for a refused endpoint.");
  };
  for (const endpoint of [
    "http://addon-fixture.mochi.test/manifest.json",
    "https://127.0.0.1/manifest.json",
    "https://addon-fixture.mochi.test/manifest.json?token=private-config",
    "https://addon-fixture.mochi.test/install",
  ]) {
    const report = await probeAddon({ endpoint, transport });
    assert.equal(report.failingStep, "manifest", endpoint);
    assert.equal(report.violations[0].type, "policy", endpoint);
    assert.equal(report.summary.transportCalls, 0, endpoint);
    assert.ok(!JSON.stringify(report).includes("private-config"), endpoint);
  }
});

test("the probe CLI runs the offline fixtures and reports a refused live URL cleanly", () => {
  const cli = (...args) =>
    spawnSync(process.execPath, ["sdk/manga-addon/probe.mjs", ...args], {
      cwd: root,
      encoding: "utf8",
    });
  const all = cli("--fixture", "all");
  assert.equal(all.status, 0, all.stderr);
  const parsed = JSON.parse(all.stdout);
  assert.equal(parsed.status, "OK");
  assert.equal(parsed.total, FIXTURES.length);
  assert.equal(parsed.failed, 0);
  for (const result of parsed.results) assert.equal(result.pass, true, result.fixture);

  const single = cli("--fixture", "working");
  assert.equal(single.status, 0, single.stderr);
  const working = JSON.parse(single.stdout);
  assert.equal(working.pass, true);
  assert.equal(working.report.failingStep, null);

  const broken = cli("--fixture", "search-shape");
  assert.equal(broken.status, 0, broken.stderr);
  assert.equal(JSON.parse(broken.stdout).report.failingStep, "search");

  const refused = cli("--live", "https://127.0.0.1/manifest.json");
  assert.equal(refused.status, 1, refused.stderr);
  const live = JSON.parse(refused.stdout);
  assert.equal(live.failingStep, "manifest");
  assert.equal(live.violations[0].type, "policy");
  assert.equal(live.summary.transportCalls, 0);

  const unknown = cli("--fixture", "not-a-fixture");
  assert.equal(unknown.status, 2);
});
