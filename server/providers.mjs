import { remote, safeUrl } from "./security.mjs";
import { createSingleFlightCache } from "./cache.mjs";
import {
  decadeMatches,
  genreMatches,
  genreRule,
  isoFromLanguage,
  languageMatches,
  marcForLanguage,
} from "../shared/search-catalog.ts";
import {
  matchBundledBookEdition,
  normalizeIsbn,
  pickOpenLibraryTitle,
} from "../shared/book-editions.ts";
const searchCache = createSingleFlightCache({
  ttlMs: 2 * 60 * 1000,
  limit: 128,
});
const allowedSorts = new Set([
  "relevance",
  "score",
  "popular",
  "newest",
  "oldest",
  "title",
]);
function normalizeSearchOptions(filters = {}) {
  const value = (input, max) =>
    typeof input === "string" ? input.trim().slice(0, max) : "";
  const sort = value(filters?.sort, 20);
  return {
    genre: value(filters?.genre, 80),
    lang: value(filters?.lang, 20).toLowerCase(),
    decade: value(filters?.decade, 20),
    sort: allowedSorts.has(sort) ? sort : "relevance",
  };
}
function filterSearchItems(items, options, kinds = []) {
  return items.filter((m) => {
    if (kinds.length && !kinds.includes(m.kind)) return false;
    if (options.genre && !genreMatches(m.tags, options.genre)) return false;
    if (options.decade && !decadeMatches(m.year, options.decade)) return false;
    if (options.lang && !languageMatches(m.languages, options.lang))
      return false;
    return true;
  });
}
export function cachedSearch(kind, q, page = 0, filters = {}) {
  const options = normalizeSearchOptions(filters);
  return searchCache.get(JSON.stringify([kind, q, page, options]), () =>
    search(kind, q, page, options),
  );
}
function jikanUrl(kind, q, pageNumber, options = {}) {
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  else if (!options.sort || options.sort === "relevance" || options.sort === "score") {
    params.set("order_by", "score");
    params.set("sort", "desc");
  }
  if (options.sort === "score") {
    params.set("order_by", "score");
    params.set("sort", "desc");
  } else if (options.sort === "popular") {
    params.set("order_by", "members");
    params.set("sort", "desc");
  } else if (options.sort === "newest") {
    params.set("order_by", "start_date");
    params.set("sort", "desc");
  } else if (options.sort === "oldest") {
    params.set("order_by", "start_date");
    params.set("sort", "asc");
  } else if (options.sort === "title") {
    params.set("order_by", "title");
    params.set("sort", "asc");
  }
  params.set("limit", "24");
  params.set("sfw", "true");
  params.set("page", String(pageNumber + 1));
  return "https://api.jikan.moe/v4/" + kind + "?" + params;
}
function jikanMedia(kind, m) {
  return {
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
    year:
      m.year ||
      Number(String(m.published?.from || "").slice(0, 4)) ||
      Number(String(m.aired?.from || "").slice(0, 4)) ||
      0,
    score: m.score?.toFixed(1),
    ratingSource: "MyAnimeList",
    popularity: Number(m.members) || Number(m.favorites) || 0,
    description: m.synopsis || "",
    tags: [
      ...new Set([
        ...(m.genres || []).map((g) => g.name),
        ...(m.themes || []).map((g) => g.name),
        ...(m.demographics || []).map((g) => g.name),
        ...(m.type === "Manhwa" || m.type === "Manhua" ? [m.type] : []),
      ]),
    ],
    languages: kind === "anime" ? ["ja"] : [],
    source: "MyAnimeList",
    total: m.episodes || m.chapters || 1,
    unit: kind === "anime" ? "episodes" : "chapters",
    url: m.url,
  };
}
function moderateYear(year) {
  return Number.isFinite(Number(year)) && Number(year) > 0 ? Number(year) : 0;
}
export async function search(kind, q, page = 0, filters = {}) {
  const options = normalizeSearchOptions(filters);
  const pageNumber = Math.max(0, Math.min(100, Math.trunc(Number(page)) || 0));
  if (kind === "anime" || kind === "manga") {
    // Kitsu supports category filters and platform sort orders directly.
    if (options.genre || options.decade || options.sort !== "relevance") {
      try {
        return filterSearchItems(
          await searchKitsu(kind, q, pageNumber, options),
          options,
          [kind],
        );
      } catch {
        // Fall through to Jikan below.
      }
    }
    try {
      const data = JSON.parse(
        await remote(jikanUrl(kind, q, pageNumber, options), 4000),
      );
      const items = (data.data || []).map((m) => jikanMedia(kind, m));
      return filterSearchItems(items, options, [kind]);
    } catch {
      const fallback = await searchKitsu(kind, q, pageNumber, options);
      return filterSearchItems(fallback, options, [kind]);
    }
  }

  if (kind === "book") {
    const rule = options.genre ? genreRule(options.genre, "book") : undefined;
    const parts = [];
    if (q) parts.push("(" + q + ")");
    if (options.genre) {
      const subject = (rule?.subject || options.genre).replace(/["\\]/g, " ");
      parts.push('subject:"' + subject + '"');
    }
    if (options.lang) {
      const marc = marcForLanguage(options.lang);
      if (marc) parts.push("language:" + marc);
    }
    const params = new URLSearchParams({
      // Open Library rejects queries shorter than three characters (and "*").
      q: parts.join(" AND ") || 'subject:"fiction"',
      limit: options.sort === "score" ? "40" : "24",
      fields:
        "key,title,author_name,first_publish_year,cover_i,isbn,language,subject,ratings_average,ratings_count,edition_count,editions",
    });
    const sortMap = {
      score: "editions",
      popular: "editions",
      newest: "new",
      oldest: "old",
      title: "title",
    };
    if (sortMap[options.sort]) params.set("sort", sortMap[options.sort]);
    else if (!q && !options.genre && !options.lang)
      params.set("sort", "editions");
    const d = JSON.parse(
      await remote("https://openlibrary.org/search.json?" + params),
    );
    const items = (d.docs || []).map((m) => {
      const year = moderateYear(m.first_publish_year);
      const rating = Number(m.ratings_average);
      const languages = [
        ...new Set(
          (m.language || [])
            .map((language) => isoFromLanguage(language))
            .filter(Boolean),
        ),
      ].slice(0, 20);
      const bundled = matchBundledBookEdition({
        isbn: m.isbn,
        key: m.key,
      });
      const isbn = bundled
        ? normalizeIsbn(bundled.isbn)
        : (m.isbn || []).map(normalizeIsbn).find(Boolean) || "";
      return {
        id: bundled
          ? bundled.id
          : isbn
            ? "isbn:" + isbn
            : "openlibrary:" + m.key,
        ...(isbn ? { identifiers: { isbn } } : {}),
        title: pickOpenLibraryTitle(m.title, m.editions, bundled),
        kind: "book",
        creator:
          bundled?.creator ||
          m.author_name?.join(", ") ||
          "Unknown author",
        cover: m.cover_i
          ? "https://covers.openlibrary.org/b/id/" + m.cover_i + "-L.jpg"
          : "",
        year,
        ...(Number.isFinite(rating) && rating > 0
          ? { score: rating.toFixed(1), ratingSource: "Open Library" }
          : {}),
        popularity:
          Number(m.edition_count) || Number(m.ratings_count) || 0,
        description: "Discover editions and availability on Open Library.",
        tags: [
          ...new Set([
            ...(m.subject || []).slice(0, 12),
            ...(rule ? [rule.name] : []),
          ]),
        ],
        languages,
        source: "Open Library",
        total: 1,
        unit: "volumes",
        url: "https://openlibrary.org" + m.key,
      };
    });
    if (options.sort === "score")
      items.sort(
        (a, b) =>
          Number(parseFloat(b.score || "") || -1) -
            Number(parseFloat(a.score || "") || -1) ||
          (b.popularity || 0) - (a.popularity || 0),
      );
    return items;
  }
  if (kind === "paper") {
    const rule = options.genre ? genreRule(options.genre, "paper") : undefined;
    const params = new URLSearchParams({ rows: "24" });
    const query = [q, options.genre ? rule?.subject || options.genre : ""]
      .filter(Boolean)
      .join(" ");
    if (query) params.set("query.bibliographic", query);
    const sortMap = {
      score: ["is-referenced-by-count", "desc"],
      popular: ["is-referenced-by-count", "desc"],
      newest: ["published", "desc"],
      oldest: ["published", "asc"],
    };
    if (sortMap[options.sort]) {
      params.set("sort", sortMap[options.sort][0]);
      params.set("order", sortMap[options.sort][1]);
    } else if (!query) {
      params.set("sort", "published");
      params.set("order", "desc");
    }
    const d = JSON.parse(
      await remote("https://api.crossref.org/works?" + params),
    );
    return (d.message?.items || []).map((m) => {
      const citations = Number(m["is-referenced-by-count"]) || 0;
      const year =
        m.published?.["date-parts"]?.[0]?.[0] ||
        m.issued?.["date-parts"]?.[0]?.[0] ||
        0;
      return {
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
        year,
        citations,
        popularity: citations,
        ratingSource: "Crossref citations",
        description: (
          m.abstract ||
          "Research metadata from Crossref. Open the publication to check full-text access."
        ).replace(/<[^>]+>/g, ""),
        tags: [
          ...new Set([
            ...(m.subject || []).slice(0, 6),
            ...(rule ? [rule.name] : []),
            "Research",
          ]),
        ],
        languages: m.language ? [isoFromLanguage(m.language)].filter(Boolean) : [],
        source: "Crossref",
        total: 1,
        unit: "papers",
        url: "https://doi.org/" + m.DOI,
      };
    });
  }
  if (kind === "movie" || kind === "series") {
    const d = JSON.parse(
      await remote(
        (q
          ? "https://v3-cinemeta.strem.io/catalog/"
          : "https://cinemeta-catalogs.strem.io/top/catalog/") +
          kind +
          "/top" +
          (q ? "/search=" + encodeURIComponent(q) : "") +
          ".json",
      ),
    );
    const items = (d.metas || []).map((m) => {
      const imdb = String(m.imdbRating || "");
      return {
        id: "imdb:" + m.id,
        title: m.name,
        kind,
        creator: "Cinemeta",
        cover: m.poster || "",
        year: Number(m.releaseInfo?.slice(0, 4)) || 0,
        ...(/^\d+(?:\.\d+)?$/.test(imdb) ? { score: imdb, ratingSource: "IMDb" } : {}),
        popularity: Number(m.popularity) || 0,
        description:
          m.description || "Find metadata and install a stream addon to watch.",
        tags: m.genres || [],
        source: "Cinemeta",
        total: 1,
        unit: kind === "series" ? "series" : "movies",
        url: "https://www.imdb.com/title/" + m.id + "/",
      };
    });
    return filterSearchItems(items, options, [kind]);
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
export async function searchKitsu(kind, q, page = 0, filters = {}) {
  const options = normalizeSearchOptions(filters);
  const offset =
    Math.max(0, Math.min(100, Math.trunc(Number(page)) || 0)) * 20;
  const params = new URLSearchParams();
  if (q) params.set("filter[text]", q);
  const rule = options.genre ? genreRule(options.genre, kind) : undefined;
  if (rule?.kitsu) params.set("filter[categories]", rule.kitsu);
  const sortMap = {
    score: "-averageRating",
    popular: "-userCount",
    newest: "-startDate",
    oldest: "startDate",
    title: "canonicalTitle",
  };
  if (sortMap[options.sort]) params.set("sort", sortMap[options.sort]);
  else if (!q) params.set("sort", "-averageRating");
  params.set("page[limit]", "20");
  params.set("page[offset]", String(offset));
  params.set("include", "mappings,categories");
  const data = JSON.parse(
    await remote(
      "https://kitsu.app/api/edge/" + kind + "?" + params,
      12000,
      "application/vnd.api+json",
    ),
  );
  const mappings = new Map(
    (data.included || [])
      .filter((x) => x.type === "mappings")
      .map((x) => [x.id, x.attributes]),
  );
  const categories = new Map(
    (data.included || [])
      .filter((x) => x.type === "categories")
      .map((x) => [x.id, x.attributes?.title || x.attributes?.slug]),
  );
  return (data.data || []).map((m) => {
    const a = m.attributes || {};
    const mapping = (m.relationships?.mappings?.data || [])
      .map((x) => mappings.get(x.id))
      .find((x) => x?.externalSite === "myanimelist/" + kind);
    const categoryTags = (m.relationships?.categories?.data || [])
      .map((x) => categories.get(x.id))
      .map((name) => genreRule(name)?.name)
      .filter(Boolean);
    const tags = [
      ...new Set([
        ...(categoryTags.length
          ? categoryTags
          : [kind === "anime" ? "Anime" : "Manga"]),
        ...(rule?.kitsu ? [rule.name] : []),
      ]),
    ];
    const subtype =
      typeof a.subtype === "string" && /^(manga|manhwa|manhua)$/i.test(a.subtype)
        ? a.subtype.toLowerCase()
        : undefined;
    return {
      id: mapping
        ? "mal:" + kind + ":" + mapping.externalId
        : "kitsu:" + kind + ":" + m.id,
      title: a.titles?.en || a.titles?.en_jp || a.canonicalTitle || "Untitled",
      kind,
      ...(subtype ? { format: subtype } : {}),
      ...(kind === "anime"
        ? { sourceId: "kitsu:" + m.id, sourceType: "series" }
        : {}),
      creator: "Kitsu catalog",
      ...kitsuPoster(a.posterImage),
      year: Number(a.startDate?.slice(0, 4)) || 0,
      score: a.averageRating
        ? (Number(a.averageRating) / 10).toFixed(1)
        : undefined,
      ratingSource: "Kitsu",
      popularity: Number(a.userCount) || Number(a.favoritesCount) || 0,
      description: a.synopsis || "",
      tags,
      languages: kind === "anime" ? ["ja"] : [],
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
