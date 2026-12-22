import type { Media, Addon } from "../core/types";
import type { SearchOptions } from "../../shared/search-catalog";
import { communityRequest, connectCommunity } from "../core/community";
import { createBoundedCache } from "../core/cache";
import { apiOrigin } from "../core/platform";
import { catalogItems, streamTarget, TORRENTIO_ID } from "./stremio";
import { torrentioBrowserStreams } from "./torrentioTransport";
export const providerDefinitions = [
  ...[
    { id: "mangakatana", name: "MangaKatana" },
    { id: "mangak", name: "MangaK (MangaBuddy)" },
    { id: "asura", name: "Asura" },
  ].map((s) => ({
    ...s,
    subtitle: "Manga & manhwa · read inside Mochi",
    initial: s.name[0],
    color: "#9d85bd",
    category: "Anime & manga",
    status: "Read in Mochi",
    description:
      "Bundled HTTP source: search, chapters, image pages and offline reading. Source availability and chapter access can vary.",
  })),
  {
    id: "europepmc",
    name: "Europe PMC",
    subtitle: "Open biomedical full text",
    initial: "P",
    color: "#87b8a6",
    category: "Research",
    status: "Read in Mochi",
    description:
      "Search open-access research and read its full text inside Mochi.",
  },
  {
    id: "jikan",
    name: "MyAnimeList + Kitsu",
    subtitle: "Anime & manga discovery",
    initial: "M",
    color: "#638dc5",
    category: "Anime & manga",
    status: "Built in",
    description:
      "Search public anime and manga metadata through Jikan, with Kitsu as a fallback. Media playback comes from installed sources.",
  },
  {
    id: "openlibrary",
    name: "Open Library",
    subtitle: "A world of books",
    initial: "O",
    color: "#a6a36f",
    category: "Books",
    status: "Built in",
    description:
      "Search book metadata and follow links to available lending editions.",
  },
  {
    id: "gutenberg",
    name: "Project Gutenberg",
    subtitle: "Classics, freely yours",
    initial: "G",
    color: "#b3957b",
    category: "Books",
    status: "Built in",
    description: "Read and save our included public-domain classics offline.",
  },
  {
    id: "crossref",
    name: "Crossref",
    subtitle: "Research without borders",
    initial: "C",
    color: "#88a6b0",
    category: "Research",
    status: "Built in",
    description:
      "Search research metadata and open DOI links. Download availability is determined by the publisher.",
  },
  {
    id: "cinemeta",
    name: "Cinemeta",
    subtitle: "Movies & series metadata",
    initial: "C",
    color: "#a78ac6",
    category: "Movies",
    status: "Built in",
    description:
      "Movie catalogs using the Stremio protocol. Install a stream addon for playback.",
  },
  {
    id: "stremio",
    name: "Stremio addons",
    subtitle: "Bring your own universe",
    initial: "S",
    color: "#9d85bd",
    category: "Movies",
    status: "Add manifest",
    description:
      "Install HTTPS manifest URLs for catalog, meta, stream, and subtitle resources. Desktop can stream compatible torrent video or launch installed external players.",
  },
  {
    id: "opds",
    name: "OPDS library",
    subtitle: "Your library, connected",
    initial: "O",
    color: "#87b8a6",
    category: "Books",
    status: "Connect",
    description:
      "Browse OPDS 1/2 navigation and acquisitions in Library tools. Connect private HTTPS library credentials in Accounts.",
  },
  {
    id: "anna",
    searchUrl: "https://annas-archive.gl/search?q={query}",
    name: "Anna’s Archive",
    subtitle: "Find books & papers",
    initial: "A",
    color: "#c49a9f",
    category: "Books",
    status: "External search",
    description:
      "Open title searches on the service. This adapter does not scrape or bypass access controls.",
  },
  {
    id: "kindle",
    name: "Kindle",
    subtitle: "Your reading collection",
    initial: "K",
    color: "#b89468",
    category: "Books",
    status: "Import / open",
    description:
      "Import DRM-free EPUB/PDF/TXT exports or open Kindle’s official web reader. Amazon does not offer a general third-party reading API.",
  },
  {
    id: "local",
    name: "Local files",
    subtitle: "Little treasures from your device",
    initial: "↥",
    color: "#d2a4b9",
    category: "All media",
    status: "Import files",
    description:
      "EPUB, PDF, TXT, CBZ, MP4, and WebM stay on this device in IndexedDB.",
  },
  {
    id: "standardebooks",
    name: "Standard Ebooks",
    subtitle: "Public-domain EPUB editions · in Mochi",
    initial: "S",
    color: "#9d85bd",
    category: "Books",
    status: "Read in Mochi",
    description:
      "Browse edited public-domain editions and open their EPUBs in Mochi. Public feed access and country availability vary.",
    searchUrl: "https://standardebooks.org/ebooks?query={query}",
  },
  {
    id: "internetarchive",
    name: "Internet Archive",
    subtitle: "Unrestricted Internet Archive EPUB · in Mochi",
    initial: "I",
    color: "#87b8a6",
    category: "Books",
    status: "Read in Mochi",
    description:
      "Search archived collections for unrestricted EPUBs. Collection and license terms vary; lending items stay on archive.org.",
    searchUrl: "https://archive.org/search?query={query}",
  },
  {
    id: "doab",
    name: "Directory of Open Access Books",
    subtitle: "Academic books, openly available",
    initial: "D",
    color: "#c49a9f",
    category: "Books",
    status: "External search",
    description: "Peer-reviewed open access books from academic publishers.",
    searchUrl: "https://directory.doabooks.org/discover?query={query}",
  },
  {
    id: "zlibrary",
    name: "Z-Library",
    subtitle: "Open the service\u2019s own search",
    initial: "Z",
    color: "#638dc5",
    category: "Books",
    status: "External search",
    description:
      "External title search only. Service domains and access vary; no password collection or download scraping.",
    searchUrl: "https://z-library.sk/s/{query}",
  },
  {
    id: "arxiv",
    name: "arXiv",
    subtitle: "Open PDFs · read inside Mochi",
    initial: "a",
    color: "#9d85bd",
    category: "Research",
    status: "Read in Mochi",
    description:
      "Open preprints with PDF editions. Import the downloaded PDF for offline reading.",
    searchUrl: "https://arxiv.org/search/?query={query}&searchtype=all",
  },
  {
    id: "pubmed",
    name: "PubMed Central",
    subtitle: "Open biomedical literature",
    initial: "P",
    color: "#87b8a6",
    category: "Research",
    status: "External search",
    description: "Search full-text biomedical research in the public archive.",
    searchUrl: "https://pmc.ncbi.nlm.nih.gov/?term={query}",
  },
  {
    id: "openalex",
    name: "OpenAlex",
    subtitle: "Open-access PDF editions",
    initial: "O",
    color: "#c49a9f",
    category: "Research",
    status: "Read in Mochi",
    description:
      "Discover research, authors and institutions in an open scholarly index.",
    searchUrl:
      "https://openalex.org/works?page=1&filter=default.search:{query}",
  },
  {
    id: "semanticscholar",
    name: "Semantic Scholar",
    subtitle: "Find your next paper",
    initial: "S",
    color: "#638dc5",
    category: "Research",
    status: "External search",
    description:
      "Search paper metadata and follow links to available full text.",
    searchUrl: "https://www.semanticscholar.org/search?q={query}",
  },
  {
    id: "mangafreak",
    name: "MangaFreak",
    subtitle: "English manga chapters",
    initial: "M",
    color: "#b48ba0",
    category: "Anime & manga",
    status: "Read in Mochi",
    description:
      "A fourth independently implemented Mihon-compatible web source, with search, chapters and page images inside Mochi.",
  },
  {
    id: "mangadex",
    name: "MangaDex",
    subtitle: "Multilingual chapters, inside Mochi",
    initial: "M",
    color: "#9d85bd",
    category: "Anime & manga",
    status: "Built in",
    description:
      "Search manga, choose a translation and read chapter pages in Mochi. A web port of the Tachiyomi/Mihon source contract.",
  },
  {
    id: "mangapill",
    name: "MangaPill",
    subtitle: "English manga, inside Mochi",
    initial: "M",
    color: "#87b8a6",
    category: "Anime & manga",
    status: "Built in",
    description:
      "Search, chapters and image pages in our immersive reader. Based on the source protocol maintained by Keiyoushi.",
  },
  {
    id: "weebcentral",
    name: "Weeb Central",
    subtitle: "English manga, inside Mochi",
    initial: "W",
    color: "#c49a9f",
    category: "Anime & manga",
    status: "Built in",
    description: "Search and read manga chapters directly in Mochi.",
  },
  ...[
    ["mangastarz", "Manga Starz", "Arabic manga & manhwa"],
    ["mangalek", "Mangalek", "Arabic manga library"],
    ["azora", "Azora", "Arabic manhwa & webtoons"],
    ["3asq", "3Asq", "Arabic manga & manhwa"],
    ["arabtoons", "Arab Toons", "Arabic manhwa & webtoons"],
    ["mangarabi", "Manga Arabi", "Arabic manhwa & manga"],
    ["procomic", "ProComic", "Arabic manhwa & manhua"],
    ["mangatime", "Manga Time", "Arabic manhwa & manga"],
    ["teamx", "Team X", "Arabic manhwa & manhua"],
    ["webtoonfr", "WEBTOON Français", "Official French webtoons"],
    ["mangaskai", "Mangas Kaï", "French manhwa & webtoons"],
    ["poseidonscans", "Poseidon Scans", "French manhwa & webtoons"],
    ["sushiscan", "SushiScan", "French manga & webtoons"],
    ["mangascantrad", "Manga-Scantrad", "French scanlations"],
    ["ganganonline", "Gangan Online", "Official Japanese manga"],
    ["inmanga", "InManga", "Spanish manga"],
    ["mangaoni", "MangaOni", "Spanish manga & manhwa"],
    ["mangaworld", "MangaWorld", "Italian manga"],
    ["tuttoanimemanga", "Tutto Anime Manga", "Italian manga"],
    ["kiryuu", "Kiryuu", "Indonesian manga"],
  ].map(([id, name, subtitle]) => ({
    id,
    name,
    subtitle,
    initial: name[0],
    color: "#9d85bd",
    category: "Anime & manga",
    status: "Read in Mochi",
    description:
      "Bundled multilingual manga source with search, chapters, page images and offline reading.",
  })),
  {
    id: "anilist",
    name: "AniList",
    subtitle: "Track your anime worlds",
    initial: "A",
    color: "#87b8a6",
    category: "Anime & manga",
    status: "External search",
    description:
      "Explore anime and manga metadata. Public profile snapshots are available in Accounts.",
    searchUrl: "https://anilist.co/search/anime?search={query}",
  },
  {
    id: "calibre",
    name: "Calibre",
    subtitle: "Your personal book server",
    initial: "C",
    color: "#c49a9f",
    category: "Books",
    status: "Connect",
    description:
      "Use the OPDS endpoint from a publicly reachable HTTPS Calibre content server.",
  },
  {
    id: "kavita",
    name: "Kavita",
    subtitle: "A home for books & comics",
    initial: "K",
    color: "#638dc5",
    category: "Books",
    status: "Connect",
    description:
      "Connect a public HTTPS OPDS catalog or import downloaded DRM-free EPUB, PDF and CBZ files.",
  },
  {
    id: "komga",
    name: "Komga",
    subtitle: "Your manga & comic server",
    initial: "K",
    color: "#9d85bd",
    category: "Anime & manga",
    status: "Connect",
    description:
      "Import an OPDS acquisition catalog from your HTTPS Komga server.",
  },
  {
    id: "jellyfin",
    name: "Jellyfin",
    subtitle: "Your personal media server",
    initial: "J",
    color: "#87b8a6",
    category: "Movies",
    status: "Import / open",
    description:
      "Play exported direct HTTPS streams through a Stremio adapter, or import your local video files.",
  },
];
export class ProviderHttpError extends Error {
  constructor(
    message: string,
    readonly upstreamStatus: number,
  ) {
    super(message);
  }
}
export async function api<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const community = communityRequest(path);
  const r = await fetch((community?.origin ?? apiOrigin()) + "/api" + path, {
    ...options,
    ...(community
      ? {
          credentials: "omit",
          redirect: "error",
          referrerPolicy: "no-referrer",
        }
      : {}),
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
      ...(community?.token
        ? { Authorization: "Bearer " + community.token }
        : {}),
    },
    signal: options.signal
      ? AbortSignal.any([options.signal, AbortSignal.timeout(20000)])
      : AbortSignal.timeout(20000),
  });
  if (
    r.status === 401 &&
    community?.token &&
    communityRequest(path)?.token === community.token
  )
    connectCommunity(null);
  const raw = await r.text();
  let data: Record<string, unknown> = {};
  if (raw) {
    try {
      data = JSON.parse(raw);
    } catch {
      if (!r.ok)
        throw new Error(
          `Request failed (${r.status}). Please try again.`,
        );
      throw new Error("Unexpected response from Mochi server.");
    }
  }
  if (!r.ok) {
    const message =
      (typeof data.error === "string" && data.error) ||
      `Request failed (${r.status}). Please try again.`;
    if (Number.isInteger(data.upstreamStatus))
      throw new ProviderHttpError(message, data.upstreamStatus as number);
    throw new Error(message);
  }
  return data as T;
}
const providerSearchCache = createBoundedCache<{ items: Media[] }>({
  ttlMs: 2 * 60 * 1000,
  limit: 64,
});
const searchApiCache = createBoundedCache<unknown>({
  ttlMs: 2 * 60 * 1000,
  limit: 96,
});
const addonCatalogCache = createBoundedCache<Media[]>({
  ttlMs: 2 * 60 * 1000,
  limit: 64,
});
/** Shared TTL/dedupe wrapper for federated GET search endpoints. */
export function cachedSearchApi<T>(path: string, signal?: AbortSignal) {
  return searchApiCache.load(
    path,
    (loaderSignal) => api<T>(path, { signal: loaderSignal }),
    signal,
  ) as Promise<T>;
}
export function clearProviderSearchCaches() {
  providerSearchCache.clear();
  searchApiCache.clear();
  addonCatalogCache.clear();
}
export const searchProvider = (
  kind: string,
  query: string,
  signal?: AbortSignal,
  page = 0,
  filters?: SearchOptions,
) => {
  const params = new URLSearchParams({ kind, q: query });
  if (page > 0) params.set("page", String(page));
  for (const key of ["genre", "lang", "decade", "sort"] as const) {
    const value = filters?.[key];
    if (typeof value === "string" && value && !(key === "sort" && value === "relevance"))
      params.set(key, value);
  }
  const path = "/search?" + params;
  return providerSearchCache.load(
    path,
    (loaderSignal) =>
      api<{ items: Media[] }>(path, { signal: loaderSignal }),
    signal,
  );
};
export async function installAddon(endpoint: string): Promise<Addon> {
  return api<Addon>("/addons/manifest", {
    method: "POST",
    body: JSON.stringify({ endpoint }),
  });
}
export function addonCatalog(
  addon: Addon,
  cat: Addon["catalogs"][number],
  query = "",
  signal?: AbortSignal,
): Promise<Media[]> {
  const key = JSON.stringify([addon.endpoint, cat.type, cat.id, query]);
  return addonCatalogCache.load(
    key,
    async (loaderSignal) => {
      const data = await api<{ metas: unknown }>("/addons/resource", {
        method: "POST",
        signal: loaderSignal,
        body: JSON.stringify({
          endpoint: addon.endpoint,
          resource: "catalog",
          type: cat.type,
          id: cat.id,
          extra: query ? "search=" + encodeURIComponent(query) : "",
        }),
      });
      return catalogItems(data.metas, addon, cat.type);
    },
    signal,
  );
}
/** 
 * The IMDb id a stream addon accepts for one MAL anime catalogue id.
 * The mapping lives on the server so every client shares its cache.
 */
export async function resolveStreamId(mal: string, signal?: AbortSignal) {
  if (!/^[1-9]\d{0,8}$/.test(mal))
    throw new Error("Invalid MyAnimeList identifier.");
  return api<{ id: string; type: "movie" | "series"; title?: string; year?: number }>(
    "/stream-ids?mal=" + mal,
    { signal },
  );
}
export async function addonStreams(
  addon: Addon,
  media: Media,
  signal?: AbortSignal,
) {
  const { id, type } = streamTarget(media);
  try {
    return await api<{ streams: any[] }>("/addons/resource", {
      signal,
      method: "POST",
      body: JSON.stringify({
        endpoint: addon.endpoint,
        resource: "stream",
        type,
        id,
      }),
    });
  } catch (error) {
    // Public Stremio clients fetch this CORS-enabled endpoint themselves. A
    // provider may refuse shared hosting addresses while allowing the viewer.
    if (
      addon.id === TORRENTIO_ID &&
      error instanceof ProviderHttpError &&
      error.upstreamStatus === 403
    ) {
      return torrentioBrowserStreams(addon.endpoint, type, id, signal);
    }
    throw error;
  }
}
