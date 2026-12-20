import { remote, readLimited, safeUrl } from "./security.mjs";

/**
 * Resolve a MyAnimeList anime id to the identifier Torrentio (and every other
 * Stremio stream addon) can address: the IMDb id.
 *
 * Chain: AniList matches `idMal` exactly and supplies the titles (the same
 * metadata source Mochi already uses for accounts); Cinemeta, the bundled
 * metadata addon, supplies the IMDb id. No API keys, at most one AniList and
 * three Cinemeta requests per lookup, one bounded cache. A lookup that cannot
 * be verified fails honestly instead of guessing.
 */

const CACHE_MAX = 200;
const CACHE_TTL = 6 * 60 * 60 * 1000;
const FAILURE_TTL = 5 * 60 * 1000;
const cache = new Map();

export function clearStreamIdCache() {
  cache.clear();
}

function remember(key, value) {
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
  cache.set(key, { value, expires: Date.now() + (value.ok ? CACHE_TTL : FAILURE_TTL) });
  return value;
}

export function normalizeTitle(value) {
  return String(value || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** One bounded JSON POST to AniList's public GraphQL endpoint; no credentials. */
async function aniList(media) {
  const url = safeUrl("https://graphql.anilist.co");
  const response = await fetch(url.href, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      "User-Agent":
        "Mozilla/5.0 (compatible; Mochi/2.0; +https://mochi-media-garden.poordoomer.chatgpt.site)",
    },
    body: JSON.stringify({
      query:
        "query($idMal:Int){Media(idMal:$idMal,type:ANIME){id idMal format startDate{year} title{romaji english}}}",
      variables: { idMal: Number(media) },
    }),
    signal: AbortSignal.timeout(8500),
    redirect: "manual",
  });
  if (response.status >= 300 && response.status < 400)
    throw Error("AniList redirects.");
  if (!response.ok) throw Error("AniList returned " + response.status);
  if (Number(response.headers.get("content-length") || 0) > 256 * 1024)
    throw Error("AniList response is too large.");
  const body = JSON.parse(await readLimited(response, 256 * 1024));
  const result = body?.data?.Media;
  if (!result || String(result.idMal) !== media) throw Error("No AniList entry.");
  return result;
}

function titleCandidates(data) {
  const seen = new Set();
  const out = [];
  for (const value of [data?.title?.english, data?.title?.romaji]) {
    const text = typeof value === "string" ? value.trim().slice(0, 120) : "";
    const key = normalizeTitle(text);
    if (!text || !key || seen.has(key)) continue;
    seen.add(key);
    out.push(text);
  }
  return out.slice(0, 3);
}

export async function streamIdMapping(mal) {
  if (typeof mal !== "string" || !/^[1-9]\d{0,8}$/.test(mal))
    throw Error("Invalid MyAnimeList identifier.");
  const hit = cache.get(mal);
  if (hit && hit.expires > Date.now()) {
    if (!hit.value.ok) throw Error(hit.value.error);
    return hit.value.data;
  }
  const fail = (message) => {
    remember(mal, { ok: false, error: message });
    throw Error(message);
  };
  let data;
  try {
    data = await aniList(mal);
  } catch {
    fail(
      "AniList metadata for this anime could not be read. Try again later.",
    );
  }
  const titles = titleCandidates(data);
  if (!titles.length)
    fail("There is no title for this anime identifier.");
  const type = data.format === "MOVIE" ? "movie" : "series";
  const year = Number(data.startDate?.year) || 0;
  const wanted = new Set(titles.map(normalizeTitle));
  for (const title of titles) {
    let metas;
    try {
      const list = JSON.parse(
        await remote(
          "https://v3-cinemeta.strem.io/catalog/" +
            type +
            "/top/search=" +
            encodeURIComponent(title) +
            ".json",
          8500,
        ),
      );
      metas = Array.isArray(list?.metas) ? list.metas : [];
    } catch {
      continue;
    }
    const matches = metas
      .filter(
        (m) =>
          typeof m?.id === "string" &&
          /^tt\d{5,}$/.test(m.id) &&
          wanted.has(normalizeTitle(m.name)),
      )
      .slice(0, 9);
    if (!matches.length) continue;
    const sameYear = year
      ? matches.filter(
          (m) => Number(String(m.releaseInfo || "").slice(0, 4)) === year,
        )
      : [];
    const chosen = sameYear.length === 1 ? sameYear[0] : matches.length === 1 ? matches[0] : null;
    if (!chosen) continue;
    const value = remember(mal, {
      ok: true,
      data: {
        id: chosen.id,
        type,
        title: String(chosen.name || "").slice(0, 160),
        year: Number(String(chosen.releaseInfo || "").slice(0, 4)) || year || 0,
        source: "MyAnimeList → Cinemeta",
      },
    });
    return value.data;
  }
  return fail(
    "No IMDb entry matches this anime title, so stream sources cannot be searched for it.",
  );
}
