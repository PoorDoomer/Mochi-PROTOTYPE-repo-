import { body, json } from "./security.mjs";

const random = (length) =>
  Array.from(crypto.getRandomValues(new Uint8Array(length)), (x) =>
    x.toString(16).padStart(2, "0"),
  ).join("");
async function key(prefix, secret) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(secret),
  );
  return (
    prefix +
    ":" +
    Array.from(new Uint8Array(digest), (x) =>
      x.toString(16).padStart(2, "0"),
    ).join("")
  );
}
export const forumRoute = (path) =>
  /^\/api\/(?:discussions(?:\/change)?|forum(?:\/[\w-]+(?:\/(?:vote|report|replies))?)?|community\/settings)$/.test(
    path,
  );
export const deviceRoute = (path) =>
  forumRoute(path) ||
  path === "/api/pair/redeem" ||
  path === "/api/pair/logout";
export async function deviceIdentity(request, db) {
  const token = request.headers
    .get("authorization")
    ?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
  if (!db || !token) return null;
  const handle = await key("forum-session", token);
  const row = await db
    .prepare("SELECT value FROM settings WHERE key=?")
    .bind(handle)
    .first();
  if (!row) return null;
  const { user, expires } = JSON.parse(row.value);
  if (!(expires > Date.now())) return null;
  return { user, handle };
}
export async function pair(request, db, user, device) {
  if (!db) return json({ error: "Community storage unavailable." }, 503);
  if (request.method !== "POST") return json({ error: "Expected POST." }, 405);
  const u = new URL(request.url);
  if (u.pathname === "/api/pair/code") {
    if (request.headers.get("origin") !== u.origin)
      return json({ error: "Open the Mochi site to connect." }, 403);
    if (!user) return json({ error: "Sign in first." }, 401);
    const code = random(16),
      expires = Date.now() + 300000;
    // Only the signed-in site can mint codes. Bound outstanding codes per user.
    await db
      .prepare(
        "DELETE FROM settings WHERE (key GLOB 'pair:*' OR key GLOB 'forum-session:*') AND json_extract(CASE WHEN json_valid(value) THEN value END,'$.expires')<=?",
      )
      .bind(Date.now())
      .run();
    const created = await db
      .prepare(
        "INSERT INTO settings(key,value) SELECT ?,? WHERE (SELECT count(*) FROM settings WHERE key GLOB 'pair:*' AND json_extract(CASE WHEN json_valid(value) THEN value END,'$.user.id')=?)<5 RETURNING key",
      )
      .bind(
        await key("pair", code),
        JSON.stringify({ user: { id: user.id, name: user.name }, expires }),
        user.id,
      )
      .first();
    return created
      ? json({ code, expires })
      : json({ error: "Wait five minutes before creating another code." }, 429);
  }
  if (u.pathname === "/api/pair/logout" && device) {
    await db
      .prepare("DELETE FROM settings WHERE key=?")
      .bind(device.handle)
      .run();
    return json({ ok: true });
  }
  if (u.pathname === "/api/pair/redeem") {
    const { code } = await body(request);
    if (typeof code === "string" && /^[a-f0-9]{32}$/.test(code)) {
      const row = await db
        .prepare("DELETE FROM settings WHERE key=? RETURNING value")
        .bind(await key("pair", code))
        .first();
      const grant = row && JSON.parse(row.value);
      if (grant?.expires > Date.now()) {
        const token = random(32),
          expires = Date.now() + 7 * 86400000;
        await db
          .prepare("INSERT INTO settings(key,value) VALUES(?,?)")
          .bind(
            await key("forum-session", token),
            JSON.stringify({ user: grant.user, expires }),
          )
          .run();
        return json({ user: grant.user, expires, token });
      }
    }
  }
  return json(
    { error: "Invalid or expired code. Request a new code on the Mochi site." },
    401,
  );
}
