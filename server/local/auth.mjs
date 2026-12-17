import { scrypt, randomBytes, timingSafeEqual, createHash } from "node:crypto";
import { promisify } from "node:util";
import { body, json } from "../security.mjs";
const derive = promisify(scrypt),
  digest = (value) => createHash("sha256").update(value).digest("hex");
export function createAuth(db, setupCode) {
  db.exec(
    "CREATE TABLE IF NOT EXISTS local_accounts(id TEXT PRIMARY KEY,name TEXT NOT NULL,email TEXT UNIQUE NOT NULL,salt TEXT NOT NULL,password TEXT NOT NULL,admin INTEGER NOT NULL DEFAULT 0); CREATE TABLE IF NOT EXISTS local_sessions(token TEXT PRIMARY KEY,user_id TEXT NOT NULL,expires INTEGER NOT NULL)",
  );
  const attempts = new Map();
  const configured = () =>
    !!db.prepare("SELECT id FROM local_accounts WHERE admin=1").get();
  const cookie = (token, clear = false) =>
    `mochi_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${clear ? 0 : 604800}`;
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
  async function handle(req) {
    const url = new URL(req.url),
      action = url.pathname.split("/").pop();
    if (action === "status" && req.method === "GET")
      return json({ configured: configured(), mode: "local" });
    if (req.method !== "POST")
      return json({ error: "Method not allowed." }, 405);
    if (
      req.headers.get("origin") !== url.origin &&
      !(url.hostname === "127.0.0.1" && !req.headers.get("origin"))
    )
      return json({ error: "Sign in from the local Mochi app." }, 403);
    const now = Date.now(),
      recent = (attempts.get("auth") || []).filter((t) => t > now - 60000);
    if (recent.length >= 12)
      return json({ error: "Too many attempts. Try again in a minute." }, 429);
    attempts.set("auth", [...recent, now]);
    if (action === "logout") {
      db.prepare("DELETE FROM local_sessions WHERE token=?").run(
        digest(tokenFrom(req)),
      );
      const r = json({ ok: true });
      r.headers.set("Set-Cookie", cookie("", true));
      return r;
    }
    const p = await body(req),
      email = typeof p.email === "string" ? p.email.trim().toLowerCase() : "",
      password = typeof p.password === "string" ? p.password : "";
    if (
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      email.length > 254 ||
      password.length < 12 ||
      password.length > 256
    )
      return json(
        { error: "Use a valid email and a password of 12–256 characters." },
        400,
      );
    let user;
    if (action === "setup" || action === "register") {
      if (
        action === "setup" &&
        (configured() ||
          typeof p.setupCode !== "string" ||
          p.setupCode !== setupCode)
      )
        return json(
          {
            error:
              "Owner setup is unavailable or the startup code is incorrect.",
          },
          403,
        );
      if (action === "register" && !configured())
        return json({ error: "The owner must finish setup first." }, 403);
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
      if (!user || !timingSafeEqual(hash, Buffer.from(user.password, "hex")))
        return json({ error: "Email or password is incorrect." }, 401);
    } else return json({ error: "Unknown sign-in action." }, 404);
    const token = randomBytes(32).toString("hex");
    db.prepare("DELETE FROM local_sessions WHERE expires<?").run(Date.now());
    db.prepare("INSERT INTO local_sessions VALUES(?,?,?)").run(
      digest(token),
      user.id,
      Date.now() + 604800000,
    );
    const r = json({ ok: true });
    r.headers.set("Set-Cookie", cookie(token));
    return r;
  }
  return { identity, handle, configured };
}
