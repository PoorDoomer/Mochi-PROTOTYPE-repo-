import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import os from "node:os";
import path from "node:path";
import { startLocal } from "../server/local/index.mjs";
import { createAuth } from "../server/local/auth.mjs";
import {
  createIdentityService,
  parseIdentityConfig,
  parsePublicOrigin,
} from "../server/local/identity.mjs";

function localRequest(baseUrl, pathName, { method = "GET", headers = {}, body } = {}) {
  const base = new URL(baseUrl);
  return new Promise((resolve, reject) => {
    const request = http.request(
      {
        hostname: base.hostname,
        port: base.port,
        path: pathName,
        method,
        headers: { host: "mochi.example.com", ...headers },
      },
      (response) => {
        let data = "";
        response.setEncoding("utf8");
        response.on("data", (chunk) => (data += chunk));
        response.on("end", () =>
          resolve({
            status: response.statusCode,
            headers: response.headers,
            body: data,
          }),
        );
      },
    );
    request.on("error", reject);
    if (body !== undefined) request.write(JSON.stringify(body));
    request.end();
  });
}

test("public origin and external identity configuration are validated strictly", () => {
  assert.equal(parsePublicOrigin(null), null);
  assert.equal(
    parsePublicOrigin("https://mochi.example.com").origin,
    "https://mochi.example.com",
  );
  assert.equal(
    parsePublicOrigin("http://127.0.0.1:8788").origin,
    "http://127.0.0.1:8788",
  );
  for (const bad of [
    "http://mochi.example.com",
    "https://mochi.example.com/path",
    "https://user:pass@mochi.example.com",
    "https://mochi.example.com?x=1",
  ]) {
    assert.throws(() => parsePublicOrigin(bad), undefined, bad);
  }
  const origin = new URL("https://mochi.example.com");
  assert.equal(parseIdentityConfig({}, origin), null);
  const config = parseIdentityConfig(
    {
      MOCHI_IDENTITY_ISSUER: "https://identity.example.com/api/auth/",
      MOCHI_IDENTITY_CLIENT_ID: "mochi-client",
      MOCHI_IDENTITY_CLIENT_SECRET: "client-secret",
      MOCHI_IDENTITY_OWNER_EMAIL: "Owner@Example.com",
    },
    origin,
  );
  assert.equal(config.issuer, "https://identity.example.com/api/auth");
  assert.equal(config.clientId, "mochi-client");
  assert.equal(config.clientSecret, "client-secret");
  assert.equal(
    config.redirectUri,
    "https://mochi.example.com/api/auth/identity/callback",
  );
  assert.equal(config.ownerEmail, "owner@example.com");
  assert.equal(config.allowInsecure, false);
  assert.throws(
    () =>
      parseIdentityConfig(
        {
          MOCHI_IDENTITY_ISSUER: "https://identity.example.com/api/auth",
          MOCHI_IDENTITY_CLIENT_ID: "id",
        },
        origin,
      ),
    /CLIENT_SECRET/,
  );
  assert.throws(
    () =>
      parseIdentityConfig(
        {
          MOCHI_IDENTITY_ISSUER: "http://identity.example.com/api/auth",
          MOCHI_IDENTITY_CLIENT_ID: "id",
          MOCHI_IDENTITY_CLIENT_SECRET: "secret",
        },
        origin,
      ),
    /issuer|https/i,
  );
  assert.throws(
    () =>
      parseIdentityConfig(
        {
          MOCHI_IDENTITY_ISSUER: "https://identity.example.com/api/auth",
          MOCHI_IDENTITY_CLIENT_ID: "id",
          MOCHI_IDENTITY_CLIENT_SECRET: "secret",
          MOCHI_IDENTITY_REDIRECT_URI: "https://evil.example/callback",
        },
        origin,
      ),
    /public origin/i,
  );
});

test("public HTTPS origin enforces host/origin, Secure cookies, invite registration and per-IP throttling", async () => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), "mochi-public-"));
  let app;
  try {
    app = await startLocal({
      dataDir,
      guardDns: false,
      publicOrigin: "https://mochi.example.com",
      inviteCode: "invite-only-123456",
    });
    const origin = "https://mochi.example.com";
    const jsonHeaders = {
      origin,
      "content-type": "application/json",
    };
    const deniedHost = await localRequest(app.url, "/api/local-auth/status", {
      headers: { host: "evil.example" },
    });
    assert.equal(deniedHost.status, 403);

    const status = await localRequest(app.url, "/api/local-auth/status");
    assert.equal(status.status, 200);
    assert.deepEqual(JSON.parse(status.body), {
      configured: false,
      mode: "local",
      registrationEnabled: true,
      inviteRequired: true,
    });

    const account = {
      name: "Remote owner",
      email: "owner@example.com",
      password: "correct-horse-mochi-12",
      setupCode: app.setupCode,
    };
    const csrf = await localRequest(app.url, "/api/local-auth/setup", {
      method: "POST",
      headers: { ...jsonHeaders, origin: "https://evil.example" },
      body: account,
    });
    assert.equal(csrf.status, 403);

    const setup = await localRequest(app.url, "/api/local-auth/setup", {
      method: "POST",
      headers: jsonHeaders,
      body: account,
    });
    assert.equal(setup.status, 200);
    const setupCookies = setup.headers["set-cookie"].join("\n");
    assert.match(setupCookies, /mochi_session=/);
    assert.match(setupCookies, /HttpOnly/);
    assert.match(setupCookies, /SameSite=Strict/);
    assert.match(setupCookies, /; Secure/);
    const ownerCookie = setupCookies.split(";")[0];

    const friend = {
      name: "Invited friend",
      email: "friend@example.com",
      password: "another-correct-mochi-12",
    };
    const withoutInvite = await localRequest(
      app.url,
      "/api/local-auth/register",
      { method: "POST", headers: jsonHeaders, body: friend },
    );
    assert.equal(withoutInvite.status, 403);
    const withInvite = await localRequest(app.url, "/api/local-auth/register", {
      method: "POST",
      headers: jsonHeaders,
      body: { ...friend, inviteCode: "invite-only-123456" },
    });
    assert.equal(withInvite.status, 200);
    assert.match(
      withInvite.headers["set-cookie"].join("\n"),
      /mochi_session=.*; Secure/,
    );

    for (let index = 0; index < 20; index++) {
      const attempt = await localRequest(app.url, "/api/local-auth/login", {
        method: "POST",
        headers: {
          ...jsonHeaders,
          "x-real-ip": "203.0.113.10",
        },
        body: { email: `user${index}@example.com`, password: "short" },
      });
      assert.equal(attempt.status, 400, "attempt " + index);
    }
    const throttled = await localRequest(app.url, "/api/local-auth/login", {
      method: "POST",
      headers: { ...jsonHeaders, "x-real-ip": "203.0.113.10" },
      body: { email: "another@example.com", password: "short" },
    });
    assert.equal(throttled.status, 429);
    const otherIp = await localRequest(app.url, "/api/local-auth/login", {
      method: "POST",
      headers: { ...jsonHeaders, "x-real-ip": "203.0.113.11" },
      body: { email: "another@example.com", password: "short" },
    });
    assert.equal(otherIp.status, 400);

    const logout = await localRequest(app.url, "/api/local-auth/logout", {
      method: "POST",
      headers: {
        ...jsonHeaders,
        cookie: ownerCookie,
        "x-real-ip": "203.0.113.10",
      },
      body: {},
    });
    assert.equal(logout.status, 200);
    assert.match(
      logout.headers["set-cookie"].join("\n"),
      /mochi_session=;.*Max-Age=0.*; Secure/,
    );
    const session = await localRequest(app.url, "/api/session", {
      headers: { cookie: ownerCookie },
    });
    assert.equal(session.status, 200);
    assert.equal(JSON.parse(session.body).user, null);
  } finally {
    await app?.close();
    await rm(dataDir, { recursive: true, force: true });
  }
});

test("external identity service validates state, creates a Secure session and maps the owner", async () => {
  const db = new DatabaseSync(":memory:");
  db.exec(
    "CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT NOT NULL)",
  );
  const auth = createAuth(db, "setup-code", {
    identity: true,
    secure: true,
    ownerEmail: "owner@example.test",
  });
  const fakeClient = {
    async begin() {
      return {
        url: "https://identity.example.test/api/auth/oauth2/authorize?state=state-123",
        state: "state-123",
        nonce: "nonce-123",
        verifier: "verifier-123",
      };
    },
    async complete(url, transaction) {
      assert.equal(transaction.state, "state-123");
      assert.equal(transaction.verifier, "verifier-123");
      assert.equal(new URL(url).searchParams.get("code"), "code-123");
      return {
        subject: "subject-123",
        email: "owner@example.test",
        name: "Mochi Owner",
        emailVerified: true,
      };
    },
  };
  const origin = new URL("https://mochi.example.com");
  const service = createIdentityService({
    config: {
      issuer: "https://identity.example.test/api/auth",
      clientId: "mochi-client",
      clientSecret: "secret",
      redirectUri: "https://mochi.example.com/api/auth/identity/callback",
      scopes: "openid profile email",
      ownerEmail: "owner@example.test",
    },
    publicOrigin: origin,
    db,
    auth,
    client: fakeClient,
  });

  const login = await service.login(
    new Request(
      "https://mochi.example.com/api/auth/identity/login?return_to=%2Fcommunity",
    ),
  );
  assert.equal(login.status, 302);
  assert.match(
    login.headers.get("location"),
    /^https:\/\/identity\.example\.test\/api\/auth\/oauth2\/authorize/,
  );
  const loginCookie = login.headers.getSetCookie().join("\n");
  assert.match(loginCookie, /mochi_oidc=state-123/);
  assert.match(loginCookie, /SameSite=Lax/);
  assert.match(loginCookie, /; Secure/);

  const wrongState = await service.callback(
    new Request(
      "https://mochi.example.com/api/auth/identity/callback?code=code-123&state=state-123",
      { headers: { cookie: "mochi_oidc=wrong-state" } },
    ),
  );
  assert.equal(wrongState.status, 302);
  assert.equal(
    wrongState.headers.get("location"),
    "https://mochi.example.com/local-auth?error=identity",
  );

  const callback = await service.callback(
    new Request(
      "https://mochi.example.com/api/auth/identity/callback?code=code-123&state=state-123",
      { headers: { cookie: "mochi_oidc=state-123" } },
    ),
  );
  assert.equal(callback.status, 302);
  assert.equal(
    callback.headers.get("location"),
    "https://mochi.example.com/community",
  );
  const cookies = callback.headers.getSetCookie();
  const sessionCookie = cookies
    .map((value) => value.split(";")[0])
    .find((value) => value.startsWith("mochi_session="));
  assert.ok(sessionCookie);
  assert.match(cookies.join("\n"), /mochi_session=.*; Secure/);
  assert.match(cookies.join("\n"), /mochi_oidc=;.*Max-Age=0/);
  const user = auth.identity(
    new Request("https://mochi.example.com/api/session", {
      headers: { cookie: sessionCookie },
    }),
  );
  assert.equal(user.email, "owner@example.test");
  assert.equal(user.admin, 1);
  assert.equal(
    db.prepare("SELECT value FROM settings WHERE key='ownerUserId'").get().value,
    user.id,
  );
});

test("identity return_to rejects backslash/off-origin redirects", async () => {
  const db = new DatabaseSync(":memory:");
  db.exec(
    "CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT NOT NULL)",
  );
  const auth = createAuth(db, "setup-code", { identity: true, secure: true });
  const client = {
    async begin() {
      return {
        url: "https://identity.example.test/api/auth/oauth2/authorize?state=state-1",
        state: "state-1",
        nonce: "nonce-1",
        verifier: "verifier-1",
      };
    },
    async complete() {
      return {
        subject: "subject-safe",
        email: "reader@example.test",
        name: "Reader",
        emailVerified: true,
      };
    },
  };
  const service = createIdentityService({
    config: {
      issuer: "https://identity.example.test/api/auth",
      clientId: "mochi-client",
      clientSecret: "secret",
      redirectUri: "https://mochi.example.com/api/auth/identity/callback",
      scopes: "openid profile email",
      ownerEmail: "",
    },
    publicOrigin: new URL("https://mochi.example.com"),
    db,
    auth,
    client,
  });
  for (const bad of [
    "/\\evil.example",
    "/\tevil",
    "//evil.example",
    "https://evil.example/",
  ]) {
    const login = await service.login(
      new Request(
        "https://mochi.example.com/api/auth/identity/login?return_to=" +
          encodeURIComponent(bad),
      ),
    );
    assert.equal(login.status, 302);
    const callback = await service.callback(
      new Request(
        "https://mochi.example.com/api/auth/identity/callback?code=code-1&state=state-1",
        { headers: { cookie: "mochi_oidc=state-1" } },
      ),
    );
    assert.equal(callback.status, 302);
    assert.equal(
      callback.headers.get("location"),
      "https://mochi.example.com/community",
      bad,
    );
  }
});

test("owner elevation requires a verified identity email", () => {
  const db = new DatabaseSync(":memory:");
  db.exec(
    "CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT NOT NULL)",
  );
  const auth = createAuth(db, "setup-code", {
    identity: true,
    secure: true,
    ownerEmail: "owner@example.test",
  });
  const unverified = auth.upsertIdentityUser({
    subject: "unverified-subject",
    email: "owner@example.test",
    name: "Unverified",
    emailVerified: false,
  });
  assert.equal(unverified.admin, 0);
  assert.equal(
    db.prepare("SELECT value FROM settings WHERE key='ownerUserId'").get(),
    undefined,
  );
  const again = auth.upsertIdentityUser({
    subject: "unverified-subject",
    email: "owner@example.test",
    name: "Unverified",
    emailVerified: false,
  });
  assert.equal(again.admin, 0);
  const verifiedDb = new DatabaseSync(":memory:");
  verifiedDb.exec(
    "CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT NOT NULL)",
  );
  const verifiedAuth = createAuth(verifiedDb, "setup-code", {
    identity: true,
    secure: true,
    ownerEmail: "owner@example.test",
  });
  const verified = verifiedAuth.upsertIdentityUser({
    subject: "verified-subject",
    email: "owner@example.test",
    name: "Owner",
    emailVerified: true,
  });
  assert.equal(verified.admin, 1);
  assert.equal(
    verifiedDb
      .prepare("SELECT value FROM settings WHERE key='ownerUserId'")
      .get().value,
    verified.id,
  );
});
