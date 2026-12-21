import { remote, safeUrl } from "./security.mjs";
import { createSingleFlightCache } from "./cache.mjs";
const searchCache = createSingleFlightCache({
  ttlMs: 2 * 60 * 1000,
  limit: 128,
});
export function cachedSearch(kind, q, page = 0) {
  return searchCache.get(JSON.stringify([kind, q, page]), () =>
    search(kind, q, page),
  );
}
export async function search(kind, q, page = 0) {
  const encoded = encodeURIComponent(q);
  const pageNumber = Math.max(0, Math.min(100, Math.trunc(Number(page)) || 0));
  if (kind === "anime" || kind === "manga") {
    try {
      const data = JSON.parse(
        await remote(
          "https://api.jikan.moe/v4/" +
            kind +
            (q ? "?q=" + encoded + "&" : "?order_by=score&sort=desc&") +
            "limit=24&sfw=true&page=" +
            (pageNumber + 1),
          4000,
        ),
      );
      return (data.data || []).map((m) => ({
        id: "mal:" + kind + ":" + m.mal_id,
        canonicalId: "mal:" + kind + ":" + m.mal_id,
        identifiers: { mal: m.mal_id },
        format:
          m.type === "Manhwa"
            ? "manhwa"
            : m.type === "Manhua"
              ? "manhua"
              : undefined,
        title: m.title,
        alternateTitles: (m.titles || []).map((t) => t.title).filter(Boolean),
        kind,
        creator: m.studios?.[0]?.name || m.authors?.[0]?.name || "MyAnimeList",
        cover: m.images?.jpg?.large_image_url || "",
        year: m.year || Number(m.published?.from?.slice(0, 4)) || 0,
        score: m.score?.toFixed(1),
        description: m.synopsis || "",
        tags: [
          ...(m.genres || []).map((g) => g.name),
          ...(m.type === "Manhwa" || m.type === "Manhua" ? [m.type] : []),
        ],
        source: "MyAnimeList",
        total: m.episodes || m.chapters || 1,
        unit: kind === "anime" ? "episodes" : "chapters",
        url: m.url,
      }));
    } catch {
      return await searchKitsu(kind, q, pageNumber);
    }
  }

  if (kind === "book") {
    const d = JSON.parse(
      await remote(
        "https://openlibrary.org/search.json?q=" +
          (encoded || "*") +
          "&limit=20&fields=key,title,author_name,first_publish_year,cover_i,isbn",
      ),
    );
    return (d.docs || []).map((m) => ({
      id: m.isbn?.[0] ? "isbn:" + m.isbn[0] : "openlibrary:" + m.key,
      title: m.title,
      kind: "book",
      creator: m.author_name?.join(", ") || "Unknown author",
      cover: m.cover_i
        ? "https://covers.openlibrary.org/b/id/" + m.cover_i + "-L.jpg"
        : "",
      year: m.first_publish_year || 0,
      description: "Discover editions and availability on Open Library.",
      tags: ["Books"],
      source: "Open Library",
      total: 1,
      unit: "volumes",
      url: "https://openlibrary.org" + m.key,
    }));
  }
  if (kind === "paper") {
    const d = JSON.parse(
      await remote(
        "https://api.crossref.org/works?" +
          (q ? "query=" + encoded : "sort=published&order=desc") +
          "&rows=24",
      ),
    );
    return (d.message?.items || []).map((m) => ({
      id: "doi:" + m.DOI.toLowerCase(),
      identifiers: { doi: m.DOI },
      title: m.title?.[0] || "Untitled paper",
      kind: "paper",
      creator:
        m.author
          ?.slice(0, 3)
          .map((a) => [a.given, a.family].join(" "))
          .join(", ") ||
        m.publisher ||
        "Research",
      cover: "/assets/attention.svg",
      year: m.published?.["date-parts"]?.[0]?.[0] || 0,
      description: (
        m.abstract ||
        "Research metadata from Crossref. Open the publication to check full-text access."
      ).replace(/<[^>]+>/g, ""),
      tags: [...(m.subject || []).slice(0, 2), "Research"],
      source: "Crossref",
      total: 1,
      unit: "papers",
      url: "https://doi.org/" + m.DOI,
    }));
  }
  if (kind === "movie" || kind === "series") {
    const d = JSON.parse(
      await remote(
        (q
          ? "https://v3-cinemeta.strem.io/catalog/"
          : "https://cinemeta-catalogs.strem.io/top/catalog/") +
          kind +
          "/top" +
          (q ? "/search=" + encoded : "") +
          ".json",
      ),
    );
    return (d.metas || []).map((m) => ({
      id: "imdb:" + m.id,
      title: m.name,
      kind,
      creator: "Cinemeta",
      cover: m.poster || "",
      year: Number(m.releaseInfo?.slice(0, 4)) || 0,
      description:
        m.description || "Find metadata and install a stream addon to watch.",
      tags: m.genres || [],
      source: "Cinemeta",
      total: 1,
      unit: "movies",
      url: "https://www.imdb.com/title/" + m.id + "/",
    }));
  }
  return [];
}
export async function manifest(endpoint) {
  const u = safeUrl(endpoint);
  if (!u.pathname.endsWith("/manifest.json"))
    u.pathname = u.pathname.replace(/\/$/, "") + "/manifest.json";
  const d = JSON.parse(await remote(u.href));
  if (
    !d.id ||
    !d.name ||
    !Array.isArray(d.resources) ||
    !Array.isArray(d.types)
  )
    throw new Error("This is not a valid Stremio addon manifest.");
  if (
    typeof d.id !== "string" ||
    typeof d.name !== "string" ||
    d.id.length > 200 ||
    d.name.length > 160 ||
    d.resources.length > 12 ||
    d.types.length > 12 ||
    !d.types.every((t) => typeof t === "string") ||
    (d.catalogs &&
      (!Array.isArray(d.catalogs) ||
        d.catalogs.length > 100 ||
        !d.catalogs.every(
          (c) =>
            c &&
            typeof c.id === "string" &&
            typeof c.type === "string" &&
            (c.extra === undefined ||
              (Array.isArray(c.extra) &&
                c.extra.length <= 20 &&
                c.extra.every((x) => x && typeof x.name === "string"))),
        )))
  )
    throw new Error("Invalid addon manifest fields.");
  if (
    !d.resources.every(
      (r) =>
        typeof r === "string" ||
        (r &&
          typeof r.name === "string" &&
          [r.types, r.idPrefixes].every(
            (a) =>
              a === undefined ||
              (Array.isArray(a) &&
                a.length <= 100 &&
                a.every((v) => typeof v === "string")),
          )),
    )
  )
    throw new Error("Invalid resource declarations.");
  return {
    id: d.id,
    name: d.name,
    description: d.description,
    types: d.types,
    resources: d.resources,
    catalogs: d.catalogs || [],
    endpoint: u.href,
    enabled: true,
    version: d.version || "1.0.0",
  };
}
export async function resource(p) {
  const u = safeUrl(p.endpoint);
  if (!["catalog", "meta", "stream", "subtitles"].includes(p.resource))
    throw new Error("Unsupported addon resource.");
  if (
    ![
      "movie",
      "series",
      "anime",
      "other",
      "tv",
      "channel",
      "book",
      "manga",
      "paper",
    ].includes(p.type)
  )
    throw new Error("Unsupported media type.");
  if (
    typeof p.id !== "string" ||
    p.id.length > 500 ||
    p.id === "." ||
    p.id === ".."
  )
    throw new Error("Invalid media identifier.");
  if (
    p.extra &&
    (typeof p.extra !== "string" ||
      p.extra.length > 2048 ||
      /[\/\\#?]/.test(p.extra))
  )
    throw new Error("Invalid addon parameters. Encode parameter values.");
  u.pathname =
    u.pathname.replace(/\/manifest.json$/, "").replace(/\/$/, "") +
    "/" +
    p.resource +
    "/" +
    encodeURIComponent(p.type) +
    "/" +
    encodeURIComponent(p.id) +
    (p.extra ? "/" + p.extra : "") +
    ".json";
  // Cinemeta moved its public top shelves to this fixed host. Do not follow
  // arbitrary addon redirects or forward configured query credentials there.
  if (
    u.hostname === "v3-cinemeta.strem.io" &&
    !u.search &&
    /^\/catalog\/(movie|series)\/top(?:\/[^/]+)?\.json$/.test(u.pathname) &&
    !new URLSearchParams(p.extra || "").has("search")
  ) {
    u.hostname = "cinemeta-catalogs.strem.io";
    u.pathname = "/top" + u.pathname;
  }
  return JSON.parse(await remote(u.href));
}

function kitsuPoster(image) {
  const cover = image?.large || image?.original || "";
  if (!cover) return { cover: "" };
  const dimensions = image?.meta?.dimensions || {};
  const preferred = image?.large
    ? dimensions.large
    : dimensions.original || dimensions.large;
  const candidates = Object.values(dimensions).filter(
    (entry) =>
      entry &&
      Number.isFinite(entry.width) &&
      Number.isFinite(entry.height) &&
      entry.width > 0 &&
      entry.height > 0,
  );
  const chosen =
    preferred && Number.isFinite(preferred.width) && preferred.width > 0
      ? preferred
      : candidates.sort((a, b) => b.width * b.height - a.width * a.height)[0];
  return {
    cover,
    ...(chosen
      ? {
          coverWidth: Math.round(chosen.width),
          coverHeight: Math.round(chosen.height),
        }
      : {}),
  };
}
export async function searchKitsu(kind, q, page = 0) {
  const offset =
    Math.max(0, Math.min(100, Math.trunc(Number(page)) || 0)) * 20;
  const data = JSON.parse(
    await remote(
      "https://kitsu.app/api/edge/" +
        kind +
        (q
          ? "?filter%5Btext%5D=" + encodeURIComponent(q) + "&"
          : "?sort=-averageRating&") +
        "page%5Blimit%5D=20&page%5Boffset%5D=" +
        offset +
        "&include=mappings",
      12000,
      "application/vnd.api+json",
    ),
  );
  const mappings = new Map(
    (data.included || [])
      .filter((x) => x.type === "mappings")
      .map((x) => [x.id, x.attributes]),
  );
  return (data.data || []).map((m) => {
    const a = m.attributes || {};
    const mapping = (m.relationships?.mappings?.data || [])
      .map((x) => mappings.get(x.id))
      .find((x) => x?.externalSite === "myanimelist/" + kind);
    return {
      id: mapping
        ? "mal:" + kind + ":" + mapping.externalId
        : "kitsu:" + kind + ":" + m.id,
      title: a.titles?.en || a.titles?.en_jp || a.canonicalTitle || "Untitled",
      kind,
      ...(kind === "anime"
        ? { sourceId: "kitsu:" + m.id, sourceType: "series" }
        : {}),
      creator: "Kitsu catalog",
      ...kitsuPoster(a.posterImage),
      year: Number(a.startDate?.slice(0, 4)) || 0,
      score: a.averageRating
        ? (Number(a.averageRating) / 10).toFixed(1)
        : undefined,
      description: a.synopsis || "",
      tags: [kind === "anime" ? "Anime" : "Manga"],
      source: "Kitsu",
      total: a.episodeCount || a.chapterCount || 1,
      unit: kind === "anime" ? "episodes" : "chapters",
      url: "https://kitsu.app/" + kind + "/" + m.id,
    };
  });
}

// Kitsu supplies the exact MAL cross-reference. Never substitute a title search.

// ---------------------------------------------------------------------------
// Source health classification.
//
// Pure and offline: a sample is an observation recorded from a live check
// (docs/verification-v4.md) or the shape returned by POST /api/source-health.
// The client twin lives in src/core/streamSearch.ts (classifySourceHealth) and
// tests/source-health.test.mjs asserts both agree on the recorded cases.
// ---------------------------------------------------------------------------
const HEALTH_TIMEOUT = /timeout|timed out|aborted|deadline exceeded/i;
const HEALTH_CONFIGURATION =
  /enter a valid https url|use a public https|private network|without a query|configuration page|configuration link|invalid encoding|repeated settings|invalid settings|official torrentio manifest link|declared hosts/i;
const HEALTH_MALFORMED =
  /invalid [\w\u2019'-]+ (?:response|title|chapter|page|addon|manifest|pagination)|invalid pagination cursor|unsupported .*schema|not valid json|unexpected token|unexpected end of json|malformed|not a valid stremio addon manifest|invalid resource declarations|invalid catalog|invalid stream data|instead of an epub/i;
const HEALTH_RATE = /returned 429|status 429|http 429|rate limit|too many requests/i;
const HEALTH_SERVER =
  /returned 5\d\d|status 5\d\d|http 5\d\d|service unavailable|bad gateway|internal server error/i;
const HEALTH_REFUSED =
  /refus|denied|forbidden|unauthori[sz]ed|returned 40[0-9]|status 40[0-9]|http 40[0-9]/i;

/** Diagnostics keep the host and path but never a query string. */
export function sanitizeHealthMessage(value) {
  return String(value ?? "")
    .replace(/https?:\/\/[^\s"'<>]+/g, (found) => {
      try {
        const url = new URL(found);
        return url.origin + url.pathname;
      } catch {
        return "[url]";
      }
    })
    .slice(0, 300);
}

/**
 * Classify one recorded or observed source sample without any network access.
 * healthy: the request succeeded with a usable shape.
 * degraded: transient failure - retry later (timeout, 429, 5xx, unknown).
 * dead: the sample cannot be used until something is fixed (refusal, broken
 * configuration or a malformed response).
 */
export function sourceHealthVerdict(sample = {}) {
  const raw =
    typeof sample.error === "string"
      ? sample.error
      : typeof sample.message === "string"
        ? sample.message
        : "";
  const message = sanitizeHealthMessage(raw);
  const httpStatus = Number.isInteger(sample.httpStatus)
    ? sample.httpStatus
    : null;
  const verdict = (state, reason, retryable) => ({
    state,
    reason,
    retryable,
    message,
  });
  if (sample.timedOut || HEALTH_TIMEOUT.test(message))
    return verdict("degraded", "timeout", true);
  if (sample.malformed || HEALTH_MALFORMED.test(message))
    return verdict("dead", "malformed", false);
  if (sample.configError || HEALTH_CONFIGURATION.test(message))
    return verdict("dead", "configuration", false);
  if (httpStatus === 429 || HEALTH_RATE.test(message))
    return verdict("degraded", "rate-limited", true);
  if ((httpStatus !== null && httpStatus >= 500) || HEALTH_SERVER.test(message))
    return verdict("degraded", "server-error", true);
  if (httpStatus !== null && httpStatus >= 400)
    return verdict("dead", "refused", false);
  if (HEALTH_REFUSED.test(message)) return verdict("dead", "refused", false);
  if (sample.offline || sample.unavailable || message)
    return verdict("degraded", "unavailable", true);
  return verdict("healthy", "ok", false);
}

export function sourceHealthReport(entries = []) {
  const sources = entries.map((entry) => ({
    id: entry.id,
    name: entry.name || entry.id,
    source:
      typeof entry.source === "string" ? sanitizeHealthMessage(entry.source) : "",
    recordedAt: entry.recordedAt || null,
    ...sourceHealthVerdict(entry.sample || {}),
  }));
  return {
    report: "mochi-source-health/1",
    summary: {
      healthy: sources.filter((entry) => entry.state === "healthy").length,
      degraded: sources.filter((entry) => entry.state === "degraded").length,
      dead: sources.filter((entry) => entry.state === "dead").length,
    },
    sources,
  };
}

export async function animeMapping(mal) {
  if (!/^[1-9]\d{0,8}$/.test(mal))
    throw Error("Invalid MyAnimeList identifier.");
  const query = new URLSearchParams({
    "filter[externalSite]": "myanimelist/anime",
    "filter[externalId]": mal,
    include: "item",
  });
  const result = JSON.parse(
    await remote(
      "https://kitsu.app/api/edge/mappings?" + query,
      8500,
      "application/vnd.api+json",
    ),
  );
  const matches = result.data.filter(
    (m) =>
      m.attributes?.externalSite === "myanimelist/anime" &&
      String(m.attributes.externalId) === mal &&
      m.relationships?.item?.data?.type === "anime",
  );
  const id = matches[0]?.relationships.item.data.id;
  if (matches.length !== 1 || !/^\d+$/.test(id))
    throw Error(
      "There is no unique Kitsu match for this series. Try a different edition.",
    );
  const count = result.included?.find((m) => m.type === "anime" && m.id === id)
    ?.attributes?.episodeCount;
  return {
    sourceId: "kitsu:" + id,
    episodes: Number.isSafeInteger(count) && count > 0 ? count : null,
  };
}
