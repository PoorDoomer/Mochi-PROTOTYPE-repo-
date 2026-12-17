import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createMonitoring, redact, routeLabel } from "../server/monitoring.mjs";
import { startLocal } from "../server/local/index.mjs";

test("structured logs redact secrets, tokens, query strings and user content", () => {
  const lines = [];
  const mon = createMonitoring({
    enabled: true,
    sink: (line) => lines.push(line),
    service: "mochi-test",
  });
  const long = "x".repeat(500);
  mon.log("info", "request", {
    token: "tok-SECRET-123",
    authorization: "Bearer abc.def",
    cookie: "mochi_session=deadbeef",
    password: "hunter2-hunter2",
    email: "owner@example.com",
    query: "harry potter",
    body: "private diary entry",
    url: "https://user:pass@example.com/api/search?q=secret&token=abc",
    error: new Error(
      "upstream failed https://x.test/p?api=key and Bearer zzz",
    ),
    nested: {
      notes: "user content here",
      deep: { deeper: { deepest: "too far" } },
    },
    note: long,
    count: 3,
  });
  assert.equal(lines.length, 1);
  const line = lines[0];
  const record = JSON.parse(line);
  for (const leak of [
    "tok-SECRET-123",
    "Bearer abc.def",
    "deadbeef",
    "hunter2",
    "owner@example.com",
    "harry potter",
    "private diary entry",
    "user:pass",
    "q=secret",
    "api=key",
    "Bearer zzz",
    "user content here",
    "too far",
  ])
    assert.ok(!line.includes(leak), "log leaked " + leak);
  assert.equal(record.event, "request");
  assert.equal(record.service, "mochi-test");
  assert.equal(record.token, "[redacted]");
  assert.equal(record.password, "[redacted]");
  assert.equal(record.count, 3);
  assert.equal(record.note, "[redacted]");
  assert.equal(record.url, "[redacted]");
  assert.equal(record.error.message.includes("api=key"), false);
  assert.ok(record.error.message.length <= 201);
  assert.equal(record.nested.notes, "[redacted]");
  assert.equal(record.nested.deep.deeper.deepest, "[redacted]");
  assert.equal(
    redact({ a: { b: { c: { d: { e: 1 } } } } }).a.b.c.d,
    "[depth]",
  );
  assert.equal(redact({ route: "/api/health", ms: 3 }).route, "/api/health");
  assert.equal(redact({ route: "user typed this" }).route, "[redacted]");
  // fixed fields cannot be spoofed by the payload
  mon.log("warn", "second", {
    level: "info",
    ts: 1,
    event: "fake",
    service: "evil",
  });
  const second = JSON.parse(lines[1]);
  assert.equal(second.level, "warn");
  assert.equal(second.event, "second");
  assert.equal(second.service, "mochi-test");
  assert.equal(redact({ apiKey: "k", api_key: "k2", title: "t" }).apiKey, "[redacted]");
});

test("route labels and counter maps stay bounded under arbitrary paths", () => {
  const mon = createMonitoring({ enabled: true, maxLabels: 8, sink: () => {} });
  assert.equal(routeLabel("/api/search?q=secret"), "/api/search");
  assert.equal(
    routeLabel("/api/forum/123e4567-e89b-12d3-a456-426614174000/replies"),
    "/api/forum/:id",
  );
  assert.equal(routeLabel("/read/isbn:9781234567890"), "page");
  assert.equal(routeLabel("/assets/index-abc12345.js"), "static");
  assert.equal(routeLabel("/"), "/");
  for (let i = 0; i < 500; i++) mon.request("GET", "/api/route" + i, 200, i % 17);
  for (let i = 0; i < 50; i++)
    mon.request("POST", "/api/forum/x" + i + "/replies", 500, 30);
  mon.request("WEIRD", "/api/session", 200, 2);
  const s = mon.snapshot();
  const routes = Object.keys(s.requests.byRoute);
  assert.ok(routes.length <= 9, "routes: " + routes.length);
  assert.ok(routes.includes(":overflow"));
  assert.equal(routes.includes("/api/route100"), false);
  assert.equal(s.requests.byRoute[":overflow"].count, 543);
  assert.equal(s.requests.total, 551);
  assert.equal(s.requests.errors, 50);
  assert.equal(s.requests.clientErrors, 0);
  assert.ok(s.requests.errorRate > 0 && s.requests.errorRate <= 1);
  assert.equal(s.requests.byMethod.GET, 500);
  assert.equal(s.requests.byMethod.POST, 50);
  assert.equal(s.requests.byMethod.OTHER, 1);
  assert.equal(s.requests.byStatus["5xx"], 50);
  assert.equal(s.requests.byStatus["2xx"], 501);
  const lat = s.requests.latency;
  assert.equal(lat.count, 551);
  assert.equal(
    lat.buckets.reduce((n, b) => n + b.count, 0),
    551,
  );
  assert.equal(Object.hasOwn(s.requests.byRoute, "/api/route4"), true);
});

test("stream, media relay and job summaries keep bounded labels", () => {
  const mon = createMonitoring({ enabled: true, sink: () => {} });
  mon.request("GET", "/api/playback-service", 200, 10);
  mon.request("POST", "/api/playback-service/session", 200, 20);
  mon.request("POST", "/api/playback-service/session", 503, 40);
  mon.request("GET", "/api/playback-service/media/abc/test.m3u8", 206, 15);
  mon.request("GET", "/v1/media/abc/test.ts", 200, 8);
  mon.stream("relay", "ok");
  mon.stream("relay", "denied");
  mon.stream("relay", "made-up-outcome");
  mon.stream("bogus", "ok");
  mon.job("source-health-batch", { ok: true, ms: 210, items: 12 });
  mon.job("source-health-batch", { ok: false, ms: 120, items: 0 });
  for (let i = 0; i < 100; i++) mon.job("job" + i, { ok: true, ms: 1, items: 1 });
  const s = mon.snapshot();
  assert.equal(s.streams.relay.requests, 4);
  assert.equal(s.streams.relay.errors, 1);
  assert.ok(s.streams.relay.successRate < 1 && s.streams.relay.successRate > 0.7);
  assert.equal(s.streams.media.requests, 1);
  assert.equal(s.streams.outcomes["relay:ok"], 1);
  assert.equal(s.streams.outcomes["relay:denied"], 1);
  assert.equal(s.streams.outcomes["relay:other"], 1);
  assert.equal(s.streams.outcomes["other:ok"], 1);
  assert.ok(Object.keys(s.streams.outcomes).length <= 33);
  assert.ok(Object.keys(s.jobs).length <= 17);
  assert.equal(s.jobs["source-health-batch"].runs, 2);
  assert.equal(s.jobs["source-health-batch"].failures, 1);
  assert.equal(s.jobs["source-health-batch"].items, 12);
  assert.equal(s.jobs["source-health-batch"].lastOk, false);
  assert.equal(mon.health({ database: "ok" }).status, "ok");
  assert.equal(mon.health({ database: "unavailable" }).status, "degraded");
});

test("disabled monitoring writes nothing and records no state", () => {
  const lines = [];
  const mon = createMonitoring({
    enabled: false,
    sink: (line) => lines.push(line),
  });
  mon.log("error", "ignored", { token: "x" });
  assert.equal(mon.request("GET", "/api/session", 500, 12), "");
  mon.stream("relay", "error");
  mon.job("x", { ok: false });
  assert.equal(lines.length, 0);
  const s = mon.snapshot();
  assert.equal(s.enabled, false);
  assert.deepEqual(s.requests, {
    total: 0,
    errors: 0,
    clientErrors: 0,
    errorRate: 0,
  });
});

test("security policy: trailing-dot hosts rejected and JSON responses carry hardened headers", async () => {
  const { safeUrl, json } = await import("../server/security.mjs");
  for (const url of [
    "https://localhost./x",
    "https://foo.local./x",
    "https://printer./x",
    "https://metadata.google.internal./x",
  ])
    assert.throws(() => safeUrl(url), /Private network|valid/);
  assert.equal(safeUrl("https://example.com./a").hostname, "example.com.");
  const response = json({ ok: true });
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.equal(response.headers.get("x-frame-options"), "DENY");
  assert.equal(response.headers.get("referrer-policy"), "no-referrer");
  assert.match(
    response.headers.get("content-security-policy"),
    /default-src 'none'; frame-ancestors 'none'/,
  );
});

test("health, readiness, owner-only metrics and redaction on the local runtime", async () => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), "mochi-monitor-"));
  const lines = [];
  const mon = createMonitoring({
    enabled: true,
    sink: (line) => lines.push(line),
    service: "mochi-local",
  });
  let app;
  try {
    app = await startLocal({ dataDir, guardDns: false, monitoring: mon });
    const health = await fetch(app.url + "/api/health");
    assert.equal(health.status, 200);
    assert.equal(health.headers.get("referrer-policy"), "no-referrer");
    assert.match(
      health.headers.get("content-security-policy"),
      /frame-ancestors 'none'/,
    );
    const healthBody = await health.json();
    assert.equal(healthBody.status, "ok");
    assert.equal(healthBody.service, "mochi-local");
    const ready = await fetch(app.url + "/api/health/ready");
    assert.equal(ready.status, 200);
    assert.equal((await ready.json()).checks.database, "ok");
    // Guests cannot read operational metrics.
    assert.equal((await fetch(app.url + "/api/admin/metrics")).status, 403);
    await fetch(app.url + "/api/session");
    await fetch(app.url + "/api/forum");
    await fetch(app.url + "/api/unknown?token=secret-query");
    await fetch(app.url + "/missing.js?token=secret-query");
    const setup = await fetch(app.url + "/api/local-auth/setup", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: app.url },
      body: JSON.stringify({
        name: "Local owner",
        email: "owner@example.com",
        password: "correct-horse-mochi-12",
        setupCode: app.setupCode,
      }),
    });
    assert.equal(setup.status, 200);
    const cookie = setup.headers.get("set-cookie").split(";")[0];
    const metricsResponse = await fetch(app.url + "/api/admin/metrics", {
      headers: { Cookie: cookie },
    });
    assert.equal(metricsResponse.status, 200);
    const snap = await metricsResponse.json();
    assert.equal(snap.enabled, true);
    assert.ok(snap.requests.total >= 6);
    assert.equal(snap.requests.byRoute["/api/health"].count >= 1, true);
    assert.equal(snap.requests.byRoute["static"].count >= 1, true);
    assert.equal(snap.requests.byRoute["/api/health/ready"].count >= 1, true);
    assert.ok(
      Object.keys(snap.requests.byRoute).every(
        (route) =>
          route === "static" ||
          route === "page" ||
          route === "/" ||
          route === ":overflow" ||
          route.startsWith("/api/"),
      ),
    );
    const serialized = JSON.stringify(snap);
    assert.ok(!serialized.includes("secret-query"));
    assert.ok(!serialized.includes("owner@example.com"));
    assert.ok(!serialized.includes("correct-horse-mochi-12"));
    assert.ok(lines.length >= 3);
    for (const line of lines) {
      const parsed = JSON.parse(line);
      assert.ok(parsed.ts && parsed.service && parsed.event);
      assert.ok(!line.includes("secret-query"));
      assert.ok(!line.includes("owner@example.com"));
    }
    const errors = await fetch(app.url + "/api/nope");
    assert.equal(errors.status, 405);
    assert.equal(app.stats().requests.total >= 7, true);
  } finally {
    await app?.close();
    await rm(dataDir, { recursive: true, force: true });
  }
});
