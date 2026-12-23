import { delivery, deliveryPages, deliveryChapters } from "../core/originals";
import { api } from "./index";
import { createBoundedCache } from "../core/cache";
import { apiOrigin } from "../core/platform";
import {
  getFile,
  fileKeys,
  saveFile,
  removeFile,
  removeFilesWithPrefix,
} from "../core/storage";
import type { Media } from "../core/types";
export type MangaQuality = "auto" | "high" | "original" | "saver";
export interface MangaSourceInfo {
  id: string;
  name: string;
  /** BCP-47 code, "multi" for MangaDex, or a region label. */
  language: string;
  languageLabel: string;
  website?: string;
}
export const mangaSources: MangaSourceInfo[] = [
  {
    id: "mangakatana",
    name: "MangaKatana",
    language: "en",
    languageLabel: "English",
    website: "https://mangakatana.com",
  },
  {
    id: "mangak",
    name: "MangaK (MangaBuddy)",
    language: "en",
    languageLabel: "English",
    website: "https://mangak.io",
  },
  {
    id: "asura",
    name: "Asura",
    language: "en",
    languageLabel: "English · manhwa",
    website: "https://asurascans.com",
  },
  {
    id: "mangafreak",
    name: "MangaFreak",
    language: "en",
    languageLabel: "English",
    website: "https://ww3.mangafreak.me",
  },
  {
    id: "mangadex",
    name: "MangaDex",
    language: "multi",
    languageLabel: "Multilingual",
    website: "https://mangadex.org",
  },
  {
    id: "mangapill",
    name: "MangaPill",
    language: "en",
    languageLabel: "English",
    website: "https://mangapill.com",
  },
  {
    id: "weebcentral",
    name: "Weeb Central",
    language: "en",
    languageLabel: "English",
    website: "https://weebcentral.com",
  },
  {
    id: "mangastarz",
    name: "Manga Starz",
    language: "ar",
    languageLabel: "Arabic",
    website: "https://starzmanga.org",
  },
  {
    id: "mangalek",
    name: "Mangalek",
    language: "ar",
    languageLabel: "Arabic",
    website: "https://mangaleknet.com",
  },
  {
    id: "azora",
    name: "Azora",
    language: "ar",
    languageLabel: "Arabic · manhwa",
    website: "https://azorafly.com",
  },
  {
    id: "3asq",
    name: "3Asq",
    language: "ar",
    languageLabel: "Arabic · manga & manhwa",
    website: "https://3asq.online",
  },
  {
    id: "arabtoons",
    name: "Arab Toons",
    language: "ar",
    languageLabel: "Arabic · manhwa & webtoons",
    website: "https://arabtoons.net",
  },
  {
    id: "mangarabi",
    name: "Manga Arabi",
    language: "ar",
    languageLabel: "Arabic · manhwa & manga",
    website: "https://mangarabi.com",
  },
  {
    id: "procomic",
    name: "ProComic",
    language: "ar",
    languageLabel: "Arabic · manhwa & manhua",
    website: "https://procomic.pro",
  },
  {
    id: "mangatime",
    name: "Manga Time",
    language: "ar",
    languageLabel: "Arabic · manhwa & manga",
    website: "https://mangatime.org",
  },
  {
    id: "teamx",
    name: "Team X",
    language: "ar",
    languageLabel: "Arabic · manhwa & manhua",
    website: "https://fareeqx.com",
  },
  {
    id: "webtoonfr",
    name: "WEBTOON Français",
    language: "fr",
    languageLabel: "French · official",
    website: "https://www.webtoons.com/fr/",
  },
  {
    id: "mangaskai",
    name: "Mangas Kaï",
    language: "fr",
    languageLabel: "French · manhwa & webtoons",
    website: "https://mangaskai.com",
  },
  {
    id: "poseidonscans",
    name: "Poseidon Scans",
    language: "fr",
    languageLabel: "French · manhwa & webtoons",
    website: "https://poseidon-scans.net",
  },
  {
    id: "sushiscan",
    name: "SushiScan",
    language: "fr",
    languageLabel: "French",
    website: "https://sushiscan.net",
  },
  {
    id: "mangascantrad",
    name: "Manga-Scantrad",
    language: "fr",
    languageLabel: "French",
    website: "https://manga-scantrad.com",
  },
  {
    id: "ganganonline",
    name: "Gangan Online",
    language: "ja",
    languageLabel: "Japanese · official",
    website: "https://www.ganganonline.com",
  },
  {
    id: "inmanga",
    name: "InManga",
    language: "es",
    languageLabel: "Spanish",
    website: "https://inmanga.com",
  },
  {
    id: "mangaoni",
    name: "MangaOni",
    language: "es",
    languageLabel: "Spanish",
    website: "https://manga-oni.com",
  },
  {
    id: "mangaworld",
    name: "MangaWorld",
    language: "it",
    languageLabel: "Italian",
    website: "https://www.mangaworld.me",
  },
  {
    id: "tuttoanimemanga",
    name: "Tutto Anime Manga",
    language: "it",
    languageLabel: "Italian",
    website: "https://tuttoanimemanga.net",
  },
  {
    id: "kiryuu",
    name: "Kiryuu",
    language: "id",
    languageLabel: "Indonesian",
    website: "https://v8.kiryuu.to",
  },
];
/** Languages with broad MangaDex / dedicated-source coverage. */
export const mangaReadingLanguages = [
  { code: "en", label: "English" },
  { code: "ar", label: "العربية · Arabic" },
  { code: "ja", label: "日本語 · Japanese" },
  { code: "ru", label: "Русский · Russian" },
  { code: "es", label: "Español · Spanish" },
  { code: "fr", label: "Français · French" },
  { code: "id", label: "Bahasa Indonesia" },
  { code: "pt-br", label: "Português (Brasil)" },
  { code: "it", label: "Italiano" },
  { code: "de", label: "Deutsch" },
  { code: "tr", label: "Türkçe" },
  { code: "pl", label: "Polski" },
  { code: "vi", label: "Tiếng Việt" },
  { code: "th", label: "ไทย" },
  { code: "zh", label: "中文" },
  { code: "ko", label: "한국어" },
];
const RTL_LANGUAGES = new Set(["ar", "he", "fa", "ur"]);
export function isRtlLanguage(language?: string) {
  return !!language && RTL_LANGUAGES.has(language.toLowerCase().split("-")[0]);
}
export function supportedMangaLanguage(language?: string) {
  const code = String(language || "").toLowerCase();
  if (!code) return "";
  const exact = mangaReadingLanguages.find((item) => item.code === code);
  if (exact) return exact.code;
  const base = code.split("-")[0];
  return (
    mangaReadingLanguages.find((item) => item.code.split("-")[0] === base)
      ?.code || ""
  );
}
export function mangaSourceLanguageMatches(
  source: { language?: string },
  language?: string,
) {
  if (!language || language === "all" || language === "multi") return false;
  const target = language.toLowerCase();
  const base = target.split("-")[0];
  const sourceLanguage = String(source.language || "").toLowerCase();
  if (!sourceLanguage || sourceLanguage === "multi") return false;
  return (
    sourceLanguage === target ||
    sourceLanguage.split("-")[0] === base
  );
}
/** Smaller means a better match for the current interface language. */
export function mangaSourcePriority(
  source: { language?: string },
  language?: string,
) {
  if (!language || language === "all") return 0;
  if (mangaSourceLanguageMatches(source, language)) return 0;
  if (source.language === "multi") return 1;
  return 2;
}
const LANGUAGE_KEY = "mochi.manga.language";
function interfaceLanguageFromStorage() {
  try {
    const preferences = JSON.parse(
      localStorage.getItem("mochi.preferences") || "{}",
    );
    return supportedMangaLanguage(preferences?.language) || "en";
  } catch {
    return "en";
  }
}
export function preferredMangaLanguage() {
  try {
    const saved = localStorage.getItem(LANGUAGE_KEY);
    if (saved && /^[a-z]{2}(?:-[a-z]{2})?$/.test(saved)) return saved;
    const uiLanguage = interfaceLanguageFromStorage();
    return /^[a-z]{2}(?:-[a-z]{2})?$/.test(uiLanguage) ? uiLanguage : "en";
  } catch {
    return "en";
  }
}
export function savePreferredMangaLanguage(language: string) {
  if (!/^[a-z]{2}(?:-[a-z]{2})?$/.test(language)) return;
  try {
    localStorage.setItem(LANGUAGE_KEY, language);
  } catch {}
}
export interface Chapter {
  id: string;
  number: string;
  title: string;
  volume?: string;
  language: string;
  group: string;
  pages?: number;
}
export interface MangaPage {
  index: number;
  url: string;
  width?: number;
  height?: number;
  preview?: string;
  colorPreview?: string;
}
const mangaSearchCache = createBoundedCache<unknown>({
  ttlMs: 2 * 60 * 1000,
  limit: 64,
});
export function clearMangaSearchCache() {
  mangaSearchCache.clear();
}
export function mangaApi<T>(
  source: string,
  action: string,
  params: Record<string, string> = {},
  signal?: AbortSignal,
) {
  if (source === "mochi" && action === "pages")
    return Promise.resolve().then(() => {
      signal?.throwIfAborted();
      return { pages: deliveryPages(params.id) } as T;
    });
  const endpoint = mangaAddonEndpoint(source);
  const path =
    (endpoint ? "/manga/custom?" : "/manga?") +
    new URLSearchParams({
      source,
      action,
      ...params,
      ...(endpoint ? { endpoint } : {}),
    });
  if (action === "search")
    return mangaSearchCache.load(
      path,
      (loaderSignal) => api<T>(path, { signal: loaderSignal }),
      signal,
    ) as Promise<T>;
  return api<T>(path, { signal });
}
const pagesCache = createBoundedCache<{ pages: MangaPage[] }>({
  ttlMs: 2 * 60 * 1000,
  limit: 32,
});
let workspaceSnapshot: string | undefined;
let addonEndpoints = new Map<string, string>();
function mangaAddonEndpoint(source?: string): string | undefined {
  if (!source) return undefined;
  try {
    const raw = localStorage.getItem("mochi.workspace") || "{}";
    if (raw !== workspaceSnapshot) {
      workspaceSnapshot = raw;
      addonEndpoints = new Map();
      const addons = JSON.parse(raw)?.mangaAddons;
      if (Array.isArray(addons))
        for (const addon of addons)
          if (
            addon?.enabled &&
            typeof addon.id === "string" &&
            typeof addon.endpoint === "string"
          )
            addonEndpoints.set(addon.id, addon.endpoint);
    }
    return addonEndpoints.get(source);
  } catch {
    return undefined;
  }
}
export function clearMangaPagesCache() {
  pagesCache.clear();
  workspaceSnapshot = undefined;
  addonEndpoints = new Map();
}
export function readerImageQuality(): MangaQuality {
  try {
    const prefs = JSON.parse(localStorage.getItem("mochi.manga.reader") || "{}");
    const q = prefs?.quality;
    if (q === "original") return "original";
    if (q === "high") return "high";
    // Old v1 saves defaulted to "saver"; only v2 marks an explicit Data saver.
    if (q === "saver" && prefs?.qualityVersion === 2) return "saver";
    return "auto";
  } catch {
    return "auto";
  }
}
/**
 * Cached page manifest lookup. Hovering a chapter row or nearing the end of a
 * chapter warms this cache so opening the chapter skips the metadata round trip.
 */
function pagesCacheKey(
  source: string,
  chapter: string,
  quality: MangaQuality,
) {
  return (
    JSON.stringify([source, chapter, quality]) +
    "|" +
    (mangaAddonEndpoint(source) || "")
  );
}
function loadMangaPages(
  source: string,
  chapter: string,
  quality: MangaQuality,
  signal?: AbortSignal,
) {
  const key = pagesCacheKey(source, chapter, quality);
  return pagesCache
    .load(
      key,
      async (loaderSignal) => {
        const d = await mangaApi<{ pages: MangaPage[] }>(
          source,
          "pages",
          { id: chapter, quality },
          loaderSignal,
        );
        if (!d.pages?.length)
          throw new Error(
            "This edition has no readable pages. Choose another chapter or source.",
          );
        return d;
      },
      signal,
    )
    .then((value) => ({ key, value }));
}
/**
 * Reader-facing manifest lookup. The cached entry is consumed on success so
 * hover/edge prefetches get one instant open without masking later retries or
 * stale-chapter recovery.
 */
export function mangaPages(
  source: string,
  chapter: string,
  quality: MangaQuality = "auto",
  signal?: AbortSignal,
): Promise<{ pages: MangaPage[] }> {
  if (source === "mochi")
    return Promise.resolve().then(() => {
      signal?.throwIfAborted();
      return { pages: deliveryPages(chapter) };
    });
  const normalized: MangaQuality =
    quality === "saver" || quality === "high" || quality === "original"
      ? quality
      : "auto";
  return loadMangaPages(source, chapter, normalized, signal).then(
    ({ key, value }) => {
      pagesCache.delete(key);
      return value;
    },
  );
}
export function prefetchMangaChapter(source: string, chapter: string) {
  if (
    !source ||
    source === "mochi" ||
    !chapter ||
    typeof navigator === "undefined" ||
    !navigator.onLine
  )
    return Promise.resolve();
  return loadMangaPages(
    source,
    chapter,
    readerImageQuality(),
  )
    .then(() => {})
    .catch(() => {});
}
export const mangaPath = (source: string, id: string) =>
  "/manga/title/" + source + "/" + encodeURIComponent(id);
export const chapterPath = (source: string, id: string, chapter: string) =>
  "/read/manga/" +
  source +
  "/" +
  encodeURIComponent(id) +
  "/" +
  encodeURIComponent(chapter);
export const pageProxy = (
  url: string,
  source?: string,
  options?: {
    width?: number;
    format?: "webp" | "avif" | "auto" | "original";
    quality?: MangaQuality;
    priority?: "low";
    bypassCache?: boolean;
  },
) => {
  if (source === "mochi" && /^\/assets\/delivery-[1-6]\.svg$/.test(url))
    return url;
  const params = new URLSearchParams({ url });
  if (options?.quality === "original" || options?.format === "original") {
    params.set("format", "original");
  } else {
    if (options?.width && Number.isFinite(options.width) && options.width > 0)
      params.set("w", String(Math.round(options.width)));
    if (options?.format) params.set("format", options.format);
    if (options?.quality) params.set("quality", options.quality);
  }
  if (options?.priority === "low") params.set("priority", "low");
  if (options?.bypassCache) params.set("sw", "bypass");
  const endpoint = mangaAddonEndpoint(source);
  if (endpoint) params.set("endpoint", endpoint);
  return apiOrigin() + "/api/manga/image?" + params;
};
export async function mangaImageHash(
  url: string,
  signal?: AbortSignal,
): Promise<string> {
  const data = await api<{ sha256?: string }>(
    "/image-hash?url=" + encodeURIComponent(url),
    { signal },
  );
  if (!/^[a-f0-9]{64}$/i.test(data?.sha256 || ""))
    throw new Error("The source did not return a page fingerprint.");
  return data.sha256!.toLowerCase();
}
export interface MangaImageMeta {
  width: number;
  height: number;
  type?: string;
  preview?: string;
  colorPreview?: string;
}
export async function mangaImageMeta(
  url: string,
  signal?: AbortSignal,
): Promise<MangaImageMeta> {
  const data = await api<MangaImageMeta>(
    "/image-meta?url=" + encodeURIComponent(url),
    { signal },
  );
  if (
    !Number.isFinite(data?.width) ||
    !Number.isFinite(data?.height) ||
    data.width <= 0 ||
    data.height <= 0
  )
    throw new Error("The source did not return image dimensions.");
  return data;
}
export interface MangaImageMetaResult extends Partial<MangaImageMeta> {
  url: string;
  error?: string;
}
/** Batch dimension lookup; returned entries match the input URL order. */
export async function mangaImageMetaBatch(
  urls: string[],
  signal?: AbortSignal,
): Promise<MangaImageMetaResult[]> {
  if (!urls.length) return [];
  const params = new URLSearchParams();
  for (const url of urls) params.append("url", url);
  const data = await api<{ items?: MangaImageMetaResult[] }>(
    "/image-meta?" + params,
    { signal },
  );
  const items = Array.isArray(data?.items) ? data.items : [];
  return urls.map((url, index) => {
    const item = items[index] || {};
    if (
      Number.isFinite(item.width) &&
      Number.isFinite(item.height) &&
      item.width! > 0 &&
      item.height! > 0
    )
      return {
        url,
        width: item.width,
        height: item.height,
        type: item.type,
        ...(typeof item.preview === "string" ? { preview: item.preview } : {}),
        ...(typeof item.colorPreview === "string"
          ? { colorPreview: item.colorPreview }
          : {}),
      };
    return {
      url,
      error: item.error || "Image dimensions unavailable.",
    };
  });
}
const key = (source: string, id: string) => "manga:" + source + ":" + id;
export async function cacheJson(id: string, data: unknown) {
  await saveFile(
    id,
    new Blob([JSON.stringify(data)], { type: "application/json" }),
  );
}
export async function cachedJson<T>(id: string): Promise<T | undefined> {
  const b = await getFile(id);
  if (!b) return;
  try {
    return JSON.parse(await b.text());
  } catch {
    return;
  }
}
const detailsCache = createBoundedCache<Media>({
  ttlMs: 2 * 60 * 1000,
  limit: 64,
});
const chaptersCache = createBoundedCache<{
  chapters: Chapter[];
  next: number | null;
}>({
  ttlMs: 2 * 60 * 1000,
  limit: 64,
});
export async function mangaDetails(
  source: string,
  id: string,
  signal?: AbortSignal,
): Promise<Media> {
  if (source === "mochi" && id === delivery.sourceId) return delivery;
  const k = key(source, id) + ":details";
  if (!navigator.onLine) {
    const m = (await cachedJson<Media>(k)) || detailsCache.get(k);
    if (m) return m;
    throw new Error("This title has not been saved on this device yet.");
  }
  try {
    return await detailsCache.load(
      k,
      async (loaderSignal) => {
        const { media } = await mangaApi<{ media: Media }>(
          source,
          "details",
          { id },
          loaderSignal,
        );
        await cacheJson(k, media).catch(() => {});
        return media;
      },
      signal,
    );
  } catch (e) {
    if (signal?.aborted) throw e;
    const m = await cachedJson<Media>(k);
    if (m) return m;
    throw e;
  }
}
export async function chapterList(
  source: string,
  id: string,
  language: string,
  offset = 0,
  signal?: AbortSignal,
): Promise<{ chapters: Chapter[]; next: number | null }> {
  if (source === "mochi" && id === delivery.sourceId)
    return {
      chapters: language === "en" ? deliveryChapters.slice(offset) : [],
      next: null,
    };
  const k = key(source, id) + ":chapters:" + language + ":" + offset;
  if (!navigator.onLine) {
    const c =
      (await cachedJson<{ chapters: Chapter[]; next: number | null }>(k)) ||
      chaptersCache.get(k);
    if (c) return c;
    throw new Error(
      "Open this chapter list once online to keep it available offline.",
    );
  }
  try {
    return await chaptersCache.load(
      k,
      async (loaderSignal) => {
        const d = await mangaApi<{
          chapters: Chapter[];
          next: number | null;
        }>(source, "chapters", { id, language, offset: String(offset) }, loaderSignal);
        await cacheJson(k, d).catch(() => {});
        return d;
      },
      signal,
    );
  } catch (e) {
    if (signal?.aborted) throw e;
    const c = await cachedJson<{ chapters: Chapter[]; next: number | null }>(k);
    if (c) return c;
    throw e;
  }
}
/** Warm in-memory title metadata and first chapter page for hover intent. */
export async function prefetchMangaTitleData(source: string, id: string) {
  if (
    !source ||
    !id ||
    source === "mochi" ||
    typeof navigator === "undefined" ||
    !navigator.onLine
  )
    return;
  await Promise.allSettled([
    mangaDetails(source, id),
    chapterList(source, id, preferredLanguage(source, id), 0),
  ]);
}
export const chapterKey = (source: string, chapter: string) =>
  key(source, chapter) + ":download";
export interface ChapterWindow {
  chapters: Chapter[];
  next: number | null;
}
export const windowKey = (source: string, id: string, language: string) =>
  key(source, id) + ":window:" + language;
export function preferredLanguage(source: string, id: string) {
  try {
    const l =
      localStorage.getItem(key(source, id) + ":language") ||
      preferredMangaLanguage();
    return /^[a-z]{2}(?:-[a-z]{2})?$/.test(l) ? l : "en";
  } catch {
    return "en";
  }
}
export function saveLanguage(source: string, id: string, language: string) {
  try {
    localStorage.setItem(key(source, id) + ":language", language);
  } catch {}
}
export function differentChapter(a: Chapter, b: Chapter) {
  return (
    !a.number ||
    a.number !== b.number ||
    Boolean(a.volume && b.volume && a.volume !== b.volume)
  );
}
export async function chapterWindow(
  source: string,
  id: string,
  chapter: string,
  signal: AbortSignal,
): Promise<ChapterWindow> {
  if (source === "mochi" && id === delivery.sourceId)
    return { chapters: deliveryChapters, next: null };
  const language = preferredLanguage(source, id),
    k = windowKey(source, id, language);
  let list: ChapterWindow =
    (await cachedJson<ChapterWindow>(k)) ||
    (await chapterList(source, id, language, 0, signal));
  if (navigator.onLine && !list.chapters.some((c) => c.id === chapter))
    list = await chapterList(source, id, language, 0, signal);
  // Normal navigation reuses the chapter list selected by the user. At a batch
  // boundary, fetch the next batch without delaying page-image rendering.
  for (let batches = 0; batches < 100; batches++) {
    signal.throwIfAborted();
    const index: number = list.chapters.findIndex((c) => c.id === chapter);
    if (
      navigator.onLine &&
      index >= 0 &&
      list.chapters
        .slice(index + 1)
        .some((c) => differentChapter(list.chapters[index], c))
    )
      break;
    if (list.next === null || list.next > 9900) break;
    const offset: number = list.next;
    let next: ChapterWindow | undefined;
    try {
      next = navigator.onLine
        ? await chapterList(source, id, language, offset, signal)
        : await cachedJson<ChapterWindow>(
            key(source, id) + ":chapters:" + language + ":" + offset,
          );
    } catch (e) {
      if (signal.aborted) throw e;
      break;
    }
    if (!next) break;
    const seen = new Set(list.chapters.map((c) => c.id));
    list = {
      chapters: [
        ...list.chapters,
        ...next.chapters.filter((c) => !seen.has(c.id)),
      ],
      next: next.next !== null && next.next <= offset ? null : next.next,
    };
  }
  await cacheJson(k, list).catch(() => {});
  return list;
}
export interface DownloadedChapter {
  pages: MangaPage[];
  savedAt: string;
  bytes: number;
  title: string;
  mediaId?: string;
  mangaId?: string;
  /** Chapter metadata used to keep saved later-batch chapters visible offline. */
  chapterInfo?: Pick<
    Chapter,
    "id" | "number" | "title" | "volume" | "language" | "group"
  >;
}
export async function savedChapters() {
  const keys = (await fileKeys("manga:")).filter(
    (key): key is string => typeof key === "string" && key.endsWith(":download"),
  );
  const chapters = await Promise.all(keys.map(async (key) => {
    const match = /^manga:([^:]+):(.+):download$/.exec(key);
    const saved = await cachedJson<DownloadedChapter>(key);
    if (!match || !saved?.pages?.length) return null;
    return { ...saved, key, source: match[1], chapter: match[2] };
  }));
  return chapters.flatMap((chapter) => chapter ? [chapter] : []);
}

export async function downloadChapter(
  source: string,
  chapter: string,
  pages: MangaPage[],
  title: string,
  onProgress: (n: number) => void,
  signal: AbortSignal,
  mediaId: string,
  mangaId?: string,
  quality: MangaQuality = readerImageQuality(),
  chapterInfo?: DownloadedChapter["chapterInfo"],
) {
  if (!pages.length) throw Error("This chapter has no downloadable pages.");
  if (pages.length > 300)
    throw new Error("This chapter exceeds the 300 page download limit.");
  let bytes = 0;
  const k = chapterKey(source, chapter);
  const signature = JSON.stringify(
    pages.map((p) => {
      const url = new URL(p.url, location.origin);
      return url.origin + url.pathname + url.search;
    }),
  );
  const previous = await cachedJson<DownloadedChapter>(k);
  if (previous) {
    if (previous.mediaId && previous.mediaId !== mediaId)
      throw Error("This cached chapter belongs to another edition.");
    // Retrying a damaged completed download must not reuse corrupted pages.
    await removeFilesWithPrefix(k);
  }
  const pending = await cachedJson<{ signature: string }>(k + ":pending");
  if (pending && pending.signature !== signature)
    await removeFilesWithPrefix(k);
  await cacheJson(k + ":pending", { mediaId, signature });
  // Two requests in flight; sequential pairs avoid flooding source hosts.
  for (let i = 0; i < pages.length; i += 2) {
    const pair = await Promise.allSettled(
      pages.slice(i, i + 2).map(async (p, j) => {
        signal.throwIfAborted();
        let blob = await getFile(k + ":" + (i + j));
        const cached = !!blob?.size && blob.type.startsWith("image/");
        if (!blob || !cached) {
          const r = await fetch(
            pageProxy(p.url, source, { bypassCache: true, quality }),
            { signal },
          );
          if (!r.ok)
            throw new Error(
              "Page " +
                (i + j + 1) +
                " could not be downloaded. Retry to continue.",
            );
          blob = await r.blob();
          if (!blob.size || !blob.type.startsWith("image/"))
            throw new Error("The source did not provide an image.");
        }
        bytes += blob.size;
        if (bytes > 200 * 1024 * 1024)
          throw new Error("This chapter exceeds the 200 MB offline limit.");
        signal.throwIfAborted();
        if (!cached) await saveFile(k + ":" + (i + j), blob);
      }),
    );
    for (const result of pair)
      if (result.status === "rejected") throw result.reason;
    onProgress(Math.min(i + 2, pages.length));
  }
  signal.throwIfAborted();
  await cacheJson(k, {
    pages,
    savedAt: new Date().toISOString(),
    bytes,
    title,
    mediaId,
    mangaId,
    ...(chapterInfo ? { chapterInfo } : {}),
  } satisfies DownloadedChapter);
  await removeFile(k + ":pending");
  window.dispatchEvent(new Event("mochi:chapter-downloads"));
}
export function readPosition(source: string, chapter: string) {
  try {
    const n = Number(localStorage.getItem(key(source, chapter) + ":position"));
    return Number.isFinite(n) ? Math.max(0, n) : 0;
  } catch {
    return 0;
  }
}
export function savePosition(source: string, chapter: string, page: number) {
  try {
    localStorage.setItem(key(source, chapter) + ":position", String(page));
  } catch {}
}
