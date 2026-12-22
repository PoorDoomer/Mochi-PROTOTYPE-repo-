import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { startLocal } from "../server/local/index.mjs";
import { createAuth } from "../server/local/auth.mjs";

const digest = (value) => createHash("sha256").update(value).digest("hex");
const cookieOf = (response) => response.headers.get("set-cookie").split(";")[0];

test("local account lifecycle: password change, sessions, export, deletion and owner safeguard", async () => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), "mochi-lifecycle-"));
  let app;
  try {
    app = await startLocal({ dataDir, guardDns: false });
    const post = (pathName, data, cookie = "", origin = app.url) =>
      fetch(app.url + pathName, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(origin ? { Origin: origin } : {}),
          ...(cookie ? { Cookie: cookie } : {}),
        },
        body: JSON.stringify(data ?? {}),
      });
    const get = (pathName, cookie = "") =>
      fetch(app.url + pathName, {
        headers: cookie ? { Cookie: cookie } : {},
      });

    const ownerAccount = {
      name: "Local owner",
      email: "owner@example.com",
      password: "correct-horse-mochi-12",
      setupCode: app.setupCode,
    };
    const setup = await post("/api/local-auth/setup", ownerAccount);
    assert.equal(setup.status, 200);
    const ownerCookie = cookieOf(setup);

    const friendEmail = "friend@example.com";
    const friendOldPassword = "friend-correct-mochi-12";
    const friendNewPassword = "friend-brand-new-mochi-34";
    const registered = await post("/api/local-auth/register", {
      name: "Another friend",
      email: friendEmail,
      password: friendOldPassword,
    });
    assert.equal(registered.status, 200);
    const friendCookie1 = cookieOf(registered);
    const login2 = await post("/api/local-auth/login", {
      email: friendEmail,
      password: friendOldPassword,
    });
    assert.equal(login2.status, 200);
    const friendCookie2 = cookieOf(login2);
    const login3 = await post("/api/local-auth/login", {
      email: friendEmail,
      password: friendOldPassword,
    });
    assert.equal(login3.status, 200);
    const friendCookie3 = cookieOf(login3);

    // Authentication and same-origin CSRF protection apply to every new route.
    assert.equal((await get("/api/local-auth/sessions")).status, 401);
    assert.equal(
      (await get("/api/local-auth/account/export")).status,
      401,
    );
    assert.equal(
      (
        await post(
          "/api/local-auth/password",
          { currentPassword: friendOldPassword, newPassword: friendNewPassword },
        )
      ).status,
      401,
    );
    assert.equal(
      (
        await post(
          "/api/local-auth/password",
          { currentPassword: friendOldPassword, newPassword: friendNewPassword },
          friendCookie1,
          "https://evil.example",
        )
      ).status,
      403,
    );

    // Session listing exposes metadata only, never raw tokens.
    const listed = await get("/api/local-auth/sessions", friendCookie1);
    assert.equal(listed.status, 200);
    const listedText = await listed.text();
    const listedBody = JSON.parse(listedText);
    assert.equal(listedBody.sessions.length, 3);
    const token1 = friendCookie1.slice("mochi_session=".length);
    const token2 = friendCookie2.slice("mochi_session=".length);
    assert.ok(!listedText.includes(token1));
    assert.ok(!listedText.includes(token2));
    assert.ok(!listedText.includes(digest(token1)));
    for (const session of listedBody.sessions) {
      assert.equal(typeof session.id, "string");
      assert.ok(session.id.length >= 16);
      assert.equal(typeof session.createdAt, "number");
      assert.equal(typeof session.expiresAt, "number");
      assert.ok(session.expiresAt > session.createdAt);
      assert.equal(typeof session.current, "boolean");
    }
    assert.equal(
      listedBody.sessions.filter((session) => session.current).length,
      1,
    );
    const friendSession1 = listedBody.sessions.find((s) => s.current);
    const listed2 = await (
      await get("/api/local-auth/sessions", friendCookie2)
    ).json();
    const friendSession2 = listed2.sessions.find((s) => s.current);
    assert.ok(friendSession2 && friendSession2.id !== friendSession1.id);

    // Cross-account revocation is refused.
    const ownerSessions = await (
      await get("/api/local-auth/sessions", ownerCookie)
    ).json();
    assert.equal(ownerSessions.sessions.length, 1);
    const ownerSessionId = ownerSessions.sessions[0].id;
    assert.equal(
      (
        await post(
          "/api/local-auth/sessions/revoke",
          { id: ownerSessionId },
          friendCookie1,
        )
      ).status,
      404,
    );
    const ownerStill = await get("/api/session", ownerCookie);
    assert.equal((await ownerStill.json()).user.email, "owner@example.com");

    // Revoke one specific session, then all other sessions while keeping current.
    const revoked = await post(
      "/api/local-auth/sessions/revoke",
      { id: friendSession2.id },
      friendCookie1,
    );
    assert.equal(revoked.status, 200);
    assert.equal((await revoked.json()).revokedSessions, 1);
    assert.equal(
      (await (await get("/api/session", friendCookie2)).json()).user,
      null,
    );
    assert.equal(
      (await (await get("/api/session", friendCookie1)).json()).user.email,
      friendEmail,
    );
    const revokedOthers = await post(
      "/api/local-auth/sessions/revoke-others",
      {},
      friendCookie1,
    );
    assert.equal(revokedOthers.status, 200);
    assert.ok((await revokedOthers.json()).revokedSessions >= 1);
    assert.equal(
      (await (await get("/api/session", friendCookie3)).json()).user,
      null,
    );
    assert.equal(
      (await (await get("/api/session", friendCookie1)).json()).user.email,
      friendEmail,
    );

    // Password change verifies the current password, preserves the current
    // session and invalidates every other session.
    const login4 = await post("/api/local-auth/login", {
      email: friendEmail,
      password: friendOldPassword,
    });
    assert.equal(login4.status, 200);
    const friendCookie4 = cookieOf(login4);
    assert.equal(
      (
        await post(
          "/api/local-auth/password",
          {
            currentPassword: "wrong-password-123",
            newPassword: friendNewPassword,
          },
          friendCookie1,
        )
      ).status,
      401,
    );
    assert.equal(
      (
        await post(
          "/api/local-auth/password",
          { currentPassword: friendOldPassword, newPassword: "too-short" },
          friendCookie1,
        )
      ).status,
      400,
    );
    const changed = await post(
      "/api/local-auth/password",
      {
        currentPassword: friendOldPassword,
        newPassword: friendNewPassword,
      },
      friendCookie1,
    );
    assert.equal(changed.status, 200);
    assert.ok((await changed.json()).revokedSessions >= 1);
    assert.equal(
      (await (await get("/api/session", friendCookie1)).json()).user.email,
      friendEmail,
    );
    assert.equal(
      (await (await get("/api/session", friendCookie4)).json()).user,
      null,
    );
    assert.equal(
      (
        await post("/api/local-auth/login", {
          email: friendEmail,
          password: friendOldPassword,
        })
      ).status,
      401,
    );
    const loginNew = await post("/api/local-auth/login", {
      email: friendEmail,
      password: friendNewPassword,
    });
    assert.equal(loginNew.status, 200);
    const friendCookie5 = cookieOf(loginNew);
    assert.equal(
      (await (await get("/api/session", friendCookie5)).json()).user.email,
      friendEmail,
    );

    // Seed user-authored community content and user-bound rows for export/delete.
    const friendUser = (await (await get("/api/session", friendCookie1)).json())
      .user;
    const thread = await post(
      "/api/forum",
      {
        title: "Friend discussion survives",
        body: "Friend thread body marker that stays readable.",
        mediaId: "isbn:9781234567890",
      },
      friendCookie1,
    );
    assert.equal(thread.status, 201);
    const { id: threadId } = await thread.json();
    const reply = await post(
      `/api/forum/${threadId}/replies`,
      { body: "Friend reply marker stays readable." },
      friendCookie1,
    );
    assert.equal(reply.status, 201);
    assert.equal(
      (await post(`/api/forum/${threadId}/vote`, {}, friendCookie1)).status,
      200,
    );
    assert.equal(
      (
        await post(
          `/api/forum/${threadId}/report`,
          { reason: "A valid report marker." },
          friendCookie1,
        )
      ).status,
      200,
    );
    assert.equal(
      (
        await post(
          "/api/forum/subscriptions",
          { id: threadId, follow: true },
          friendCookie1,
        )
      ).status,
      200,
    );
    const raw = new DatabaseSync(path.join(dataDir, "mochi.sqlite"));
    raw.exec("PRAGMA busy_timeout=5000");
    raw
      .prepare(
        "INSERT INTO workspaces(user_id,version,payload,updated_at) VALUES(?,?,?,?)",
      )
      .run(
        friendUser.id,
        2,
        JSON.stringify({ note: "workspace-export-marker" }),
        "2026-12-22T00:00:00.000Z",
      );
    raw
      .prepare(
        "INSERT INTO connections(id,user_id,provider,payload) VALUES(?,?,?,?)",
      )
      .run(
        friendUser.id + ":opds",
        friendUser.id,
        "opds",
        "CIPHERTEXT_MARKER_must_not_leak",
      );
    raw
      .prepare(
        "INSERT INTO user_bans(user_id,name,reason,created_at) VALUES(?,?,?,?)",
      )
      .run(friendUser.id, "Another friend", "test", "2026-12-22T00:00:00.000Z");
    raw
      .prepare("INSERT INTO settings(key,value) VALUES(?,?)")
      .run(
        "forum-session:friend-device",
        JSON.stringify({
          user: { id: friendUser.id, name: friendUser.name },
          expires: Date.now() + 86400000,
        }),
      );
    raw
      .prepare("INSERT INTO settings(key,value) VALUES(?,?)")
      .run(
        "pair:friend-code",
        JSON.stringify({
          user: { id: friendUser.id, name: friendUser.name },
          expires: Date.now() + 300000,
        }),
      );
    const storedFriend = raw
      .prepare("SELECT salt,password FROM local_accounts WHERE id=?")
      .get(friendUser.id);
    raw.close();

    const exportedResponse = await get(
      "/api/local-auth/account/export",
      friendCookie1,
    );
    assert.equal(exportedResponse.status, 200);
    const exportText = await exportedResponse.text();
    const exported = JSON.parse(exportText);
    assert.equal(exported.format, "mochi-account-export");
    assert.equal(exported.version, 1);
    assert.equal(exported.account.id, friendUser.id);
    assert.equal(exported.account.email, friendEmail);
    assert.equal(exported.account.authMode, "local");
    assert.equal(exported.workspace.version, 2);
    assert.equal(exported.workspace.snapshot.note, "workspace-export-marker");
    assert.deepEqual(exported.connections, ["opds"]);
    assert.deepEqual(exported.subscriptions, [threadId]);
    assert.equal(exported.activity.threads, 1);
    assert.equal(exported.activity.replies, 1);
    assert.equal(exported.activity.votes, 1);
    assert.equal(exported.activity.reports, 1);
    assert.ok(!exportText.includes(storedFriend.salt));
    assert.ok(!exportText.includes(storedFriend.password));
    assert.ok(!exportText.includes("CIPHERTEXT_MARKER"));
    assert.ok(!exportText.includes(token1));
    assert.ok(!exportText.includes("mochi_session"));

    // The configured owner cannot be deleted through the self-service route.
    const ownerDelete = await post(
      "/api/local-auth/account/delete",
      { password: ownerAccount.password },
      ownerCookie,
    );
    assert.equal(ownerDelete.status, 409);
    assert.match((await ownerDelete.json()).error, /owner/i);
    assert.equal(
      (await (await get("/api/session", ownerCookie)).json()).user.email,
      "owner@example.com",
    );
    assert.equal(
      (await (await get("/api/local-auth/status")).json()).configured,
      true,
    );

    // Deletion needs the right password and clears the account's session.
    const wrongDelete = await post(
      "/api/local-auth/account/delete",
      { password: "wrong-friend-password" },
      friendCookie1,
    );
    assert.equal(wrongDelete.status, 401);
    assert.equal(
      (await (await get("/api/session", friendCookie1)).json()).user.email,
      friendEmail,
    );
    const deleted = await post(
      "/api/local-auth/account/delete",
      { password: friendNewPassword },
      friendCookie1,
    );
    assert.equal(deleted.status, 200);
    assert.match(deleted.headers.get("set-cookie"), /mochi_session=;.*Max-Age=0/);
    assert.equal(
      (await (await get("/api/session", friendCookie1)).json()).user,
      null,
    );
    assert.equal(
      (await (await get("/api/session", friendCookie5)).json()).user,
      null,
    );
    assert.equal(
      (
        await post("/api/local-auth/login", {
          email: friendEmail,
          password: friendNewPassword,
        })
      ).status,
      401,
    );

    // Shared discussions remain readable but are detached from the deleted user.
    const publicThread = await (
      await get(`/api/forum/${threadId}`)
    ).json();
    assert.equal(publicThread.thread.author, "Deleted member");
    assert.ok(
      publicThread.thread.body.includes("Friend thread body marker"),
    );
    assert.equal(publicThread.replies.length, 1);
    assert.equal(publicThread.replies[0].author, "Deleted member");
    assert.ok(publicThread.replies[0].body.includes("Friend reply marker"));

    const check = new DatabaseSync(path.join(dataDir, "mochi.sqlite"), {
      readOnly: true,
    });
    try {
      assert.equal(
        check
          .prepare("SELECT COUNT(*) AS c FROM local_accounts WHERE id=?")
          .get(friendUser.id).c,
        0,
      );
      assert.equal(
        check
          .prepare("SELECT COUNT(*) AS c FROM local_accounts WHERE email=?")
          .get("owner@example.com").c,
        1,
      );
      for (const [table, column] of [
        ["local_sessions", "user_id"],
        ["local_identities", "user_id"],
        ["connections", "user_id"],
        ["workspaces", "user_id"],
        ["subscriptions", "user_id"],
        ["votes", "user_id"],
        ["reports", "user_id"],
        ["user_bans", "user_id"],
        ["profiles", "id"],
      ])
        assert.equal(
          check
            .prepare(
              'SELECT COUNT(*) AS c FROM "' +
                table +
                '" WHERE "' +
                column +
                '"=?',
            )
            .get(friendUser.id).c,
          0,
          table + " must be deleted for the account",
        );
      assert.equal(
        check
          .prepare(
            "SELECT COUNT(*) AS c FROM settings WHERE key IN ('forum-session:friend-device','pair:friend-code')",
          )
          .get().c,
        0,
        "paired device sessions must be revoked",
      );
      const threadRow = check
        .prepare("SELECT author,author_id,body FROM threads WHERE id=?")
        .get(threadId);
      assert.equal(threadRow.author, "Deleted member");
      assert.equal(threadRow.author_id, "deleted");
      assert.ok(threadRow.body.includes("Friend thread body marker"));
      const replyRow = check
        .prepare("SELECT author,author_id,body FROM replies WHERE thread_id=?")
        .get(threadId);
      assert.equal(replyRow.author, "Deleted member");
      assert.equal(replyRow.author_id, "deleted");
      assert.ok(replyRow.body.includes("Friend reply marker"));
    } finally {
      check.close();
    }
  } finally {
    await app?.close();
    await rm(dataDir, { recursive: true, force: true });
  }
});

test("existing legacy local_sessions rows are upgraded with metadata and stay usable", async () => {
  const db = new DatabaseSync(":memory:");
  db.exec(
    "CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT NOT NULL);" +
      "CREATE TABLE local_accounts(id TEXT PRIMARY KEY,name TEXT NOT NULL,email TEXT UNIQUE NOT NULL,salt TEXT NOT NULL,password TEXT NOT NULL,admin INTEGER NOT NULL DEFAULT 0);" +
      "CREATE TABLE local_sessions(token TEXT PRIMARY KEY,user_id TEXT NOT NULL,expires INTEGER NOT NULL);",
  );
  const rawToken = "a".repeat(64);
  const expires = Date.now() + 604800000;
  db.prepare("INSERT INTO local_accounts VALUES(?,?,?,?,?,?)").run(
    "legacy-user",
    "Legacy Reader",
    "legacy@example.com",
    "salt",
    "00".repeat(64),
    0,
  );
  db.prepare("INSERT INTO local_sessions VALUES(?,?,?)").run(
    digest(rawToken),
    "legacy-user",
    expires,
  );

  const auth = createAuth(db, "setup-code");
  const request = new Request(
    "https://mochi.example.test/api/local-auth/sessions",
    { headers: { cookie: "mochi_session=" + rawToken } },
  );
  assert.equal(auth.identity(request).email, "legacy@example.com");
  const response = await auth.handle(request);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.sessions.length, 1);
  assert.equal(typeof body.sessions[0].id, "string");
  assert.ok(body.sessions[0].id.length >= 16);
  assert.equal(body.sessions[0].expiresAt, expires);
  assert.ok(body.sessions[0].createdAt > 0);
  assert.equal(body.sessions[0].current, true);
  const row = db
    .prepare("SELECT id,created FROM local_sessions WHERE token=?")
    .get(digest(rawToken));
  assert.ok(row.id);
  assert.ok(row.created > 0);
  db.close();
});

test("local account lifecycle routes are refused in external identity mode", async () => {
  const db = new DatabaseSync(":memory:");
  db.exec(
    "CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT NOT NULL)",
  );
  const auth = createAuth(db, "setup-code", {
    identity: true,
    secure: true,
  });
  const origin = "https://mochi.example.com";
  for (const [method, pathName] of [
    ["GET", "/api/local-auth/sessions"],
    ["GET", "/api/local-auth/account/export"],
    ["POST", "/api/local-auth/password"],
    ["POST", "/api/local-auth/sessions/revoke"],
    ["POST", "/api/local-auth/sessions/revoke-others"],
    ["POST", "/api/local-auth/account/delete"],
  ]) {
    const response = await auth.handle(
      new Request(origin + pathName, {
        method,
        headers: {
          origin,
          ...(method === "POST"
            ? { "content-type": "application/json" }
            : {}),
        },
        ...(method === "POST" ? { body: "{}" } : {}),
      }),
    );
    assert.equal(response.status, 403, method + " " + pathName);
  }
  db.close();
});
