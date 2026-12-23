import {
  json,
  clean,
  identity,
  body,
  remote,
  safeUrl,
  SourceHttpError,
} from "./security.mjs";
import { pair, deviceRoute, deviceIdentity } from "./pairing.mjs";
import {
  cachedSearch,
  manifest,
  resource,
  animeMapping,
} from "./providers.mjs";
import { streamIdMapping } from "./stream-ids.mjs";
import { openapi } from "./openapi.mjs";
import { openCinemaManifest, openCinema } from "./open-cinema.mjs";
import { assetBytes } from "./assets.mjs";
import { staticHeaders } from "./static.mjs";
import {
  mangaSources,
  cachedMangaResource,
  cachedMangaImage,
  cachedMangaImageMeta,
  cachedMangaImageMetaBatch,
  cachedMangaImageHash,
  IMAGE_META_BATCH_LIMIT,
} from "./manga.mjs";
import { customMangaApi, customMangaImage } from "./manga-addons.mjs";
import { readDiscussion, postComment, changeComment } from "./discussions.mjs";
import { enhancedApi } from "./enhanced.mjs";
import {
  createMonitoring,
  monitoringEnabled,
  routeLabel,
} from "./monitoring.mjs";
// Enabled with MOCHI_MONITORING=1 (or when a runtime passes env.MONITORING).
const monitor = createMonitoring({
  enabled: typeof process !== "undefined" && monitoringEnabled(process.env),
  service: "mochi-api",
  version: "5.5.0",
});
const assets = typeof __ASSETS__ === "undefined" ? {} : __ASSETS__;
const query =
  "SELECT t.id,t.media_id,t.media_title,t.title,t.body,t.author,t.category,t.spoiler,t.locked,t.created_at,t.channel,t.scope, (SELECT COUNT(*) FROM votes v WHERE v.thread_id=t.id) AS votes, (SELECT COUNT(*) FROM replies r WHERE r.thread_id=t.id) AS replies FROM threads t";
const REPLY_PAGE_DEFAULT = 50;
const REPLY_PAGE_MAX = 100;
function replyPage(searchParams) {
  const rawLimit = Number(searchParams.get("limit"));
  const limit =
    Number.isInteger(rawLimit) && rawLimit > 0
      ? Math.min(REPLY_PAGE_MAX, rawLimit)
      : REPLY_PAGE_DEFAULT;
  const rawOffset = Number(searchParams.get("offset"));
  const offset =
    Number.isInteger(rawOffset) && rawOffset > 0
      ? Math.min(rawOffset, 1000000)
      : 0;
  const rawCursor = searchParams.get("cursor");
  let cursor = null;
  if (rawCursor !== null && rawCursor !== "") {
    const separator = rawCursor.indexOf("|");
    const createdAt = rawCursor.slice(0, separator);
    const id = rawCursor.slice(separator + 1);
    if (
      rawCursor.length > 300 ||
      separator < 1 ||
      rawCursor.indexOf("|", separator + 1) !== -1 ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(createdAt) ||
      !/^[^|\u0000-\u001f]{1,150}$/.test(id)
    )
      throw new Error("Invalid replies cursor.");
    cursor = { createdAt, id };
  }
  return { limit, offset, cursor };
}
const publicRoutes = new Set([
  "/api/anime-map",
  "/api/stream-ids",
  "/api/search",
  "/api/addons/manifest",
  "/api/addons/resource",
  "/api/subtitle",
  "/api/opds",
  "/api/openapi.json",
  "/api/forum",
  "/api/discussions",
  "/api/community/settings",
  "/api/site-info",
  "/api/manga",
  "/api/manga/image",
  "/api/image-meta",
  "/api/image-hash",
]);
// A Capacitor origin identifies the transport, never a signed-in account.
// Only guest resources belong here. Pairing has a separate bearer-token policy.
// Public deployment identity and contact details, configured through the
// host environment. Nothing here is secret or required.
function publicSiteInfo(env) {
  const pick = (key, max = 200) => {
    const value = env?.[key];
    return typeof value === "string" ? value.trim().slice(0, max) : "";
  };
  const email = (value) =>
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= 254
      ? value
      : "";
  const link = (value) => {
    try {
      const url = new URL(value);
      return url.protocol === "https:" && !url.username && !url.password
        ? url.href
        : "";
    } catch {
      return "";
    }
  };
  return {
    name: pick("MOCHI_SITE_NAME", 80) || "Mochi",
    operator: pick("MOCHI_SITE_OPERATOR", 120),
    contactEmail: email(pick("MOCHI_CONTACT_EMAIL", 254)),
    abuseEmail: email(pick("MOCHI_ABUSE_EMAIL", 254)),
    privacyUrl: link(pick("MOCHI_PRIVACY_URL", 500)),
    termsUrl: link(pick("MOCHI_TERMS_URL", 500)),
  };
}
const mobileCatalogs = new Map([
  ...[
    "books/public",
    "books/file",
    "catalogs",
    "papers/fulltext",
    "papers/doi",
    "papers/zotero",
    "opds/file",
    "manga/custom",
    ].map((name) => ["/api/" + name, "GET"]),
  ...["opds/v2", "manga/addon", "source-health", "anilist"].map((name) => [
      "/api/" + name,
    "POST",
    ]),
  ]);
function mobileOrigin(request, path) {
  const origin = request.headers.get("Origin");
  return mobileCatalogs.has(path) &&
    (origin === "https://localhost" || origin === "capacitor://localhost")
    ? origin
    : null;
}
function withCors(request, path, response) {
  if (publicRoutes.has(path) || deviceRoute(path))
    response.headers.set("Access-Control-Allow-Origin", "*");
  if (mobileCatalogs.has(path)) {
    response.headers.append("Vary", "Origin");
    const origin = mobileOrigin(request, path);
    if (origin) response.headers.set("Access-Control-Allow-Origin", origin);
  }
  return response;
}
async function api(request, env) {
  const u = new URL(request.url),
    path = u.pathname,
    db = env.DB;
  const metrics = env.MONITORING || monitor;
  const cross =
    request.headers.has("origin") && request.headers.get("origin") !== u.origin;
  const device =
    deviceRoute(path) && request.headers.has("authorization")
      ? await deviceIdentity(request, db)
      : null;
  const user =
    cross || (deviceRoute(path) && request.headers.has("authorization"))
      ? device?.user || null
      : identity(request, env);
  if (
    user &&
    db &&
    (path === "/api/session" || path.startsWith("/api/admin"))
  ) {
    const owner = await db
      .prepare("SELECT value FROM settings WHERE key='ownerUserId'")
      .first();
    if (owner?.value === user.id) user.admin = true;
  }
  if (
    user &&
    db &&
    !user.admin &&
    request.method !== "GET" &&
    (path.startsWith("/api/forum") ||
      path.startsWith("/api/discussions") ||
      path === "/api/pair/code")
  ) {
    const suspended = await db
      .prepare("SELECT 1 AS suspended FROM user_bans WHERE user_id=?")
      .bind(user.id)
      .first();
    if (suspended)
      return json(
        {
          error:
            "Your community account is suspended. Please contact the site owner.",
        },
        403,
      );
  }
  if (path.startsWith("/api/pair/")) return pair(request, db, user, device);
  if (deviceRoute(path) && request.headers.has("authorization") && !device)
    return json(
      { error: "Your community session expired. Connect again." },
      401,
    );
  if (path === "/api/anime-map" && request.method === "GET")
    return json(await animeMapping(u.searchParams.get("mal") || ""));
  if (path === "/api/stream-ids" && request.method === "GET")
    return json(await streamIdMapping(u.searchParams.get("mal") || ""));
  if (path === "/api/manga" && request.method === "GET") {
    if (!u.searchParams.get("action")) return json({ sources: mangaSources });
    return json(
      await cachedMangaResource(
        u.searchParams.get("source"),
        u.searchParams.get("action"),
        Object.fromEntries(u.searchParams),
      ),
    );
  }
  if (path === "/api/manga/image" && request.method === "GET")
    return u.searchParams.get("endpoint")
      ? customMangaImage(
          u.searchParams.get("endpoint"),
          u.searchParams.get("url"),
        )
      : cachedMangaImage(u.searchParams.get("url"), {
          width: u.searchParams.get("w") || u.searchParams.get("width") || "",
          format: u.searchParams.get("format") || "",
          quality: u.searchParams.get("quality") || "",
          tier: u.searchParams.get("tier") || "",
          raw: u.searchParams.get("raw") || "",
          accept: request.headers.get("accept") || "",
          priority: u.searchParams.get("priority") || "",
          ifNoneMatch: request.headers.get("if-none-match") || "",
          signal: request.signal,
        });
  if (path === "/api/image-meta" && request.method === "GET") {
    const urls = u.searchParams.getAll("url").filter(Boolean);
    if (urls.length > 1) {
      if (urls.length > IMAGE_META_BATCH_LIMIT)
        return json(
          {
            error:
              "Request at most " +
              IMAGE_META_BATCH_LIMIT +
              " image URLs at once.",
          },
          400,
        );
      return json({ items: await cachedMangaImageMetaBatch(urls) });
    }
    return json(await cachedMangaImageMeta(urls[0] || ""));
  }
  if (path === "/api/image-hash" && request.method === "GET")
    return json(await cachedMangaImageHash(u.searchParams.get("url")));
  if (request.method !== "GET") {
    const origin = request.headers.get("origin");
    if (
      ![
        "/api/addons/manifest",
        "/api/addons/resource",
        "/api/subtitle",
        "/api/opds",
      ].includes(path) &&
      !device &&
      !(
        mobileOrigin(request, path) &&
        mobileCatalogs.get(path) === request.method
      ) &&
      origin &&
      origin !== u.origin &&
      !(env.DEV_AUTH === "true" && new URL(origin).hostname === "127.0.0.1")
    )
      return json({ error: "This action must come from Mochi." }, 403);
  }
  if (path === "/api/openapi.json" && request.method === "GET")
    return json(openapi);
  if (path === "/api/site-info") {
    if (request.method !== "GET")
      return json({ error: "Method not allowed." }, 405);
    return json(publicSiteInfo(env));
  }
  if (path === "/api/health") {
    if (request.method !== "GET")
      return json({ error: "Method not allowed." }, 405);
    return json(metrics.health({}));
  }
  if (path === "/api/health/ready") {
    if (request.method !== "GET")
      return json({ error: "Method not allowed." }, 405);
    let database = "not_configured";
    if (db) {
      try {
        await db.prepare("SELECT 1").first();
        database = "ok";
      } catch {
        database = "unavailable";
      }
    }
    const report = metrics.health({ database });
    if (database !== "ok") report.status = "degraded";
    return json(report, report.status === "ok" ? 200 : 503);
  }
  const custom = await customMangaApi(request);
  if (custom) return custom;
  const enhanced = await enhancedApi(request, env, user);
  if (enhanced) return enhanced;
  const methods = ["/api/forum", "/api/discussions"].includes(path)
    ? ["GET", "POST"]
    : [
          "/api/session",
          "/api/search",
          "/api/community/settings",
          "/api/admin",
          "/api/admin/metrics",
          "/api/health",
          "/api/health/ready",
        ].includes(path)
      ? ["GET"]
      : /^\/api\/forum\/[^/]+$/.test(path)
        ? ["GET"]
        : ["POST"];
  if (!methods.includes(request.method))
    return json({ error: "Method not allowed." }, 405);
  if (path === "/api/session") {
    let banned = false;
    if (user && db) {
      const row = await db
        .prepare("SELECT 1 AS banned FROM user_bans WHERE user_id=?")
        .bind(user.id)
        .first();
      banned = !!row;
    }
    return json({
      user: user ? { ...user, banned } : null,
      adminConfigured: !!env.ADMIN_EMAIL || !!env.ADMIN_SETUP_TOKEN,
    });
  }
  if (path === "/api/search") {
    const pageParam = Number(u.searchParams.get("page") || 0);
    const page =
      Number.isInteger(pageParam) && pageParam >= 0
        ? Math.min(100, pageParam)
        : 0;
    return json({
      items: await cachedSearch(
        u.searchParams.get("kind") || "anime",
        clean(u.searchParams.get("q"), 150),
        page,
        {
          genre: clean(u.searchParams.get("genre"), 80),
          lang: clean(u.searchParams.get("lang"), 20).toLowerCase(),
          decade: clean(u.searchParams.get("decade"), 20),
          sort: clean(u.searchParams.get("sort"), 20),
        },
      ),
      page,
    });
  }
  if (path === "/api/subtitle" && request.method === "POST") {
    const p = await body(request);
    return json({ text: await remote(p.url) });
  }
  if (path === "/api/addons/manifest" && request.method === "POST") {
    const p = await body(request);
    if (p.endpoint === u.origin + "/addons/mochi/manifest.json")
      return json({
        ...openCinemaManifest,
        endpoint: p.endpoint,
        enabled: true,
      });
    return json(await manifest(p.endpoint || ""));
  }
  if (path === "/api/addons/resource" && request.method === "POST") {
    const p = await body(request);
    if (p.endpoint === u.origin + "/addons/mochi/manifest.json")
      return json(openCinema(p.resource, p.type, p.id, p.extra));
    return json(await resource(p));
  }
  if (path === "/api/opds" && request.method === "POST") {
    const p = await body(request);
    return json({ xml: await remote(safeUrl(p.endpoint).href) });
  }
  if (path === "/api/anilist" && request.method === "POST") {
    const p = await body(request);
    const name = clean(p.username, 50);
    if (!name) throw new Error("Enter your AniList username.");
    const r = await fetch("https://graphql.anilist.co", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        query:
          "query($name:String!){MediaListCollection(userName:$name,type:ANIME){lists{entries{progress status media{id idMal title{romaji english}coverImage{large}description episodes seasonYear genres}}}}}",
        variables: { name },
      }),
    });
    const data = await r.json();
    if (data.errors) throw new Error(data.errors[0].message);
    return json(data.data.MediaListCollection);
  }
  if (!db) return json({ error: "Community storage is not available." }, 503);
  if (path === "/api/discussions" && request.method === "GET")
    return readDiscussion(u, db, user);
  if (path === "/api/forum" && request.method === "GET") {
    const r = await db
      .prepare(query + " ORDER BY t.created_at DESC LIMIT 100")
      .all();
    return json({ threads: r.results });
  }
  if (path === "/api/community/settings") {
    const r = await db
      .prepare("SELECT value FROM settings WHERE key='forumEnabled'")
      .first();
    return json({ forumEnabled: r?.value !== "false" });
  }
  if (path === "/api/admin/claim" && request.method === "POST") {
    if (!user) return json({ error: "Sign in to claim owner access." }, 401);
    const p = await body(request);
    const owner = await db
      .prepare("SELECT value FROM settings WHERE key='ownerUserId'")
      .first();
    if (owner)
      return owner.value === user.id
        ? json({ ok: true })
        : json({ error: "Owner access has already been claimed." }, 403);
    if (!env.ADMIN_SETUP_TOKEN || p.token !== env.ADMIN_SETUP_TOKEN)
      return json({ error: "This owner setup link is invalid." }, 403);
    await db
      .prepare(
        "INSERT INTO settings(key,value) VALUES('ownerUserId',?) ON CONFLICT(key) DO NOTHING",
      )
      .bind(user.id)
      .run();
    const saved = await db
      .prepare("SELECT value FROM settings WHERE key='ownerUserId'")
      .first();
    return saved?.value === user.id
      ? json({ ok: true })
      : json({ error: "Owner access has already been claimed." }, 403);
  }
  if (path.startsWith("/api/admin")) {
    if (!user?.admin)
      return json(
        { error: "Only the configured owner can access the dashboard." },
        403,
      );
      if (path === "/api/admin/metrics" && request.method === "GET")
      return json(metrics.snapshot());
    if (path === "/api/admin" && request.method === "GET") {
      const [profiles, threads, replies, reports, members, recentReplies] =
        await db.batch([
          ...[
            "SELECT COUNT(*) AS count FROM profiles",
            "SELECT COUNT(*) AS count FROM threads",
            "SELECT COUNT(*) AS count FROM replies",
            "SELECT COUNT(*) AS count FROM reports",
          ].map((sql) => db.prepare(sql)),
          db.prepare(
            "SELECT p.id,p.name,p.created_at,CASE WHEN b.user_id IS NULL THEN 0 ELSE 1 END AS banned,b.reason AS ban_reason,b.created_at AS banned_at FROM profiles p LEFT JOIN user_bans b ON b.user_id=p.id ORDER BY p.created_at DESC LIMIT 100",
          ),
          db.prepare(
            "SELECT r.id,r.thread_id,r.author,r.author_id,r.body,r.spoiler,r.created_at,t.title AS thread_title,t.channel FROM replies r LEFT JOIN threads t ON t.id=r.thread_id ORDER BY r.created_at DESC LIMIT 50",
          ),
        ]);
      const reportList = await db
        .prepare(
          "SELECT r.*,t.title FROM reports r LEFT JOIN threads t ON r.thread_id=t.id ORDER BY r.created_at DESC",
        )
        .all();
      return json({
        profiles: profiles.results[0].count,
        threads: threads.results[0].count,
        replies: replies.results[0].count,
        reports: reports.results[0].count,
        reportList: reportList.results,
        members: members.results,
        replyList: recentReplies.results,
      });
    }
    if (path === "/api/admin/settings" && request.method === "POST") {
      const p = await body(request);
      await db
        .prepare(
          "INSERT INTO settings(key,value) VALUES('forumEnabled',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        )
        .bind(String(!!p.forumEnabled))
        .run();
      return json({ ok: true });
    }
    if (path === "/api/admin/moderate" && request.method === "POST") {
      const p = await body(request);
      if (p.action === "lock")
        await db
          .prepare("UPDATE threads SET locked=? WHERE id=?")
          .bind(p.locked ? 1 : 0, p.id)
          .run();
      else if (p.action === "delete")
        await db.batch(
          [
            "DELETE FROM replies WHERE thread_id=?",
            "DELETE FROM votes WHERE thread_id=?",
            "DELETE FROM reports WHERE thread_id=?",
            "DELETE FROM subscriptions WHERE thread_id=?",
            "DELETE FROM threads WHERE id=?",
          ].map((s) => db.prepare(s).bind(p.id)),
        );
      else if (p.action === "resolve")
        await db.prepare("DELETE FROM reports WHERE id=?").bind(p.id).run();
      else if (p.action === "delete-reply") {
        const replyId = clean(p.id, 100);
        if (!replyId) throw new Error("Choose a reply to delete.");
        const removed = await db
          .prepare("DELETE FROM replies WHERE id=? RETURNING id")
          .bind(replyId)
          .first();
        if (!removed)
          return json({ error: "That reply no longer exists." }, 404);
      } else if (p.action === "ban") {
        const memberId = clean(p.id, 255);
        if (!memberId) throw new Error("Choose a community member.");
        if (memberId === user.id)
          return json(
            { error: "You cannot suspend your own account." },
            400,
          );
        const owner = await db
          .prepare("SELECT value FROM settings WHERE key='ownerUserId'")
          .first();
        if (owner?.value === memberId)
          return json({ error: "The site owner cannot be suspended." }, 400);
        const member = await db
          .prepare("SELECT id,name FROM profiles WHERE id=?")
          .bind(memberId)
          .first();
        if (!member)
          return json(
            { error: "That community member could not be found." },
            404,
          );
        await db
          .prepare(
            "INSERT INTO user_bans(user_id,name,reason,created_at) VALUES(?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET name=excluded.name,reason=excluded.reason,created_at=excluded.created_at",
          )
          .bind(
            memberId,
            member.name,
            clean(p.reason, 500),
            new Date().toISOString(),
          )
          .run();
      } else if (p.action === "unban") {
        const memberId = clean(p.id, 255);
        if (!memberId) throw new Error("Choose a community member.");
        await db
          .prepare("DELETE FROM user_bans WHERE user_id=?")
          .bind(memberId)
          .run();
      } else throw new Error("Unknown moderation action.");
      return json({ ok: true });
    }
    return json({ error: "Unknown admin action." }, 404);
  }
  const match = path.match(
    /^\/api\/forum\/([^/]+)(?:\/(replies|vote|report))?$/,
  );
  if (match && request.method === "GET") {
    const thread = await db
      .prepare(query + " WHERE t.id=?")
      .bind(match[1])
      .first();
    if (!thread)
      return json({ error: "This discussion could not be found." }, 404);
    const page = replyPage(u.searchParams);
    const conditions = ["thread_id=?"];
    const binds = [match[1]];
    if (page.cursor) {
      conditions.push("(created_at,id)>(?,?)");
      binds.push(page.cursor.createdAt, page.cursor.id);
    }
    const offset = !page.cursor && page.offset ? page.offset : 0;
    const rows = await db
      .prepare(
        "SELECT id,author,body,spoiler,created_at FROM replies WHERE " +
          conditions.join(" AND ") +
          " ORDER BY created_at ASC,id ASC LIMIT ?" +
          (offset ? " OFFSET ?" : ""),
      )
      .bind(...binds, page.limit + 1, ...(offset ? [offset] : []))
      .all();
    const hasMore = rows.results.length > page.limit;
    const replies = hasMore
      ? rows.results.slice(0, page.limit)
      : rows.results;
    const last = replies.at(-1);
    return json({
      thread,
      replies,
      total: Number(thread.replies) || 0,
      limit: page.limit,
      hasMore,
      nextCursor: hasMore && last ? last.created_at + "|" + last.id : null,
    });
  }
  if (!user) return json({ error: "Sign in to join the conversation." }, 401);
  if (
    request.method === "POST" &&
    (path.startsWith("/api/forum") || path.startsWith("/api/discussions"))
  ) {
    const key = "forum:" + user.id,
      cutoff = new Date(Date.now() - 60000).toISOString();
    await db
      .prepare("DELETE FROM rate_limits WHERE created_at<?")
      .bind(cutoff)
      .run();
    const accepted = await db
      .prepare(
        "INSERT INTO rate_limits(id,key,created_at) SELECT ?,?,? WHERE (SELECT COUNT(*) FROM rate_limits WHERE key=? AND created_at>=?)<30 RETURNING id",
      )
      .bind(crypto.randomUUID(), key, new Date().toISOString(), key, cutoff)
      .first();
    if (!accepted)
      return json(
        { error: "Please pause for a moment and try again in a minute." },
        429,
      );
  }
  const enabled = await db
    .prepare("SELECT value FROM settings WHERE key='forumEnabled'")
    .first();
  if (enabled?.value === "false")
    return json({ error: "The forum is temporarily read-only." }, 403);
  await db
    .prepare(
      "INSERT INTO profiles(id,name,created_at) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name",
    )
    .bind(user.id, user.name, new Date().toISOString())
    .run();
  const p = await body(request);
  if (path === "/api/discussions/change" && request.method === "POST")
    return changeComment(p, db, user);
  if (path === "/api/discussions" && request.method === "POST")
    return postComment(p, db, user);
  if (path === "/api/forum" && request.method === "POST") {
    const title = clean(p.title, 160),
      content = clean(p.body, 8000);
    if (title.length < 5 || content.length < 10)
      throw new Error(
        "Use a title of at least 5 characters and a message of at least 10 characters.",
      );
    const id = crypto.randomUUID();
    const inserted = await db
      .prepare(
        "INSERT INTO threads(id,media_id,media_title,title,body,author_id,author,category,spoiler,scope,created_at) SELECT ?,?,?,?,?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM threads WHERE author_id=? AND created_at>?)<5 RETURNING id",
      )
      .bind(
        id,
        clean(p.mediaId, 300) || null,
        clean(p.mediaTitle, 300) || null,
        title,
        content,
        user.id,
        user.name,
        clean(p.category, 30) || "General",
        p.spoiler ? 1 : 0,
        clean(p.scope, 100),
        new Date().toISOString(),
        user.id,
        new Date(Date.now() - 60000).toISOString(),
      )
      .first();
    if (!inserted)
      return json(
        { error: "Please give other readers a moment. Try again in a minute." },
        429,
      );
    return json({ id }, 201);
  }
  if (match && request.method === "POST") {
    const id = match[1],
      t = await db.prepare("SELECT * FROM threads WHERE id=?").bind(id).first();
    if (!t) return json({ error: "Discussion not found." }, 404);
    if (match[2] === "replies") {
      if (t.locked) return json({ error: "This discussion is locked." }, 403);
      const content = clean(p.body, 8000);
      if (content.length < 2) throw new Error("Write a reply first.");
      const inserted = await db
        .prepare(
          "INSERT INTO replies(id,thread_id,author_id,author,body,spoiler,created_at) SELECT ?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM threads WHERE id=? AND locked=0) RETURNING id,author,body,spoiler,created_at",
        )
        .bind(
          crypto.randomUUID(),
          id,
          user.id,
          user.name,
          content,
          p.spoiler ? 1 : 0,
          new Date().toISOString(),
          id,
        )
        .first();
      if (!inserted)
        return json({ error: "This discussion was locked or removed." }, 403);
      const count = await db
        .prepare("SELECT COUNT(*) AS total FROM replies WHERE thread_id=?")
        .bind(id)
        .first();
      return json(
        {
          ok: true,
          id: inserted.id,
          reply: inserted,
          total: Number(count?.total) || 0,
        },
        201,
      );
    }
    if (match[2] === "vote") {
      const key = id + ":" + user.id;
      const v = await db
        .prepare("SELECT id FROM votes WHERE id=?")
        .bind(key)
        .first();
      if (v) await db.prepare("DELETE FROM votes WHERE id=?").bind(key).run();
      else
        await db
          .prepare("INSERT INTO votes(id,thread_id,user_id) VALUES(?,?,?)")
          .bind(key, id, user.id)
          .run();
      return json({ ok: true });
    }
    if (match[2] === "report") {
      const reason = clean(p.reason, 1000);
      if (reason.length < 5) throw new Error("Please describe the issue.");
      const inserted = await db
        .prepare(
          "INSERT INTO reports(id,thread_id,user_id,reason,created_at) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM threads WHERE id=?) RETURNING id",
        )
        .bind(
          crypto.randomUUID(),
          id,
          user.id,
          reason,
          new Date().toISOString(),
          id,
        )
        .first();
      if (!inserted) return json({ error: "Discussion not found." }, 404);
      return json({ ok: true });
    }
  }
  return json({ error: "Page not found." }, 404);
}
async function handleRequest(request, env) {
    try {
      const u = new URL(request.url);
      if (u.pathname.startsWith("/addons/mochi/")) {
        if (request.method === "OPTIONS")
            return new Response(null, {
              status: 204,
              headers: {
                "Access-Control-Allow-Origin": "*",
                "Access-Control-Allow-Methods": "GET, OPTIONS",
                "Access-Control-Max-Age": "600",
            },
            });
          if (u.pathname === "/addons/mochi/manifest.json") {
            const response = json(openCinemaManifest);
          response.headers.set("Access-Control-Allow-Origin", "*");
            return response;
        }
        const addon = u.pathname.match(
          /^\/addons\/mochi\/(catalog|meta|stream|subtitles)\/([^/]+)\/([^/]+?)(?:\/(.*))?\.json$/,
        );
        if (addon) {
          const response = json(
            openCinema(
              addon[1],
              decodeURIComponent(addon[2]),
              decodeURIComponent(addon[3]),
              addon[4] || "",
            ),
          );
          response.headers.set("Access-Control-Allow-Origin", "*");
          return response;
        }
        }
      if (
        env.DEV_AUTH === "true" &&
        ["localhost", "127.0.0.1"].includes(u.hostname) &&
        [
          "/auth/signin",
          "/auth/signout",
          "/signin-with-chatgpt",
          "/signout-with-chatgpt",
        ].includes(u.pathname)
      ) {
        const out = u.pathname.includes("signout");
        const dest = u.searchParams.get("return_to") || "/";
        return new Response(null, {
          status: 302,
          headers: {
            Location:
              dest.length <= 500 &&
              dest.startsWith("/") &&
              !dest.startsWith("//") &&
              !/[\\\u0000-\u001f\u007f]/.test(dest)
                ? dest
                : "/",
            "Set-Cookie": out
              ? "mochi-dev-user=; Path=/; Max-Age=0"
              : "mochi-dev-user=1; Path=/; HttpOnly; SameSite=Lax",
          },
        });
      }
      if (
        u.pathname.startsWith("/api/") &&
        request.method === "OPTIONS" &&
        (publicRoutes.has(u.pathname) ||
          deviceRoute(u.pathname) ||
          mobileOrigin(request, u.pathname))
      )
        return withCors(
          request,
          u.pathname,
          new Response(null, {
            status: 204,
            headers: {
              "Access-Control-Allow-Methods":
                (mobileCatalogs.get(u.pathname) || "GET, POST") + ", OPTIONS",
              "Access-Control-Allow-Headers": deviceRoute(u.pathname)
                ? "Content-Type, Authorization"
                : "Content-Type",
              "Access-Control-Max-Age": "600",
            },
          }),
        );
      if (u.pathname.startsWith("/api/"))
        return withCors(request, u.pathname, await api(request, env));
      let asset =
        assets[
          u.pathname === "/api-docs" || u.pathname === "/api-docs/"
            ? "/api-docs/index.html"
            : u.pathname
        ];
      if (
        !asset &&
        (/^\/(?:read|title|manga|search)\//.test(u.pathname) ||
          !/\.[a-z\d]+$/i.test(u.pathname))
      )
        asset = assets["/index.html"];
      if (!asset) return new Response("Not found", { status: 404 });
      const assetPath =
        asset === assets["/index.html"] ? "/index.html" : u.pathname;
      const bytes = assetBytes(assetPath, asset.body);
      return new Response(bytes, {
        headers: staticHeaders(assetPath, asset.type, {
          length: bytes.byteLength,
        }),
      });
    } catch (e) {
      if (e?.name === "AbortError" || request.signal?.aborted)
        return new Response(null, {
          status: 499,
          headers: { "Cache-Control": "no-store" },
        });
      const response = json(
        {
          error: e.message || "Something went wrong.",
          ...(e instanceof SourceHttpError ? { upstreamStatus: e.status } : {}),
        },
        400,
      );
      return withCors(request, new URL(request.url).pathname, response);
    }
}

export default {
  async fetch(request, env) {
    const metrics = env?.MONITORING || monitor;
    const started = Date.now();
    const response = await handleRequest(request, env);
    const path = new URL(request.url).pathname;
    const ms = Date.now() - started;
    const route = metrics.request(request.method, path, response.status, ms);
    metrics.log(response.status >= 500 ? "error" : "info", "request", {
      method: request.method,
      route: route || routeLabel(path),
      status: response.status,
      ms,
    });
    return response;
  },
};
