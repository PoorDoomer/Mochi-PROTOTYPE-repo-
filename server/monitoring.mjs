// Dependency-free production monitoring: structured JSON logs with strict
// redaction, bounded-cardinality request counters and health/readiness helpers.
// Disabled instances allocate nothing per request and write no logs.

export const MONITORING_ENV = "MOCHI_MONITORING";
export const LATENCY_BUCKETS = [5, 25, 100, 500, 2000, 10000];
export const OUTCOMES = [
  "ok",
  "denied",
  "not_found",
  "error",
  "timeout",
  "aborted",
];
const LEVELS = new Set(["debug", "info", "warn", "error"]);
const METHODS = new Set(["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]);
// Keys whose string values are structured identifiers we generate ourselves.
// Every other string value is redacted entirely, so free text such as user
// content, search terms or error bodies never reaches a log line.
const IDENTIFIER_KEYS = new Set([
  "method",
  "route",
  "outcome",
  "kind",
  "code",
  "name",
  "file",
  "table",
  "check",
]);
const IDENTIFIER_VALUE = /^[A-Za-z0-9_.:/\[\]-]{0,120}$/;
const SENSITIVE_KEY =
  /token|secret|password|passphrase|cookie|authorization|api[-_]?key|setup[-_]?code|session|credential|payload|snapshot|email|query|^q$|^key$|^code$|^body$|^content$|^text$|^title$|^name$|^user(?:id|_id)?$/i;

export function monitoringEnabled(env = {}) {
  const value = String(env?.[MONITORING_ENV] ?? "").toLowerCase();
  return value === "1" || value === "true" || value === "on";
}

// Strip credentials and query/fragment material, then bound the length.
export function redactString(value, max = 200) {
  let text = String(value);
  text = text.replace(/\b([a-z][a-z0-9+.-]*:\/\/)([^/@\s]+)@/gi, "$1[redacted]@");
  text = text.replace(/\?[^#\s]*/g, "?[redacted]");
  text = text.replace(
    /\b(Bearer|Basic|Token)\s+[A-Za-z0-9._~+/=-]+/gi,
    "$1 [redacted]",
  );
  if (text.length > max) text = text.slice(0, max) + "…";
  return text;
}

export function redact(value, depth = 0) {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") return redactString(value);
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "boolean") return value;
  if (typeof value === "bigint") return value.toString();
  if (value instanceof Error)
    return {
      name: redactString(value.name, 60),
      message: redactString(value.message),
    };
  if (depth >= 4) return "[depth]";
  if (Array.isArray(value))
    return value.slice(0, 20).map((item) => redact(item, depth + 1));
  if (typeof value === "object") {
    const out = {};
    let keys = 0;
    for (const [key, item] of Object.entries(value)) {
      if (++keys > 40) break;
      const name = redactString(key, 60);
      if (SENSITIVE_KEY.test(key)) out[name] = "[redacted]";
      else if (
        typeof item === "string" &&
        !(IDENTIFIER_KEYS.has(key) && IDENTIFIER_VALUE.test(item))
      )
        out[name] = "[redacted]";
      else out[name] = redact(item, depth + 1);
    }
    return out;
  }
  return redactString(typeof value);
}

// Fixed label set: never a raw arbitrary path or user-supplied identifier.
const LITERAL_SEGMENT = /^[a-z0-9-]{1,24}$/i;
export function routeLabel(pathname) {
  const path =
    typeof pathname === "string"
      ? pathname.split("?")[0].split("#")[0]
      : "/";
  const parts = path.split("/").filter(Boolean);
  if (!parts.length) return "/";
  if (parts[0] !== "api" && parts[0] !== "addons")
    return /\.[a-z0-9]+$/i.test(path) ? "static" : "page";
  if (parts[0] === "addons")
    return "/addons/" + (parts[1] === "mochi" ? "mochi" : "other");
  if (parts.length === 1) return "/api";
  const head = LITERAL_SEGMENT.test(parts[1]) ? parts[1].toLowerCase() : "other";
  if (parts.length === 2) return "/api/" + head;
  const second = parts[2];
  if (!LITERAL_SEGMENT.test(second)) return "/api/" + head + "/:id";
  const low = second.toLowerCase();
  if (
    [
      "replies",
      "vote",
      "report",
      "status",
      "claim",
      "moderate",
      "settings",
      "change",
      "metrics",
      "ready",
      "health",
      "media",
    ].includes(low)
  )
    return "/api/" + head + "/" + low;
  return "/api/" + head + "/:id";
}

const CHECKS = new Set([
  "ok",
  "degraded",
  "unavailable",
  "not_configured",
  "error",
  "skipped",
]);
function safeChecks(checks) {
  const out = {};
  let count = 0;
  if (checks && typeof checks === "object")
    for (const [key, value] of Object.entries(checks)) {
      if (++count > 16) break;
      out[/^[a-z][a-z0-9_-]{0,29}$/i.test(key) ? key : "check"] = CHECKS.has(value)
        ? value
        : "unknown";
    }
  return out;
}

const finiteNonNegative = (value) =>
  typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : 0;
const round = (value, digits = 2) =>
  Number.isFinite(value) ? Number(value.toFixed(digits)) : 0;

export function createMonitoring({
  enabled = false,
  service = "mochi",
  version = "4.1",
  maxLabels = 64,
  now = Date.now,
  sink = (line) => console.log(line),
} = {}) {
  const startedAt = now();
  const limit = Number.isInteger(maxLabels) && maxLabels >= 4 ? maxLabels : 64;
  if (!enabled) {
    const noop = () => "";
    return {
      enabled: false,
      service,
      version,
      startedAt,
      log: () => {},
      request: noop,
      stream: noop,
      job: noop,
      snapshot: () => ({
        enabled: false,
        service,
        version,
        requests: { total: 0, errors: 0, clientErrors: 0, errorRate: 0 },
        streams: {},
        jobs: {},
      }),
      health: (checks = {}) => {
        const safe = safeChecks(checks);
        return {
          status: Object.values(safe).every((v) => v === "ok") ? "ok" : "degraded",
          service,
          version,
          uptimeSeconds: Math.round((now() - startedAt) / 1000),
          checks: safe,
        };
      },
    };
  }
  const counters = {
    total: 0,
    errors: 0,
    clientErrors: 0,
    byRoute: new Map(),
    byStatus: Object.create(null),
    byMethod: Object.create(null),
    latencySum: 0,
    latencyMax: 0,
    buckets: new Array(LATENCY_BUCKETS.length + 1).fill(0),
    streams: {
      relay: { requests: 0, errors: 0, sumMs: 0, maxMs: 0 },
      media: { requests: 0, errors: 0, sumMs: 0, maxMs: 0 },
    },
    outcomes: new Map(),
    jobs: new Map(),
    logs: 0,
  };
  const bumpBounded = (map, label, cap) => {
    let key = label;
    if (!map.has(key) && map.size >= cap) key = ":overflow";
    if (!map.has(key) && map.size >= cap + 1) key = ":overflow";
    map.set(key, (map.get(key) || 0) + 1);
    return key;
  };
  const boundedLabel = (value, fallback) =>
    typeof value === "string" && LITERAL_SEGMENT.test(value)
      ? value.toLowerCase()
      : fallback;

  function log(level, event, fields = {}) {
    const record = {
      ...redact(fields && typeof fields === "object" ? fields : {}),
      ts: new Date(now()).toISOString(),
      level: LEVELS.has(level) ? level : "info",
      service: redactString(service, 40),
      event: boundedLabel(event, "event"),
    };
    counters.logs++;
    try {
      sink(JSON.stringify(record));
    } catch {}
  }

  function recordStream(kind, durationMs, status) {
    const health = counters.streams[kind];
    if (!health) return;
    health.requests++;
    if (status >= 500) health.errors++;
    health.sumMs += durationMs;
    if (durationMs > health.maxMs) health.maxMs = durationMs;
  }

  function request(method, pathname, status, durationMs) {
    const ms = finiteNonNegative(durationMs);
    const code = finiteNonNegative(status);
    const route = routeLabel(pathname);
    const path = typeof pathname === "string" ? pathname.split("?")[0] : "/";
    // The route map is bounded: new labels past the limit fold into ":overflow".
    let routeKey = route;
    if (!counters.byRoute.has(routeKey)) {
      if (counters.byRoute.size >= limit) routeKey = ":overflow";
      if (!counters.byRoute.has(routeKey)) counters.byRoute.set(routeKey, {});
      if (routeKey === ":overflow" && counters.byRoute.size > limit + 1)
        counters.byRoute.delete(routeKey);
    }
    const agg = counters.byRoute.get(routeKey);
    counters.total++;
    if (code >= 500) counters.errors++;
    else if (code >= 400) counters.clientErrors++;
    const statusClass =
      code >= 500 ? "5xx" : code >= 400 ? "4xx" : code >= 300 ? "3xx" : "2xx";
    counters.byStatus[statusClass] = (counters.byStatus[statusClass] || 0) + 1;
    const verb = METHODS.has(method) ? method : "OTHER";
    counters.byMethod[verb] = (counters.byMethod[verb] || 0) + 1;
    counters.latencySum += ms;
    if (ms > counters.latencyMax) counters.latencyMax = ms;
    let bucket = LATENCY_BUCKETS.findIndex((le) => ms <= le);
    if (bucket < 0) bucket = LATENCY_BUCKETS.length;
    counters.buckets[bucket]++;
    agg.count = (agg.count || 0) + 1;
    if (code >= 500) agg.errors = (agg.errors || 0) + 1;
    agg.sumMs = (agg.sumMs || 0) + ms;
    if (ms > (agg.maxMs || 0)) agg.maxMs = ms;
    if (route.startsWith("/api/playback-service")) recordStream("relay", ms, code);
    if (path.startsWith("/v1/media/")) recordStream("media", ms, code);
    return route;
  }

  function stream(kind, outcome) {
    const label = ["relay", "media", "range"].includes(kind) ? kind : "other";
    const result = OUTCOMES.includes(outcome) ? outcome : "other";
    bumpBounded(counters.outcomes, label + ":" + result, 32);
  }

  function job(name, summary = {}) {
    let key = boundedLabel(name, "other");
    if (!counters.jobs.has(key) && counters.jobs.size >= 16) key = ":other";
    const entry = counters.jobs.get(key) || {
      runs: 0,
      failures: 0,
      items: 0,
      sumMs: 0,
      maxMs: 0,
      lastOk: true,
    };
    const ok = summary.ok !== false;
    const ms = finiteNonNegative(summary.ms);
    const items = finiteNonNegative(summary.items);
    entry.runs++;
    if (!ok) entry.failures++;
    entry.items += items;
    entry.sumMs += ms;
    if (ms > entry.maxMs) entry.maxMs = ms;
    entry.lastOk = ok;
    counters.jobs.set(key, entry);
  }

  function snapshot() {
    const byRoute = {};
    for (const [route, agg] of counters.byRoute)
      byRoute[route] = {
        count: agg.count || 0,
        errors: agg.errors || 0,
        avgMs: agg.count ? round(agg.sumMs / agg.count) : 0,
        maxMs: round(agg.maxMs || 0),
      };
    const streamReport = (health) =>
      health
        ? {
            requests: health.requests,
            errors: health.errors,
            successRate: health.requests
              ? round(1 - health.errors / health.requests, 4)
              : 1,
            avgMs: health.requests ? round(health.sumMs / health.requests) : 0,
            maxMs: round(health.maxMs),
          }
        : { requests: 0, errors: 0, successRate: 1, avgMs: 0, maxMs: 0 };
    const streams = {
      relay: streamReport(counters.streams.relay),
      media: streamReport(counters.streams.media),
      outcomes: {},
    };
    for (const [key, count] of counters.outcomes) streams.outcomes[key] = count;
    const jobs = {};
    for (const [key, entry] of counters.jobs)
      jobs[key] = {
        runs: entry.runs,
        failures: entry.failures,
        items: entry.items,
        avgMs: entry.runs ? round(entry.sumMs / entry.runs) : 0,
        maxMs: round(entry.maxMs),
        lastOk: entry.lastOk,
      };
    return {
      enabled: true,
      service,
      version,
      startedAt: new Date(startedAt).toISOString(),
      uptimeSeconds: Math.round((now() - startedAt) / 1000),
      requests: {
        total: counters.total,
        errors: counters.errors,
        clientErrors: counters.clientErrors,
        errorRate: counters.total ? round(counters.errors / counters.total, 4) : 0,
        byRoute,
        byStatus: { ...counters.byStatus },
        byMethod: { ...counters.byMethod },
        latency: {
          count: counters.total,
          avgMs: counters.total ? round(counters.latencySum / counters.total) : 0,
          maxMs: round(counters.latencyMax),
          buckets: LATENCY_BUCKETS.map((le, index) => ({
            le,
            count: counters.buckets[index],
          })).concat([
            { le: "inf", count: counters.buckets[LATENCY_BUCKETS.length] },
          ]),
        },
      },
      streams,
      jobs,
      logs: counters.logs,
    };
  }

  function health(checks = {}) {
    const safe = safeChecks(checks);
    const status = Object.values(safe).every((value) => value === "ok")
      ? "ok"
      : "degraded";
    return {
      status,
      service,
      version,
      uptimeSeconds: Math.round((now() - startedAt) / 1000),
      checks: safe,
    };
  }

  return { enabled: true, service, version, startedAt, log, request, stream, job, snapshot, health };
}
