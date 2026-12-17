import { fixtureOutbound } from "../tests/provider-fixtures.mjs";
import { Miniflare } from "miniflare";
import { EnvHttpProxyAgent, setGlobalDispatcher } from "undici";
import { readFile, readdir } from "node:fs/promises";
// Workerd doesn't read HTTP_PROXY. Forward its outbound test requests through
// the environment's ordinary Node proxy, without mocking source responses.
if (process.env.HTTPS_PROXY || process.env.https_proxy)
  setGlobalDispatcher(new EnvHttpProxyAgent());
const port = Number(process.env.MOCHI_QA_PORT || 8787);
if (!Number.isInteger(port) || port < 1 || port > 65535)
  throw Error("MOCHI_QA_PORT must be an integer from 1 to 65535.");
const mf = new Miniflare({
  modules: true,
  scriptPath: process.env.MOCHI_QA_WORKER || "dist/server/index.js",
  compatibilityDate: "2026-06-01",
  compatibilityFlags: ["nodejs_compat"],
  host: "127.0.0.1",
  port,
  d1Databases: { DB: "mochi-qa" },
  d1Persist: process.env.MOCHI_QA_STORE || ".wrangler/qa-d1",
  bindings: {
    DEV_AUTH: "true",
    INTEGRATION_KEY: "a".repeat(64),
    ADMIN_EMAIL: "owner@mochi.test",
    ADMIN_SETUP_TOKEN: "test-owner-token",
    MOCHI_MEDIA_SERVICE_URL: process.env.MOCHI_MEDIA_SERVICE_URL || "",
    MOCHI_MEDIA_SERVICE_KEY: process.env.MOCHI_MEDIA_SERVICE_KEY || "",
  },
  outboundService: async (request) => {
    const fixture = await fixtureOutbound(request);
    if (fixture) return fixture;
    const media =
      process.env.MOCHI_MEDIA_SERVICE_URL &&
      new URL(request.url).origin === process.env.MOCHI_MEDIA_SERVICE_URL;
    if (process.env.MOCHI_QA_OFFLINE === "1" && !media)
      return new Response(
        JSON.stringify({
          error: "Live provider disabled in deterministic QA.",
        }),
        { status: 503, headers: { "Content-Type": "application/json" } },
      );
    // Undici computes framing headers itself and rejects a forwarded
    // content-length; host belongs to the upstream connection.
    const headers = Object.fromEntries(
      [...request.headers].filter(
        ([name]) =>
          !["content-length", "host", "connection", "transfer-encoding"].includes(
            name.toLowerCase(),
          ),
      ),
    );
    const r = await fetch(request.url, {
      method: request.method,
      headers,
      redirect: "manual",
      signal: AbortSignal.timeout(20000),
      ...(!["GET", "HEAD"].includes(request.method)
        ? { body: await request.arrayBuffer() }
        : {}),
    });
    return new Response(r.body, { status: r.status, headers: r.headers });
  },
});
await mf.ready;
const db = await mf.getD1Database("DB");
await db.exec(
  "CREATE TABLE IF NOT EXISTS mochi_test_migrations(name TEXT PRIMARY KEY)",
);
for (const file of (await readdir("drizzle"))
  .filter((f) => f.endsWith(".sql"))
  .sort()) {
  if (
    await db
      .prepare("SELECT name FROM mochi_test_migrations WHERE name=?")
      .bind(file)
      .first()
  )
    continue;
  const sql = await readFile("drizzle/" + file, "utf8");
  for (const s of sql.split("--> statement-breakpoint"))
    if (s.trim()) await db.prepare(s.trim()).run();
  await db
    .prepare("INSERT INTO mochi_test_migrations(name) VALUES(?)")
    .bind(file)
    .run();
}
console.log("Mochi Worker QA: http://127.0.0.1:" + port);
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => mf.dispose().then(() => process.exit(0)));
