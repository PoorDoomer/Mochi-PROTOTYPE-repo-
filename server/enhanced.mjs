import { parseHTML } from "linkedom";
import {
  body,
  json,
  remote,
  safeUrl,
  clean,
  readLimited,
} from "./security.mjs";
import { publicCatalog, bookFile } from "./catalogs.mjs";
import { createSingleFlightCache } from "./cache.mjs";
import { integrationApi, opdsAuthorization } from "./integrations.mjs";
import { portableSnapshot } from "../shared/portable.ts";
import { validateSnapshot } from "../shared/workspace.ts";
import {
  canonicalLanguage,
  genreRule,
  isoFromLanguage,
} from "../shared/search-catalog.ts";
const catalogCache = createSingleFlightCache({
  ttlMs: 2 * 60 * 1000,
  limit: 128,
});
const bookSearchCache = createSingleFlightCache({
  ttlMs: 2 * 60 * 1000,
  limit: 128,
});
const OPDS_REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const MAX_OPDS_REDIRECTS = 4;
async function fetchOpds(startUrl, timeoutMs, env, user, headers = {}) {
  let current = safeUrl(startUrl);
  for (let hop = 0; hop <= MAX_OPDS_REDIRECTS; hop++) {
    // Credentials are scoped to the configured OPDS origin on every hop, so
    // a redirect to another host never receives the vaulted Authorization.
    const response = await fetch(current.href, {
      headers: { ...headers, ...(await opdsAuthorization(env, user, current.href)) },
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!OPDS_REDIRECT_STATUSES.has(response.status))
      return { response, url: current };
    const location = response.headers.get("location");
    await response.body?.cancel().catch(() => {});
    if (hop === MAX_OPDS_REDIRECTS)
      throw Error("Library redirects too many times.");
    if (!location) throw Error("Library returned an invalid redirect.");
    try {
      current = safeUrl(new URL(location, current).href);
    } catch {
      throw Error("Library redirected to an unsafe address.");
    }
  }
  throw Error("Library redirects too many times.");
}
export async function enhancedApi(request, env, user) {
  const u = new URL(request.url),
    path = u.pathname;
  const connection = await integrationApi(request, env, user);
  if (connection) return connection;
  if (path === "/api/sync") {
    if (!user) return json({ error: "Sign in to sync your workspace." }, 401);
    if (!env.DB) return json({ error: "Sync storage unavailable." }, 503);
    const db = env.DB;
    if (request.method === "GET") {
      const r = await db
        .prepare("SELECT version,payload FROM workspaces WHERE user_id=?")
        .bind(user.id)
        .first();
      return json(
        r
          ? {
              version: r.version,
              snapshot: portableSnapshot(JSON.parse(r.payload)),
            }
          : { version: 0, snapshot: null },
      );
    }
    if (request.method !== "POST")
      return json({ error: "Method not allowed." }, 405);
    const p = JSON.parse(await readLimited(request, 1024 * 1024));
    if (
      !p ||
      typeof p !== "object" ||
      Array.isArray(p) ||
      !Number.isSafeInteger(p.version) ||
      p.version < 0 ||
      p.version === Number.MAX_SAFE_INTEGER
    )
      throw Error("Invalid sync snapshot.");
    const payload = JSON.stringify(
      portableSnapshot(validateSnapshot(p.snapshot)),
    );
    if (new TextEncoder().encode(payload).byteLength > 900000)
      throw Error("Workspace exceeds the 900 KB sync limit.");
    // RETURNING observes this write, not a later writer's value. Equal payloads
    // still have exactly one winner for a revision.
    const written = await db
      .prepare(
        p.version === 0
          ? "INSERT OR IGNORE INTO workspaces(user_id,version,payload,updated_at) VALUES(?,1,?,?) RETURNING version"
          : "UPDATE workspaces SET version=version+1,payload=?,updated_at=? WHERE user_id=? AND version=? RETURNING version",
      )
      .bind(
        ...(p.version === 0
          ? [user.id, payload, new Date().toISOString()]
          : [payload, new Date().toISOString(), user.id, p.version]),
      )
      .first();
    if (written) return json({ version: written.version });
    const r = await db
      .prepare("SELECT version,payload FROM workspaces WHERE user_id=?")
      .bind(user.id)
      .first();
    return json(
      {
        error: "Another device updated this workspace.",
        version: r?.version || 0,
        snapshot: r ? portableSnapshot(JSON.parse(r.payload)) : null,
      },
      409,
    );
  }
  if (path === "/api/source-health" && request.method === "POST") {
    const p = await body(request),
      start = Date.now();
    let status = "available",
      message = "";
    try {
      await remote(safeUrl(p.endpoint).href, 8000);
    } catch (e) {
      status = "unavailable";
      message = e.message;
    }
    return json({
      status,
      message,
      checkedAt: new Date().toISOString(),
      latencyMs: Date.now() - start,
    });
  }
  if (path === "/api/papers/doi" && request.method === "GET") {
    const doi = clean(u.searchParams.get("doi"), 250).replace(
      /^https?:\/\/(?:dx\.)?doi.org\//,
      "",
    );
    if (!/^10\.\d{4,9}\/\S+$/i.test(doi)) throw Error("Enter a valid DOI.");
    const { message: m } = JSON.parse(
      await remote("https://api.crossref.org/works/" + encodeURIComponent(doi)),
    );
    let pdf;
    try {
      const oa = JSON.parse(
        await remote(
          "https://api.openalex.org/works/https://doi.org/" +
            encodeURIComponent(doi),
          8000,
        ),
      );
      pdf = oa.best_oa_location?.pdf_url;
    } catch {}
    return json({
      item: {
        id: "doi:" + doi.toLowerCase(),
        canonicalId: "doi:" + doi.toLowerCase(),
        identifiers: { doi },
        title: m.title?.[0] || doi,
        creator: (m.author || [])
          .map((a) => [a.given, a.family].filter(Boolean).join(" "))
          .join(", "),
        kind: "paper",
        cover: "",
        year: m.published?.["date-parts"]?.[0]?.[0] || 0,
        description: (m.abstract || "").replace(/<[^>]*>/g, ""),
        tags: m.subject || [],
        source: "Crossref",
        total: 100,
        unit: "%",
        url: "https://doi.org/" + doi,
        ...(pdf
          ? {
              textUrl:
                u.origin +
                "/api/opds/file?url=" +
                encodeURIComponent(safeUrl(pdf).href),
              fileType: "pdf",
            }
          : {}),
      },
    });
  }
  if (path === "/api/catalogs" && request.method === "GET") {
    const source = u.searchParams.get("source");
    const q = clean(u.searchParams.get("q"), 150);
    const options = {
      genre: clean(u.searchParams.get("genre"), 80),
      lang: clean(u.searchParams.get("lang"), 20).toLowerCase(),
      sort: clean(u.searchParams.get("sort"), 20),
      decade: clean(u.searchParams.get("decade"), 20),
    };
    return json({
      items: await catalogCache.get(
        JSON.stringify([source, q, u.origin, options]),
        () => publicCatalog(source, q, u.origin, options),
      ),
    });
  }
  if (path === "/api/books/file" && request.method === "GET")
    return bookFile(u.searchParams.get("source"), u.searchParams.get("id"));
  if (path === "/api/papers/fulltext" && request.method === "GET") {
    const id = u.searchParams.get("id");
    if (!/^PMC\d{1,12}$/.test(id || "")) throw Error("Invalid paper identity.");
    const { document } = parseHTML(
      await remote(
        "https://www.ebi.ac.uk/europepmc/webservices/rest/" +
          id +
          "/fullTextXML",
        15000,
        "application/xml",
      ),
    );
    const sections = [
      ...document.querySelectorAll(
        "article-title,abstract p,body title,body p,ref-list title,ref-list mixed-citation",
      ),
    ]
      .map((n) => n.textContent.trim())
      .filter(Boolean);
    if (!sections.length)
      throw Error("Full text is unavailable for this paper.");
    return new Response(sections.join("\n\n"), {
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "public, max-age=3600",
      },
    });
  }
  if (path === "/api/books/public" && request.method === "GET") {
    const q = clean(u.searchParams.get("q"), 150);
    const genre = clean(u.searchParams.get("genre"), 80);
    const lang = canonicalLanguage(clean(u.searchParams.get("lang"), 20));
    const sort = clean(u.searchParams.get("sort"), 20);
    const genreRuleForBook = genre ? genreRule(genre, "book") : undefined;
    const genreTag = genreRuleForBook?.name || genre;
    const items = await bookSearchCache.get(
      JSON.stringify([q, genre, lang, sort, u.origin]),
      async () => {
        let results = [];
        try {
          const params = new URLSearchParams();
          if (q) params.set("search", q);
          if (genre) {
            params.set(
              "topic",
              (genreRuleForBook?.subject || genreRuleForBook?.name || genre)
                .toLowerCase(),
            );
          }
          if (lang) params.set("languages", lang);
          const queryString = params.toString();
          const d = JSON.parse(
            await remote(
              "https://gutendex.com/books/" +
                (queryString ? "?" + queryString : ""),
              6000,
            ),
          );
          results = (d.results || [])
            .filter((m) => m.copyright === false)
            .slice(0, 24)
            .map((m) => ({
              id: m.id,
              title: m.title,
              creator: m.authors.map((a) => a.name).join(", "),
              cover: m.formats["image/jpeg"] || "",
              tags: m.subjects.slice(0, 8),
              languages: m.languages || [],
              popularity: Number(m.download_count) || 0,
            }));
        } catch {
          const fallbackQuery = [q, genreTag].filter(Boolean).join(" ");
          const { document } = parseHTML(
            await remote(
              "https://www.gutenberg.org/ebooks/search.opds/?query=" +
                encodeURIComponent(fallbackQuery),
              12000,
            ),
          );
          results = [...document.querySelectorAll("entry")]
            .slice(0, 24)
            .flatMap((e) => {
              const id = e
                .querySelector("id")
                ?.textContent?.match(/ebooks\/(\d+)/)?.[1];
              return id
                ? [
                    {
                      id,
                      title:
                        e.querySelector("title")?.textContent || "Untitled",
                      creator:
                        e.querySelector("author name")?.textContent ||
                        "Project Gutenberg",
                      cover:
                        "https://www.gutenberg.org/cache/epub/" +
                        id +
                        "/pg" +
                        id +
                        ".cover.medium.jpg",
                      tags: ["Public domain in the USA"],
                      languages: [],
                      popularity: 0,
                    },
                  ]
                : [];
            });
        }
        return results.map((m) => ({
          id: "gutenberg:" + m.id,
          title: m.title,
          kind: "book",
          creator: m.creator,
          cover: m.cover,
          year: 0,
          popularity: m.popularity || 0,
          description:
            "Project Gutenberg text edition. Public-domain status can differ by country.",
          tags: [
            ...new Set([
              ...(m.tags || []),
              ...(genre ? [genreTag] : []),
            ]),
          ],
          languages: [
            ...new Set(
              (m.languages || [])
                .map((language) => isoFromLanguage(language))
                .filter(Boolean),
            ),
          ],
          source: "Project Gutenberg",
          total: 100,
          unit: "%",
          textUrl:
            u.origin +
            "/api/opds/file?url=" +
            encodeURIComponent(
              "https://www.gutenberg.org/cache/epub/" +
                m.id +
                "/pg" +
                m.id +
                ".txt",
            ),
          fileType: "txt",
          url: "https://www.gutenberg.org/ebooks/" + m.id,
        }));
      },
    );
    return json({ items });
  }
  if (path === "/api/papers/zotero" && request.method === "GET") {
    const library = u.searchParams.get("library");
    if (!/^\d{1,15}$/.test(library || ""))
      throw Error("Use a numeric public Zotero library ID.");
    return json({
      items: JSON.parse(
        await remote(
          "https://api.zotero.org/users/" +
            library +
            "/items/top?limit=100&v=3",
        ),
      ),
    });
  }
  if (path === "/api/opds/v2" && request.method === "POST") {
    const p = await body(request),
      url = safeUrl(p.endpoint).href;
    const { response: r, url: finalUrl } = await fetchOpds(url, 15000, env, user, {
      Accept: "application/opds+json, application/atom+xml",
    });
    if (!r.ok)
      throw Error(
        "Library returned " +
          r.status +
          ". Check the URL or connect library credentials in Accounts.",
      );
    return json({
      content: await readLimited(r, 4 * 1024 * 1024),
      url: finalUrl.href,
    });
  }
  if (path === "/api/opds/file" && request.method === "GET") {
    const url = safeUrl(u.searchParams.get("url")).href;
    const { response: r } = await fetchOpds(url, 60000, env, user);
    if (!r.ok || r.status >= 300)
      throw Error("Library download returned " + r.status);
    const type = r.headers.get("content-type") || "application/octet-stream";
    if (
      !/^(application\/(epub\+zip|pdf|zip|x-cbz|octet-stream)|text\/plain)/i.test(
        type,
      )
    ) {
      await r.body?.cancel();
      throw Error("Unsupported library download.");
    }
    if (Number(r.headers.get("content-length") || 0) > 100 * 1024 * 1024) {
      await r.body?.cancel();
      throw Error("File exceeds 100 MB.");
    }
    if (!r.body) throw Error("The library returned an empty file.");
    const reader = r.body.getReader();
    let count = 0;
    return new Response(
      new ReadableStream({
        async pull(controller) {
          try {
            const chunk = await reader.read();
            if (chunk.done) {
              controller.close();
              return;
            }
            count += chunk.value.length;
            if (count > 100 * 1024 * 1024) {
              await reader.cancel();
              throw Error("File exceeds 100 MB.");
            }
            controller.enqueue(chunk.value);
          } catch (error) {
            controller.error(error);
          }
        },
        cancel(reason) {
          return reader.cancel(reason);
        },
      }),
      {
        headers: {
          "Content-Type": type,
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        },
      },
    );
  }
  if (path === "/api/forum/subscriptions") {
    if (!user) return json({ error: "Sign in to follow discussions." }, 401);
    if (request.method === "GET") {
      const r = await env.DB.prepare(
        "SELECT thread_id FROM subscriptions WHERE user_id=?",
      )
        .bind(user.id)
        .all();
      return json({ ids: r.results.map((x) => x.thread_id) });
    }
    if (request.method === "POST") {
      const p = await body(request),
        id = clean(p.id, 100);
      if (p.follow) {
        const followed = await env.DB.prepare(
          "INSERT INTO subscriptions(id,user_id,thread_id) SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM threads WHERE id=?) ON CONFLICT(id) DO UPDATE SET id=excluded.id RETURNING thread_id",
        )
          .bind(user.id + ":" + id, user.id, id, id)
          .first();
        if (!followed) return json({ error: "Discussion not found." }, 404);
      } else
        await env.DB.prepare(
          "DELETE FROM subscriptions WHERE user_id=? AND thread_id=?",
        )
          .bind(user.id, id)
          .run();
      return json({ ok: true });
    }
    return json({ error: "Method not allowed." }, 405);
  }
  return null;
}
