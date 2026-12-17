import { body, clean, json, readLimited, safeUrl } from "./security.mjs";
const basic = (username, password) =>
  "Basic " +
  btoa(
    String.fromCharCode(...new TextEncoder().encode(username + ":" + password)),
  );
const providers = new Set(["mal", "anilist", "zotero", "opds"]);
async function key(env) {
  if (!/^[a-f0-9]{64}$/i.test(env.INTEGRATION_KEY || ""))
    throw Error("The server credential vault is not configured.");
  return crypto.subtle.importKey(
    "raw",
    Uint8Array.from(env.INTEGRATION_KEY.match(/../g), (s) => parseInt(s, 16)),
    { name: "AES-GCM" },
    false,
    ["encrypt", "decrypt"],
  );
}
export async function vault(env, user, provider, data) {
  if (!providers.has(provider)) throw Error("Unknown connection.");
  const id = user.id + ":" + provider;
  if (data) {
    const iv = crypto.getRandomValues(new Uint8Array(12)),
      bytes = await crypto.subtle.encrypt(
        { name: "AES-GCM", iv, additionalData: new TextEncoder().encode(id) },
        await key(env),
        new TextEncoder().encode(JSON.stringify(data)),
      );
    await env.DB.prepare(
      "INSERT INTO connections(id,user_id,provider,payload) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload",
    )
      .bind(
        id,
        user.id,
        provider,
        JSON.stringify({ iv: [...iv], bytes: [...new Uint8Array(bytes)] }),
      )
      .run();
    return;
  }
  const row = await env.DB.prepare(
    "SELECT payload FROM connections WHERE id=? AND user_id=?",
  )
    .bind(id, user.id)
    .first();
  if (!row) throw Error("Connect " + provider + " first.");
  const p = JSON.parse(row.payload),
    decoded = await crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: new Uint8Array(p.iv),
        additionalData: new TextEncoder().encode(id),
      },
      await key(env),
      new Uint8Array(p.bytes),
    );
  return JSON.parse(new TextDecoder().decode(decoded));
}
async function providerFetch(url, options = {}) {
  const r = await fetch(url, {
    ...options,
    redirect: "manual",
    signal: AbortSignal.timeout(15000),
  });
  if (!r.ok) {
    const retry = r.headers.get("retry-after");
    throw Error(
      "Provider returned " +
        r.status +
        (retry ? "; retry after " + retry + " seconds" : "") +
        ".",
    );
  }
  const value = JSON.parse(await readLimited(r, 4 * 1024 * 1024));
  if (value.errors?.length)
    throw Error(
      clean(value.errors[0].message, 300) || "Provider rejected this request.",
    );
  return value;
}
export const graph = (token, query, variables = {}) =>
  providerFetch("https://graphql.anilist.co", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ query, variables }),
  });
const mal = (token, path, options = {}) =>
  providerFetch("https://api.myanimelist.net/v2" + path, {
    ...options,
    headers: { Authorization: "Bearer " + token, ...options.headers },
  });
export async function integrationApi(request, env, user) {
  const u = new URL(request.url),
    path = u.pathname;
  if (!path.startsWith("/api/connections") && !path.startsWith("/api/trackers"))
    return null;
  if (!user)
    return json({ error: "Sign in to connect private accounts." }, 401);
  if (!env.DB) return json({ error: "Storage unavailable." }, 503);
  if (path === "/api/connections" && request.method === "GET") {
    const r = await env.DB.prepare(
      "SELECT provider FROM connections WHERE user_id=?",
    )
      .bind(user.id)
      .all();
    return json({
      providers: r.results.map((x) => x.provider),
      vaultConfigured: !!env.INTEGRATION_KEY,
    });
  }
  if (request.method !== "POST")
    return json({ error: "Method not allowed." }, 405);
  const p = await body(request),
    provider = p.provider;
  if (!providers.has(provider)) throw Error("Choose a supported provider.");
  if (path === "/api/connections") {
    if (p.disconnect) {
      await env.DB.prepare("DELETE FROM connections WHERE id=? AND user_id=?")
        .bind(user.id + ":" + provider, user.id)
        .run();
      return json({ ok: true });
    }
    let config = {
      token: clean(p.token, 4096),
      library: clean(p.library, 32),
      libraryType: p.libraryType === "groups" ? "groups" : "users",
    };
    if (provider === "opds") {
      const endpoint = safeUrl(p.endpoint).href;
      config = {
        endpoint,
        username: clean(p.username, 256),
        password:
          typeof p.password === "string" && p.password.length <= 1024
            ? p.password
            : "",
      };
      if (!config.username || !config.password)
        throw Error("Enter the library username and password.");
      const r = await fetch(endpoint, {
        headers: { Authorization: basic(config.username, config.password) },
        redirect: "manual",
        signal: AbortSignal.timeout(15000),
      });
      if (!r.ok) throw Error("Library returned " + r.status);
      await r.body?.cancel();
    } else {
      if (!config.token)
        throw Error("Enter an access token or scoped API key.");
      if (provider === "mal") await mal(config.token, "/users/@me");
      if (provider === "anilist")
        await graph(config.token, "query{Viewer{id name}}");
      if (provider === "zotero") {
        if (!/^\d{1,15}$/.test(config.library))
          throw Error("Use a numeric Zotero library ID.");
        await providerFetch(
          "https://api.zotero.org/" +
            config.libraryType +
            "/" +
            config.library +
            "/items/top?limit=1",
          {
            headers: {
              "Zotero-API-Key": config.token,
              "Zotero-API-Version": "3",
            },
          },
        );
      }
    }
    await vault(env, user, provider, config);
    return json({ ok: true, provider });
  }
  const c = await vault(env, user, provider);
  if (path === "/api/trackers/import") {
    if (provider === "anilist") {
      const viewer = await graph(c.token, "query{Viewer{id name}}");
      const out = [];
      for (const type of ["ANIME", "MANGA"]) {
        const d = await graph(
          c.token,
          "query($type:MediaType!,$user:Int!){MediaListCollection(type:$type,userId:$user){lists{entries{id progress status score media{id idMal type title{romaji english}coverImage{large}description episodes chapters seasonYear genres}}}}}",
          { type, user: viewer.data.Viewer.id },
        );
        out.push(
          ...(d.data.MediaListCollection?.lists || []).flatMap(
            (l) => l.entries,
          ),
        );
      }
      return json({ entries: out });
    }
    if (provider === "mal") {
      const out = [];
      for (const kind of ["anime", "manga"]) {
        let next =
          "/users/@me/" +
          kind +
          "list?fields=list_status," +
          (kind === "anime" ? "num_episodes" : "num_chapters") +
          "&limit=1000";
        for (let page = 0; next && page < 10; page++) {
          const d = await mal(c.token, next);
          out.push(...d.data.map((x) => ({ ...x, kind })));
          const n = d.paging?.next;
          if (!n) break;
          const url = new URL(n);
          if (
            url.origin !== "https://api.myanimelist.net" ||
            !url.pathname.startsWith("/v2/users/")
          )
            throw Error("Invalid provider pagination.");
          next = url.pathname.slice(3) + url.search;
        }
      }
      return json({ entries: out });
    }
    if (provider === "zotero") {
      const d = await providerFetch(
        "https://api.zotero.org/" +
          c.libraryType +
          "/" +
          c.library +
          "/items/top?limit=100",
        { headers: { "Zotero-API-Key": c.token, "Zotero-API-Version": "3" } },
      );
      return json({ items: d });
    }
  }
  if (path === "/api/trackers/write") {
    const id = Number(p.id),
      progress = Number(p.progress);
    if (
      !Number.isSafeInteger(id) ||
      id <= 0 ||
      !Number.isInteger(progress) ||
      progress < 0 ||
      progress > 100000
    )
      throw Error(
        "Use a valid media ID and completed chapter / episode count.",
      );
    if (provider === "anilist") {
      const statuses = [
        "CURRENT",
        "COMPLETED",
        "PAUSED",
        "DROPPED",
        "PLANNING",
        "REPEATING",
      ];
      if (!statuses.includes(p.status)) throw Error("Invalid AniList status.");
      return json(
        await graph(
          c.token,
          "mutation($id:Int!,$progress:Int!,$status:MediaListStatus!){SaveMediaListEntry(mediaId:$id,progress:$progress,status:$status){id progress status}}",
          { id, progress, status: p.status },
        ),
      );
    }
    if (provider === "mal") {
      const kind = p.kind === "manga" ? "manga" : "anime",
        statuses = [
          "reading",
          "watching",
          "completed",
          "on_hold",
          "dropped",
          "plan_to_read",
          "plan_to_watch",
        ];
      if (!statuses.includes(p.status)) throw Error("Invalid MAL status.");
      return json(
        await mal(c.token, "/" + kind + "/" + id + "/my_list_status", {
          method: "PATCH",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({
            status: p.status,
            [kind === "manga" ? "num_chapters_read" : "num_watched_episodes"]:
              String(progress),
          }),
        }),
      );
    }
  }
  return json({ error: "Unsupported provider action." }, 400);
}
export async function opdsAuthorization(env, user, url) {
  if (!user) return {};
  try {
    const c = await vault(env, user, "opds");
    if (new URL(c.endpoint).origin === new URL(url).origin)
      return { Authorization: basic(c.username, c.password) };
  } catch {}
  return {};
}
