import { scrypt, randomBytes, timingSafeEqual, createHash } from "node:crypto";
import { promisify } from "node:util";
import { body, json } from "../security.mjs";

const derive = promisify(scrypt);
const digest = (value) => createHash("sha256").update(value).digest("hex");
const safeTextEqual = (left, right) => {
  const a = Buffer.from(String(left ?? "")),
    b = Buffer.from(String(right ?? ""));
  return a.length === b.length && timingSafeEqual(a, b);
};

/**
 * Local/desktop sessions plus optional external-identity session creation.
 * Password verification is only used when no external identity provider is
 * configured; public deployments delegate sign-in to the OIDC service.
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
  const attempts = new Map();
  const configured = () =>
    !!db.prepare("SELECT id FROM local_accounts WHERE admin=1").get();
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
  const identity = (req) => {
    const token = tokenFrom(req);
    if (!token || token.length !== 64) return null;
    return (
      db
        .prepare(
          "SELECT a.id,a.name,a.email,a.admin FROM local_sessions s JOIN local_accounts a ON a.id=s.user_id WHERE s.token=? AND s.expires>?",
        )
        .get(digest(token), Date.now()) || null
    );
  };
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
  function issueSession(user) {
    const token = randomBytes(32).toString("hex");
    const now = Date.now();
    db.prepare("DELETE FROM local_sessions WHERE expires<?").run(now);
    db.prepare("INSERT INTO local_sessions VALUES(?,?,?)").run(
      digest(token),
      user.id,
      now + 604800000,
    );
    return { token, cookie: cookie(token) };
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
    const url = new URL(req.url),
      action = url.pathname.split("/").pop();
    if (action === "status" && req.method === "GET") return json(status());
    if (req.method !== "POST")
      return json({ error: "Method not allowed." }, 405);
    if (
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
    const p = await body(req),
      email =
        typeof p.email === "string" ? p.email.trim().toLowerCase() : "",
      password = typeof p.password === "string" ? p.password : "";
    const now = Date.now();
    const clientIp = typeof context.clientIp === "string" ? context.clientIp : "unknown";
    const ipAllowed = consume(
      `ip|${clientIp}|${action}`,
      action === "setup" ? 10 : 20,
      now,
    );
    const emailAllowed = !email || consume(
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
      const hash = await derive(
        password,
        user?.salt || "no-such-user-salt",
        64,
      );
      if (
        !user ||
        !user.password ||
        !timingSafeEqual(hash, Buffer.from(user.password, "hex"))
      )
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
