import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { startLocal, publicAddress } from "../server/local/index.mjs";
test("private and reserved DNS addresses are blocked", () => {
  for (const a of [
    "127.0.0.1",
    "10.0.0.1",
    "169.254.169.254",
    "172.16.1.2",
    "192.168.1.1",
    "100.64.0.1",
    "::1",
    "::ffff:127.0.0.1",
    "fd00::1",
    "fe80::2",
  ])
    assert.equal(publicAddress(a), false, a);
  for (const a of ["1.1.1.1", "8.8.8.8", "2606:4700:4700::1111"])
    assert.equal(publicAddress(a), true, a);
});
test("real local API: owner setup, forum roles, persistent SQLite, stripped identity headers, CSRF and signout", async () => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), "mochi-api-"));
  let app;
  try {
    app = await startLocal({ dataDir, guardDns: false });
    const request = (p, options = {}) => fetch(app.url + p, options);
    const post = (p, data, cookie = "", origin = app.url) =>
      request(p, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: origin,
          Cookie: cookie,
        },
        body: JSON.stringify(data),
      });
    assert.equal(
      (
        await request("/api/session", {
          headers: {
            "oai-authenticated-user-id": "forged",
            "oai-authenticated-user-email": "owner@example.com",
          },
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await (
          await request("/api/session", {
            headers: { "oai-authenticated-user-id": "forged" },
          })
        ).json()
      ).user,
      null,
    );
    assert.equal((await request("/api/admin")).status, 403);
    const account = {
      name: "Local owner",
      email: "owner@example.com",
      password: "correct-horse-mochi-12",
      setupCode: app.setupCode,
    };
    assert.equal(
      (await post("/api/local-auth/setup", { ...account, setupCode: "wrong" }))
        .status,
      403,
    );
    const setup = await post("/api/local-auth/setup", account);
    assert.equal(setup.status, 200);
    const owner = setup.headers.get("set-cookie").split(";")[0];
    assert.match(setup.headers.get("set-cookie"), /HttpOnly; SameSite=Strict/);
    assert.equal((await post("/api/local-auth/setup", account)).status, 403);
    assert.equal(
      (
        await post("/api/forum", {
          title: "Public guest story",
          body: "No account should create this.",
        })
      ).status,
      401,
    );
    assert.equal(
      (
        await post(
          "/api/forum",
          { title: "CSRF attempt", body: "This action must be rejected." },
          owner,
          "https://evil.example",
        )
      ).status,
      403,
    );
    const thread = await post(
      "/api/forum",
      {
        title: "A local shared adventure",
        body: "Read the same book from any source.",
        mediaId: "isbn:9781234567890",
      },
      owner,
    );
    assert.equal(thread.status, 201);
    const { id } = await thread.json();
    assert.equal(
      (
        await post(
          `/api/forum/${id}/replies`,
          { body: "A real persistent reply." },
          owner,
        )
      ).status,
      201,
    );
    assert.equal(
      (
        await post(
          "/api/admin/moderate",
          { id, action: "lock", locked: true },
          owner,
        )
      ).status,
      200,
    );
    assert.equal(
      (
        await post(
          `/api/forum/${id}/replies`,
          { body: "Should be locked." },
          owner,
        )
      ).status,
      403,
    );
    const second = await post("/api/local-auth/register", {
      name: "Another friend",
      email: "friend@example.com",
      password: "another-correct-mochi-12",
    });
    assert.equal(second.status, 200);
    const friend = second.headers.get("set-cookie").split(";")[0];
    assert.equal(
      (await request("/api/admin", { headers: { Cookie: friend } })).status,
      403,
    );
    await app.close();
    app = await startLocal({ dataDir, guardDns: false });
    assert.equal(app.setupCode, null);
    const saved = await (await fetch(app.url + "/api/forum/" + id)).json();
    assert.equal(saved.replies.length, 1);
    assert.equal(saved.thread.locked, 1);
    const schema = await (await fetch(app.url + "/api/openapi.json")).json();
    assert.equal(schema.openapi, "3.1.0");
    assert.ok(schema.paths["/api/local-auth/setup"]);
    const cinema = await (
      await fetch(app.url + "/api/addons/resource", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          endpoint: app.url + "/addons/mochi/manifest.json",
          resource: "catalog",
          type: "movie",
          id: "open-films",
        }),
      })
    ).json();
    assert.equal(cinema.metas.length, 3);
    const logout = await fetch(app.url + "/api/local-auth/logout", {
      method: "POST",
      headers: { Origin: app.url, Cookie: owner },
      body: "{}",
    });
    assert.equal(logout.status, 200);
    assert.equal(
      (
        await (
          await fetch(app.url + "/api/session", { headers: { Cookie: owner } })
        ).json()
      ).user,
      null,
    );
    assert.equal(
      (await fetch(app.url + "/api/search", { method: "DELETE" })).status,
      405,
    );
  } finally {
    await app?.close();
    await rm(dataDir, { recursive: true, force: true });
  }
});

test("a disconnected player cancels upstream preparation instead of leaving work running", async () => {
  const http = await import("node:http");
  const dataDir = await mkdtemp(path.join(os.tmpdir(), "mochi-abort-"));
  let started, cancelled;
  const begin = new Promise((r) => (started = r)),
    end = new Promise((r) => (cancelled = r));
  const app = await startLocal({
    dataDir,
    guardDns: false,
    nativeHandler: async (request) => {
      if (new URL(request.url).pathname !== "/api/native-abort") return null;
      started();
      await new Promise((r) =>
        request.signal.addEventListener("abort", r, { once: true }),
      );
      cancelled();
      return new Response("Cancelled");
    },
  });
  try {
    const client = http.get(app.url + "/api/native-abort");
    client.on("error", () => {});
    await begin;
    client.destroy();
    await Promise.race([
      end,
      new Promise((_, reject) =>
        setTimeout(
          () => reject(Error("Player disconnect did not cancel its request")),
          2000,
        ),
      ),
    ]);
  } finally {
    await app.close();
    await rm(dataDir, { recursive: true, force: true });
  }
});

test("public site info exposes only validated optional contact details", async () => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), "mochi-site-info-"));
  const keys = [
    "MOCHI_SITE_NAME",
    "MOCHI_SITE_OPERATOR",
    "MOCHI_CONTACT_EMAIL",
    "MOCHI_ABUSE_EMAIL",
    "MOCHI_PRIVACY_URL",
    "MOCHI_TERMS_URL",
  ];
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  process.env.MOCHI_SITE_NAME = "Cozy Garden";
  process.env.MOCHI_SITE_OPERATOR = "Mochi Test";
  process.env.MOCHI_CONTACT_EMAIL = "hello@example.org";
  process.env.MOCHI_ABUSE_EMAIL = "not-an-email";
  process.env.MOCHI_PRIVACY_URL = "javascript:alert(1)";
  process.env.MOCHI_TERMS_URL = "https://example.org/terms";
  let app;
  try {
    app = await startLocal({ dataDir, guardDns: false });
    const info = await (await fetch(app.url + "/api/site-info")).json();
    assert.deepEqual(info, {
      name: "Cozy Garden",
      operator: "Mochi Test",
      contactEmail: "hello@example.org",
      abuseEmail: "",
      privacyUrl: "",
      termsUrl: "https://example.org/terms",
    });
    assert.equal(
      (await fetch(app.url + "/api/site-info", { method: "POST" })).status,
      405,
    );
    const signin = await fetch(app.url + "/auth/signin?return_to=/community", {
      redirect: "manual",
    });
    assert.equal(signin.status, 302);
    assert.match(signin.headers.get("location"), /\/local-auth\?return_to=/);
    const signout = await fetch(app.url + "/auth/signout", {
      redirect: "manual",
    });
    assert.equal(signout.status, 302);
    assert.match(signout.headers.get("location"), /\/local-auth\?signout=1$/);
  } finally {
    await app?.close();
    for (const key of keys)
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    await rm(dataDir, { recursive: true, force: true });
  }
});
