import { scrypt, randomBytes, timingSafeEqual, createHash } from "node:crypto";
import { promisify } from "node:util";
import { body, json } from "../security.mjs";

const derive = promisify(scrypt);
const digest = (value) => createHash("sha256").update(value).digest("hex");
const SESSION_TTL = 604800000;
const DELETED_AUTHOR = "Deleted member";
const safeTextEqual = (left, right) => {
  const a = Buffer.from(String(left ?? "")),
    b = Buffer.from(String(right ?? ""));
  return a.length === b.length && timingSafeEqual(a, b);
};

/**
 * Local/desktop sessions plus optional external-identity session creation.
 * Password verification is only used when no external identity provider is
 * configured; public deployments delegate sign-in to the OIDC service.
 *
 * Local account lifecycle policy:
 * - Passwords are 12-256 characters and stored as salted scrypt verifiers.
 * - Session rows store only a SHA-256 digest of the bearer cookie and expose a
 *   separate random session id plus created/expiry metadata to their owner.
 * - Account export returns only the caller's profile, workspace metadata,
 *   connection provider names, subscriptions and activity counts. Password
 *   hashes/salts and raw or hashed session tokens are never included.
 * - Account deletion requires password confirmation. The configured local
 *   owner/admin is refused because removing the only owner would brick the
 *   instance; non-owner deletion removes user-bound rows and anonymizes forum
 *   threads/replies to "Deleted member" so shared discussions stay readable.
 */
export function createAuth(db, setupCode, options = {}) {
  const secure = !!options.secure;
  const identityMode = !!options.identity;
  const allowRegistration = options.allowRegistration !== false;
  const inviteCode =
    typeof options.inviteCode === "string" ? options.inviteCode : "";
  const ownerEmail =
    typeof options.ownerEmail === "string"
      ? options.ownerEmail.trim().toLowerCase()
      : "";
  db.exec(
    "CREATE TABLE IF NOT EXISTS local_accounts(id TEXT PRIMARY KEY,name TEXT NOT NULL,email TEXT UNIQUE NOT NULL,salt TEXT NOT NULL,password TEXT NOT NULL,admin INTEGER NOT NULL DEFAULT 0); CREATE TABLE IF NOT EXISTS local_sessions(token TEXT PRIMARY KEY,user_id TEXT NOT NULL,expires INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS local_identities(subject TEXT PRIMARY KEY,user_id TEXT NOT NULL,email TEXT NOT NULL,name TEXT NOT NULL,updated_at INTEGER NOT NULL); CREATE INDEX IF NOT EXISTS local_identities_user ON local_identities(user_id);",
  );
  // Evolve pre-existing local_sessions tables in place instead of relying on a
  // drizzle migration (these auth tables are created at runtime, after
  // migrations). Existing rows stay valid and are backfilled with metadata.
  const sessionColumns = new Set(
    db
      .prepare("PRAGMA table_info(local_sessions)")
      .all()
      .map((row) => String(row.name)),
  );
  if (!sessionColumns.has("id"))
    db.exec("ALTER TABLE local_sessions ADD COLUMN id TEXT");
  if (!sessionColumns.has("created"))
    db.exec("ALTER TABLE local_sessions ADD COLUMN created INTEGER");
  const legacySessions = db
    .prepare(
      "SELECT token,expires FROM local_sessions WHERE id IS NULL OR created IS NULL",
    )
    .all();
  for (const row of legacySessions) {
    db.prepare(
      "UPDATE local_sessions SET id=COALESCE(id,?),created=COALESCE(created,?) WHERE token=?",
    ).run(
      randomBytes(12).toString("hex"),
      Math.max(0, Number(row.expires || 0) - SESSION_TTL),
      row.token,
    );
  }
  db.exec(
    "CREATE UNIQUE INDEX IF NOT EXISTS local_sessions_id ON local_sessions(id); CREATE INDEX IF NOT EXISTS local_sessions_user ON local_sessions(user_id);",
  );
  const attempts = new Map();
  const configured = () =>
    !!db.prepare("SELECT id FROM local_accounts WHERE admin=1").get();
  const tableExists = (name) =>
    Boolean(
      db
        .prepare(
          "SELECT 1 AS ok FROM sqlite_master WHERE type='table' AND name=?",
        )
        .get(name),
    );
  // Forum pairing/device sessions are stored as JSON settings values keyed by
  // token digest; revoke every row whose embedded user id belongs to this user.
  function revokeDeviceSessions(userId) {
    if (!tableExists("settings")) return 0;
    const rows = db
      .prepare(
        "SELECT key,value FROM settings WHERE key GLOB 'pair:*' OR key GLOB 'forum-session:*'",
      )
      .all();
    const remove = db.prepare("DELETE FROM settings WHERE key=?");
    let removed = 0;
    for (const row of rows) {
      let value;
      try {
        value = JSON.parse(row.value);
      } catch {
        continue;
      }
      if (value?.user?.id === userId) {
        remove.run(row.key);
        removed++;
      }
    }
    return removed;
  }
  const cookie = (token, clear = false) =>
    `mochi_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${
      clear ? 0 : 604800
    }${secure ? "; Secure" : ""}`;
  const tokenFrom = (req) =>
    (req.headers.get("cookie") || "")
      .split(";")
      .map((s) => s.trim())
      .find((s) => s.startsWith("mochi_session="))
      ?.slice(14) || "";
  function currentSession(req) {
    const token = tokenFrom(req);
    if (!token || token.length !== 64) return null;
    const tokenHash = digest(token);
    const row = db
      .prepare(
        "SELECT s.id AS session_id,s.created AS session_created,s.expires AS session_expires,a.id,a.name,a.email,a.admin FROM local_sessions s JOIN local_accounts a ON a.id=s.user_id WHERE s.token=? AND s.expires>?",
      )
      .get(tokenHash, Date.now());
    if (!row) return null;
    return {
      tokenHash,
      user: { id: row.id, name: row.name, email: row.email, admin: row.admin },
      session: {
        id: row.session_id || null,
        created:
          row.session_created ??
          Math.max(0, Number(row.session_expires) - SESSION_TTL),
        expires: Number(row.session_expires),
      },
    };
  }
  const identity = (req) => currentSession(req)?.user || null;
  const status = () => ({
    configured: identityMode ? true : configured(),
    mode: identityMode ? "identity" : "local",
    ...(identityMode
      ? {}
      : {
          registrationEnabled: allowRegistration,
          inviteRequired: Boolean(inviteCode),
        }),
  });
  function consume(key, limit, now) {
    const recent = (attempts.get(key) || []).filter((at) => at > now - 60000);
    if (recent.length >= limit) {
      attempts.set(key, recent);
      return false;
    }
    recent.push(now);
    attempts.set(key, recent);
    if (attempts.size > 5000) {
      for (const [bucket, entries] of attempts) {
        if (!entries.some((at) => at > now - 60000)) attempts.delete(bucket);
      }
    }
    return true;
  }
  async function verifyPassword(user, password) {
    const salt = user?.salt || "no-such-user-salt";
    const hash = await derive(password, salt, 64);
    const expected =
      typeof user?.password === "string" && user.password
        ? Buffer.from(user.password, "hex")
        : null;
    return (
      !!expected &&
      expected.length === hash.length &&
      timingSafeEqual(hash, expected)
    );
  }
  function issueSession(user) {
    const token = randomBytes(32).toString("hex");
    const now = Date.now();
    const id = randomBytes(12).toString("hex");
    db.prepare("DELETE FROM local_sessions WHERE expires<?").run(now);
    db.prepare(
      "INSERT INTO local_sessions(token,user_id,expires,id,created) VALUES(?,?,?,?,?)",
    ).run(digest(token), user.id, now + SESSION_TTL, id, now);
    return { token, id, cookie: cookie(token) };
  }
  function listSessions(req) {
    const current = currentSession(req);
    if (!current)
      return json({ error: "Sign in to manage your local account." }, 401);
    const rows = db
      .prepare(
        "SELECT id,created,expires,token FROM local_sessions WHERE user_id=? AND expires>? ORDER BY created DESC, expires DESC",
      )
      .all(current.user.id, Date.now());
    return json({
      sessions: rows.map((row) => ({
        id: row.id,
        createdAt: Number(
          row.created ?? Math.max(0, Number(row.expires) - SESSION_TTL),
        ),
        expiresAt: Number(row.expires),
        current: row.token === current.tokenHash,
      })),
    });
  }
  function exportAccount(req) {
    const current = currentSession(req);
    if (!current)
      return json({ error: "Sign in to export your local account." }, 401);
    const user = db
      .prepare("SELECT id,name,email,admin FROM local_accounts WHERE id=?")
      .get(current.user.id);
    if (!user) return json({ error: "Account not found." }, 404);
    let workspace = null;
    if (tableExists("workspaces")) {
      const row = db
        .prepare(
          "SELECT version,payload,updated_at FROM workspaces WHERE user_id=?",
        )
        .get(user.id);
      if (row) {
        let snapshot = null;
        try {
          snapshot = JSON.parse(row.payload);
        } catch {
          snapshot = null;
        }
        workspace = {
          version: row.version,
          updatedAt: row.updated_at,
          snapshot,
        };
      }
    }
    const providers = tableExists("connections")
      ? db
          .prepare(
            "SELECT provider FROM connections WHERE user_id=? ORDER BY provider",
          )
          .all(user.id)
          .map((row) => row.provider)
      : [];
    const subscriptions = tableExists("subscriptions")
      ? db
          .prepare(
            "SELECT thread_id FROM subscriptions WHERE user_id=? ORDER BY thread_id",
          )
          .all(user.id)
          .map((row) => row.thread_id)
      : [];
    const countOwned = (table, column) =>
      tableExists(table)
        ? Number(
            db
              .prepare(
                'SELECT COUNT(*) AS c FROM "' +
                  table +
                  '" WHERE "' +
                  column +
                  '"=?',
              )
              .get(user.id).c,
          )
        : 0;
    return json({
      format: "mochi-account-export",
      version: 1,
      exportedAt: new Date().toISOString(),
      account: {
        id: user.id,
        name: user.name,
        email: user.email,
        admin: Boolean(user.admin),
        authMode: "local",
      },
      workspace,
      connections: providers,
      subscriptions,
      activity: {
        threads: countOwned("threads", "author_id"),
        replies: countOwned("replies", "author_id"),
        votes: countOwned("votes", "user_id"),
        reports: countOwned("reports", "user_id"),
      },
    });
  }
  async function changePassword(req, current, clientIp) {
    const now = Date.now();
    if (
      !consume(`ip|${clientIp}|password`, 20, now) ||
      !consume(`user|${current.user.id}|password`, 10, now)
    )
      return json({ error: "Too many attempts. Try again in a minute." }, 429);
    const p = await body(req);
    const currentPassword =
      typeof p.currentPassword === "string" ? p.currentPassword : "";
    const newPassword =
      typeof p.newPassword === "string" ? p.newPassword : "";
    if (!currentPassword || currentPassword.length > 256)
      return json({ error: "Enter your current password." }, 400);
    if (newPassword.length < 12 || newPassword.length > 256)
      return json(
        { error: "Use a new password of 12-256 characters." },
        400,
      );
    if (newPassword === currentPassword)
      return json(
        { error: "Choose a password that is different from your current one." },
        400,
      );
    const user = db
      .prepare("SELECT id,salt,password,admin FROM local_accounts WHERE id=?")
      .get(current.user.id);
    if (!user || !(await verifyPassword(user, currentPassword)))
      return json({ error: "Current password is incorrect." }, 401);
    if (
      !db
        .prepare("SELECT 1 AS ok FROM local_sessions WHERE token=? AND expires>?")
        .get(current.tokenHash, Date.now())
    )
      return json({ error: "Your session ended. Please sign in again." }, 401);
    const salt = randomBytes(16).toString("hex");
    const hash = (await derive(newPassword, salt, 64)).toString("hex");
    db.exec("BEGIN IMMEDIATE");
    try {
      db.prepare(
        "UPDATE local_accounts SET salt=?,password=? WHERE id=?",
      ).run(salt, hash, user.id);
      const result = db
        .prepare("DELETE FROM local_sessions WHERE user_id=? AND token<>?")
        .run(user.id, current.tokenHash);
      const deviceRevoked = revokeDeviceSessions(user.id);
      db.exec("COMMIT");
      return json({
        ok: true,
        revokedSessions: Number(result.changes || 0) + deviceRevoked,
      });
    } catch (e) {
      try {
        db.exec("ROLLBACK");
      } catch {}
      throw e;
    }
  }
  async function revokeSession(req, current, clientIp) {
    const now = Date.now();
    if (!consume(`ip|${clientIp}|sessions/revoke`, 60, now))
      return json({ error: "Too many attempts. Try again in a minute." }, 429);
    const p = await body(req);
    const id = typeof p.id === "string" ? p.id.trim() : "";
    if (!id || id.length > 64)
      return json({ error: "Choose a session to revoke." }, 400);
    const target = db
      .prepare(
        "SELECT token FROM local_sessions WHERE id=? AND user_id=? AND expires>?",
      )
      .get(id, current.user.id, Date.now());
    if (!target)
      return json({ error: "That session was not found." }, 404);
    const currentRevoked = target.token === current.tokenHash;
    const result = db
      .prepare("DELETE FROM local_sessions WHERE id=? AND user_id=?")
      .run(id, current.user.id);
    const r = json({
      ok: true,
      revokedSessions: Number(result.changes || 0),
      currentRevoked,
    });
    if (currentRevoked) r.headers.set("Set-Cookie", cookie("", true));
    return r;
  }
  function revokeOtherSessions(req, clientIp) {
    const current = currentSession(req);
    if (!current)
      return json({ error: "Sign in to manage your local account." }, 401);
    const now = Date.now();
    if (!consume(`ip|${clientIp}|sessions/revoke-others`, 60, now))
      return json({ error: "Too many attempts. Try again in a minute." }, 429);
    const result = db
      .prepare("DELETE FROM local_sessions WHERE user_id=? AND token<>?")
      .run(current.user.id, current.tokenHash);
    return json({ ok: true, revokedSessions: Number(result.changes || 0) });
  }
  async function deleteAccount(req, current, clientIp) {
    const now = Date.now();
    if (
      !consume(`ip|${clientIp}|account/delete`, 10, now) ||
      !consume(`user|${current.user.id}|account/delete`, 5, now)
    )
      return json({ error: "Too many attempts. Try again in a minute." }, 429);
    const p = await body(req);
    const password = typeof p.password === "string" ? p.password : "";
    if (!password || password.length > 256)
      return json(
        { error: "Enter your password to confirm account deletion." },
        400,
      );
    const user = db
      .prepare("SELECT id,salt,password,admin FROM local_accounts WHERE id=?")
      .get(current.user.id);
    if (!user) return json({ error: "Account not found." }, 404);
    let ownerId = null;
    if (tableExists("settings")) {
      const owner = db
        .prepare("SELECT value FROM settings WHERE key='ownerUserId'")
        .get();
      ownerId = owner?.value || null;
    }
    if (user.admin || ownerId === user.id)
      return json(
        {
          error:
            "The configured local owner account cannot be deleted while it owns this Mochi instance.",
        },
        409,
      );
    if (!(await verifyPassword(user, password)))
      return json({ error: "Password is incorrect." }, 401);
    db.exec("BEGIN IMMEDIATE");
    try {
      // Keep shared discussions readable, but detach them from the deleted
      // person. User-bound credentials, sync data and moderation records go.
      if (tableExists("threads"))
        db.prepare(
          "UPDATE threads SET author=?,author_id=? WHERE author_id=?",
        ).run(DELETED_AUTHOR, "deleted", user.id);
      if (tableExists("replies"))
        db.prepare(
          "UPDATE replies SET author=?,author_id=? WHERE author_id=?",
        ).run(DELETED_AUTHOR, "deleted", user.id);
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
        if (tableExists(table))
          db.prepare(
            'DELETE FROM "' + table + '" WHERE "' + column + '"=?',
          ).run(user.id);
      if (tableExists("rate_limits"))
        db.prepare("DELETE FROM rate_limits WHERE key=?").run("forum:" + user.id);
      revokeDeviceSessions(user.id);
      db.prepare("DELETE FROM local_accounts WHERE id=?").run(user.id);
      db.exec("COMMIT");
    } catch (e) {
      try {
        db.exec("ROLLBACK");
      } catch {}
      throw e;
    }
    const r = json({ ok: true });
    r.headers.set("Set-Cookie", cookie("", true));
    return r;
  }
  function upsertIdentityUser(profile) {
    const subject = String(profile?.subject || "").trim().slice(0, 255);
    const email = String(profile?.email || "").trim().toLowerCase();
    const name = String(profile?.name || "")
      .trim()
      .slice(0, 80) || email.split("@")[0]?.slice(0, 80) || "Mochi friend";
    if (!subject) throw Error("Identity profile is missing a subject.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254)
      throw Error("Identity profile is missing a valid email.");
    if (name.length < 2) throw Error("Identity profile is missing a display name.");
    const verifiedOwnerEmail =
      Boolean(ownerEmail) &&
      profile?.emailVerified === true &&
      email === ownerEmail;
    let user = db
      .prepare(
        "SELECT a.id,a.name,a.email,a.admin FROM local_identities i JOIN local_accounts a ON a.id=i.user_id WHERE i.subject=?",
      )
      .get(subject);
    if (!user) {
      if (!allowRegistration && !verifiedOwnerEmail)
        throw Error("New account registration is disabled on this server.");
      const conflict = db
        .prepare("SELECT id FROM local_accounts WHERE email=?")
        .get(email);
      if (conflict)
        throw Error(
          "An account with this email already exists. Contact the site owner.",
        );
      const id = "identity:" + subject;
      const admin = verifiedOwnerEmail ? 1 : 0;
      db.prepare("INSERT INTO local_accounts VALUES(?,?,?,?,?,?)").run(
        id,
        name,
        email,
        "",
        "",
        admin,
      );
      db.prepare("INSERT INTO local_identities VALUES(?,?,?,?,?)").run(
        subject,
        id,
        email,
        name,
        Date.now(),
      );
      user = { id, name, email, admin };
    } else {
      if (name !== user.name)
        db.prepare("UPDATE local_accounts SET name=? WHERE id=?").run(
          name,
          user.id,
        );
      if (email !== user.email) {
        const conflict = db
          .prepare("SELECT id FROM local_accounts WHERE email=? AND id<>?")
          .get(email, user.id);
        if (!conflict) {
          db.prepare("UPDATE local_accounts SET email=? WHERE id=?").run(
            email,
            user.id,
          );
          user.email = email;
        }
      }
      user.name = name;
      db.prepare(
        "UPDATE local_identities SET email=?,name=?,updated_at=? WHERE subject=?",
      ).run(email, name, Date.now(), subject);
    }
    if (verifiedOwnerEmail) {
      const currentOwner = db
        .prepare("SELECT value FROM settings WHERE key='ownerUserId'")
        .get();
      if (!currentOwner) {
        db.prepare(
          "INSERT INTO settings(key,value) VALUES('ownerUserId',?)",
        ).run(user.id);
        db.prepare("UPDATE local_accounts SET admin=1 WHERE id=?").run(user.id);
        user.admin = 1;
      } else if (currentOwner.value === user.id) {
        if (!user.admin)
          db.prepare("UPDATE local_accounts SET admin=1 WHERE id=?").run(
            user.id,
          );
        user.admin = 1;
      }
    }
    return user;
  }
  async function handle(req, context = {}) {
    const url = new URL(req.url);
    const route = url.pathname.startsWith("/api/local-auth/")
      ? url.pathname.slice("/api/local-auth/".length)
      : url.pathname.split("/").pop();
    const action = route.split("/").pop();
    if (route === "status" && req.method === "GET") return json(status());
    const isSessionList = route === "sessions" && req.method === "GET";
    const isAccountExport =
      route === "account/export" && req.method === "GET";
    if (!isSessionList && !isAccountExport && req.method !== "POST")
      return json({ error: "Method not allowed." }, 405);
    if (
      req.method === "POST" &&
      req.headers.get("origin") !== url.origin &&
      !(url.hostname === "127.0.0.1" && !req.headers.get("origin"))
    )
      return json({ error: "Sign in from the local Mochi app." }, 403);
    if (action === "logout") {
      db.prepare("DELETE FROM local_sessions WHERE token=?").run(
        digest(tokenFrom(req)),
      );
      const r = json({ ok: true });
      r.headers.set("Set-Cookie", cookie("", true));
      return r;
    }
    if (identityMode)
      return json(
        { error: "Sign in through the configured identity provider." },
        403,
      );
    if (isSessionList) return listSessions(req);
    if (isAccountExport) return exportAccount(req);
    if (route === "sessions" || route === "account/export")
      return json({ error: "Method not allowed." }, 405);
    const clientIp =
      typeof context.clientIp === "string" ? context.clientIp : "unknown";
    if (
      route === "password" ||
      route === "sessions/revoke" ||
      route === "sessions/revoke-others" ||
      route === "account/delete"
    ) {
      const current = currentSession(req);
      if (!current)
        return json({ error: "Sign in to manage your local account." }, 401);
      if (route === "password") return changePassword(req, current, clientIp);
      if (route === "sessions/revoke")
        return revokeSession(req, current, clientIp);
      if (route === "sessions/revoke-others")
        return revokeOtherSessions(req, clientIp);
      return deleteAccount(req, current, clientIp);
    }
    const p = await body(req),
      email =
        typeof p.email === "string" ? p.email.trim().toLowerCase() : "",
      password = typeof p.password === "string" ? p.password : "";
    const now = Date.now();
    const ipAllowed = consume(
      `ip|${clientIp}|${action}`,
      action === "setup" ? 10 : 20,
      now,
    );
    const emailAllowed =
      !email ||
      consume(
        `email|${email}|${action}`,
        action === "setup" ? 5 : 8,
        now,
      );
    if (!ipAllowed || !emailAllowed)
      return json({ error: "Too many attempts. Try again in a minute." }, 429);
    if (
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      email.length > 254 ||
      password.length < 12 ||
      password.length > 256
    )
      return json(
        { error: "Use a valid email and a password of 12-256 characters." },
        400,
      );
    let user;
    if (action === "setup" || action === "register") {
      if (action === "setup") {
        if (
          configured() ||
          typeof p.setupCode !== "string" ||
          !safeTextEqual(p.setupCode, setupCode)
        )
          return json(
            {
              error:
                "Owner setup is unavailable or the startup code is incorrect.",
            },
            403,
          );
      }
      if (action === "register") {
        if (!configured())
          return json({ error: "The owner must finish setup first." }, 403);
        if (!allowRegistration)
          return json(
            { error: "New account registration is disabled on this server." },
            403,
          );
        if (inviteCode && !safeTextEqual(p.inviteCode, inviteCode))
          return json({ error: "A valid invite code is required." }, 403);
      }
      const name = typeof p.name === "string" ? p.name.trim().slice(0, 80) : "";
      if (name.length < 2)
        return json({ error: "Choose a name of at least 2 characters." }, 400);
      const salt = randomBytes(16).toString("hex"),
        hash = (await derive(password, salt, 64)).toString("hex");
      // Check again after the asynchronous password hash to prevent concurrent owner claims.
      if (action === "setup" && configured())
        return json(
          { error: "Owner access has already been configured." },
          403,
        );
      try {
        db.prepare("INSERT INTO local_accounts VALUES(?,?,?,?,?,?)").run(
          crypto.randomUUID(),
          name,
          email,
          salt,
          hash,
          action === "setup" ? 1 : 0,
        );
      } catch {
        return json(
          { error: "An account with this email already exists." },
          409,
        );
      }
      user = db
        .prepare("SELECT * FROM local_accounts WHERE email=?")
        .get(email);
      if (user.admin)
        db.prepare(
          "INSERT INTO settings(key,value) VALUES('ownerUserId',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        ).run(user.id);
    } else if (action === "login") {
      user = db
        .prepare("SELECT * FROM local_accounts WHERE email=?")
        .get(email);
      if (!(await verifyPassword(user, password)))
        return json({ error: "Email or password is incorrect." }, 401);
    } else return json({ error: "Unknown sign-in action." }, 404);
    const session = issueSession(user);
    const r = json({ ok: true });
    r.headers.set("Set-Cookie", session.cookie);
    return r;
  }
  return {
    identity,
    handle,
    configured,
    status,
    identityMode,
    issueSession,
    upsertIdentityUser,
    cookie,
  };
}
