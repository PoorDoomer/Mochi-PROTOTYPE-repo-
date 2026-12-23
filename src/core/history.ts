import type { Entry, Media, MediaKind, Rating, Shelf } from "./types";

/** Device-local visit history. Bounded, allow-listed, never holds credentials. */
export const HISTORY_LIMIT = 200;
export const RATINGS: Rating[] = [1, 2, 3, 4, 5];

export function isRating(value: unknown): value is Rating {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= 5
  );
}

/** The only media fields a history record keeps. Anything else is dropped. */
export interface HistoryMedia {
  id: string;
  title: string;
  kind: MediaKind;
  creator: string;
  cover: string;
  year: number;
  score?: string;
  description?: string;
  tags?: string[];
  source: string;
  total: number;
  unit: string;
  sourceId?: string;
  mangaSource?: string;
  addonId?: string;
  textUrl?: string;
  localFile?: boolean;
  fileType?: string;
}

export interface HistoryItem {
  mediaId: string;
  media: HistoryMedia;
  lastOpenedAt: string;
  opens: number;
  rating?: Rating;
  progress?: number;
  shelf?: Shelf;
  reader?: Entry["reader"];
  chapterProgress?: Entry["chapterProgress"];
  position?: Entry["position"];
  videoPositions?: Entry["videoPositions"];
}

const MAX_CHAPTER_KEYS = 2000;
const MAX_CHAPTER_PAGES = 100000;
export function normalizeChapterProgress(
  value: unknown,
): Entry["chapterProgress"] | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value))
    return undefined;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([key, item]) => {
      if (!key || key.length > 300) return false;
      if (!item || typeof item !== "object" || Array.isArray(item)) return false;
      const p = item as Record<string, unknown>;
      return (
        Number.isInteger(p.page) &&
        (p.page as number) >= 0 &&
        (p.page as number) <= MAX_CHAPTER_PAGES &&
        Number.isInteger(p.pages) &&
        (p.pages as number) >= 0 &&
        (p.pages as number) <= MAX_CHAPTER_PAGES &&
        typeof p.completed === "boolean" &&
        (p.updatedAt === undefined ||
          (typeof p.updatedAt === "string" && p.updatedAt.length <= 60))
      );
    })
    .slice(-MAX_CHAPTER_KEYS);
  if (!entries.length) return undefined;
  return Object.fromEntries(
    entries.map(([key, item]) => {
      const p = item as Record<string, unknown>;
      const entry: NonNullable<Entry["chapterProgress"]>[string] = {
        page: p.page as number,
        pages: p.pages as number,
        completed: p.completed as boolean,
      };
      if (typeof p.updatedAt === "string") entry.updatedAt = p.updatedAt;
      return [key, entry];
    }),
  );
}
function normalizeReader(value: unknown): Entry["reader"] | undefined {
  if (!value || typeof value !== "object") return undefined;
  const r = value as Record<string, unknown>;
  if (
    typeof r.source !== "string" ||
    typeof r.mangaId !== "string" ||
    typeof r.chapterId !== "string"
  )
    return undefined;
  const reader: NonNullable<Entry["reader"]> = {
    source: r.source,
    mangaId: r.mangaId,
    chapterId: r.chapterId,
    page:
      Number.isInteger(r.page) && (r.page as number) >= 0 ? (r.page as number) : 0,
  };
  if (
    Number.isInteger(r.chapterNumber) &&
    (r.chapterNumber as number) >= 1 &&
    (r.chapterNumber as number) <= 100000
  )
    reader.chapterNumber = r.chapterNumber as number;
  if (
    Number.isInteger(r.chapterTotal) &&
    (r.chapterTotal as number) >= 1 &&
    (r.chapterTotal as number) <= 100000
  )
    reader.chapterTotal = r.chapterTotal as number;
  if (r.anchor && typeof r.anchor === "object") {
    const a = r.anchor as Record<string, unknown>;
    if (
      typeof a.id === "string" &&
      typeof a.v === "number" &&
      ["epub", "pdf", "comic"].includes(a.format as string)
    )
      reader.anchor = a as unknown as NonNullable<Entry["reader"]>["anchor"];
  }
  return reader;
}

const clip = (value: unknown, max: number, fallback = "") =>
  typeof value === "string" ? value.slice(0, max) : fallback;
const optional = (value: unknown, max: number) =>
  typeof value === "string" && value ? value.slice(0, max) : undefined;

// Only known public asset routes belong in portable history. Addon URLs can
// carry credentials in any part of the URL, including an opaque path segment.
function publicAsset(value: unknown, kind: "cover" | "text"): string {
  if (typeof value !== "string" || value.length > 1000) return "";
  if (/^\/assets\/[a-z0-9_-]+\.(?:png|webp|jpg|jpeg|svg|txt)$/i.test(value))
    return value;
  let url: URL;
  try {
    url = new URL(value, "https://history.invalid");
  } catch {
    return "";
  }
  if (url.protocol !== "https:" || url.username || url.password || url.hash)
    return "";
  const { hostname, pathname, search } = url;
  if (
    kind === "cover" &&
    !search &&
    ((hostname === "covers.openlibrary.org" &&
      /^\/b\/(?:isbn|id)\/[0-9X]+-[SML]\.jpg$/i.test(pathname)) ||
      (hostname === "archive.org" &&
        /^\/services\/img\/[\w.-]+$/.test(pathname)))
  )
    return value;
  if (kind !== "text") return "";
  if (
    hostname === "arxiv.org" &&
    !search &&
    /^\/pdf\/\d{4}\.\d{4,5}(?:v\d+)?(?:\.pdf)?$/.test(pathname)
  )
    return value;
  const params = url.searchParams;
  if (pathname === "/api/books/file" && [...params].length === 2) {
    const source = params.get("source"),
      id = params.get("id");
    if (
      id &&
      ((source === "standardebooks" && /^[\w-]+(?:\/[\w-]+){1,2}$/.test(id)) ||
        (source === "archive" && /^[\w.-]+$/.test(id)))
    )
      return pathname + "?" + new URLSearchParams({ source, id });
  }
  if (pathname === "/api/papers/fulltext" && /^\?id=PMC\d+$/.test(search))
    return pathname + search;
  if (pathname === "/api/opds/file" && [...params].length === 1) {
    const target = params.get("url");
    if (
      target &&
      (/^https:\/\/www\.gutenberg\.org\/cache\/epub\/\d+\/pg\d+\.txt$/.test(
        target,
      ) ||
        /^https:\/\/arxiv\.org\/pdf\/\d{4}\.\d{4,5}(?:v\d+)?(?:\.pdf)?$/.test(
          target,
        ))
    )
      return pathname + "?" + new URLSearchParams({ url: target });
  }
  return "";
}

export function updateVisit(
  item: HistoryItem,
  patch: Partial<Entry>,
): HistoryItem {
  const next = { ...item };
  if (typeof patch.progress === "number" && Number.isFinite(patch.progress))
    next.progress = Math.max(0, patch.progress);
  if (patch.shelf) next.shelf = patch.shelf;
  if (patch.reader) next.reader = normalizeReader(patch.reader) ?? patch.reader;
  if (patch.chapterProgress) {
    const chapterProgress = normalizeChapterProgress(patch.chapterProgress);
    if (chapterProgress) next.chapterProgress = chapterProgress;
  }
  if (patch.position) next.position = patch.position;
  if (patch.videoPositions)
    next.videoPositions = videoCheckpoints(patch.videoPositions, item.mediaId);
  return next;
}

function videoCheckpoints(
  value: unknown,
  mediaId: string,
): Entry["videoPositions"] {
  if (!value || typeof value !== "object") return;
  const pairs = Object.entries(value)
    .filter(
      ([key, position]) =>
        key.startsWith(mediaId + "|") &&
        /^(work|[\w:-]{1,180})$/.test(key.slice(mediaId.length + 1)) &&
        Number.isFinite(position?.seconds) &&
        position.seconds >= 0 &&
        Number.isFinite(position?.duration) &&
        position.duration > 0,
    )
    .slice(-200);
  return Object.fromEntries(
    pairs.map(([key, { seconds, duration }]) => [
      key,
      { seconds: Math.min(seconds, duration), duration },
    ]),
  );
}

/** Snapshot of a title with hard bounds; unknown/credential fields never copy. */
export function snapshotMedia(media: Media): HistoryMedia {
  const snapshot: HistoryMedia = {
    id: clip(media.id, 500),
    title: clip(media.title, 200),
    kind: media.kind,
    creator: clip(media.creator, 200),
    cover: publicAsset(media.cover, "cover"),
    year: Number.isFinite(media.year) ? media.year : 0,
    source: clip(media.source, 200),
    total: Number.isFinite(media.total) && media.total > 0 ? media.total : 1,
    unit: clip(media.unit, 50, "%"),
  };
  const score = optional(media.score, 20);
  if (score) snapshot.score = score;
  const description = optional(media.description, 400);
  if (description) snapshot.description = description;
  if (Array.isArray(media.tags)) {
    const tags = media.tags
      .slice(0, 8)
      .map((t) => clip(t, 40))
      .filter(Boolean);
    if (tags.length) snapshot.tags = tags;
  }
  const sourceId = optional(media.sourceId, 200);
  if (sourceId) snapshot.sourceId = sourceId;
  const mangaSource = optional(media.mangaSource, 100);
  if (mangaSource) snapshot.mangaSource = mangaSource;
  const addonId = optional(media.addonId, 200);
  if (addonId) snapshot.addonId = addonId;
  const textUrl = publicAsset(media.textUrl, "text");
  if (textUrl) snapshot.textUrl = textUrl;
  const fileType = optional(media.fileType, 12);
  if (fileType) snapshot.fileType = fileType;
  if (media.localFile) snapshot.localFile = true;
  return snapshot;
}

/** Rehydrate a Media object for resume/navigation from a stored snapshot. */
export function mediaFromHistory(item: HistoryItem): Media {
  return {
    id: item.media.id,
    title: item.media.title,
    kind: item.media.kind,
    creator: item.media.creator,
    cover: item.media.cover,
    year: item.media.year,
    description: item.media.description || "",
    tags: item.media.tags || [],
    source: item.media.source,
    total: item.media.total,
    unit: item.media.unit,
    ...(item.media.score ? { score: item.media.score } : {}),
    ...(item.media.sourceId ? { sourceId: item.media.sourceId } : {}),
    ...(item.media.mangaSource ? { mangaSource: item.media.mangaSource } : {}),
    ...(item.media.addonId ? { addonId: item.media.addonId } : {}),
    ...(item.media.textUrl ? { textUrl: item.media.textUrl } : {}),
    ...(item.media.localFile ? { localFile: true } : {}),
    ...(item.media.fileType ? { fileType: item.media.fileType } : {}),
  };
}

/** A library-shaped view of a history visit so Continue keeps working unsaved. */
export function visitEntry(item: HistoryItem): Entry {
  return {
    media: mediaFromHistory(item),
    progress: item.progress ?? 0,
    shelf: item.shelf ?? "Planned",
    favorite: false,
    addedAt: item.lastOpenedAt,
    lastOpenedAt: item.lastOpenedAt,
    ...(item.reader ? { reader: item.reader } : {}),
    ...(item.chapterProgress ? { chapterProgress: item.chapterProgress } : {}),
    ...(item.position ? { position: item.position } : {}),
    ...(item.videoPositions ? { videoPositions: item.videoPositions } : {}),
    ...(item.rating ? { rating: item.rating } : {}),
  };
}

/**
 * Opening a title records exactly one history item per title: the newest
 * visit moves to the front, refreshes lastOpenedAt and counts the open.
 */
export function recordVisit(
  items: HistoryItem[],
  media: Media,
  entry?: Entry,
  now = new Date().toISOString(),
): HistoryItem[] {
  if (!media?.id || /(?:https?:|%3a%2f%2f)/i.test(media.id)) return items;
  const existing = items.find((item) => item.mediaId === media.id);
  const next: HistoryItem = {
    mediaId: media.id,
    media: snapshotMedia(media),
    lastOpenedAt: now,
    opens: (existing?.opens ?? 0) + 1,
  };
  const rating = entry?.rating ?? existing?.rating;
  if (isRating(rating)) next.rating = rating;
  const progress = entry?.progress ?? existing?.progress;
  if (typeof progress === "number" && Number.isFinite(progress))
    next.progress = Math.max(0, progress);
  const shelf = entry?.shelf ?? existing?.shelf;
  if (shelf) next.shelf = shelf;
  const reader = entry?.reader ?? existing?.reader;
  if (reader) next.reader = normalizeReader(reader) ?? reader;
  const chapterProgress = normalizeChapterProgress(
    entry?.chapterProgress ?? existing?.chapterProgress,
  );
  if (chapterProgress) next.chapterProgress = chapterProgress;
  const position = entry?.position ?? existing?.position;
  if (position) next.position = position;
  next.videoPositions = videoCheckpoints(
    entry?.videoPositions ?? existing?.videoPositions,
    media.id,
  );
  return [next, ...items.filter((item) => item.mediaId !== media.id)]
    .sort((a, b) => b.lastOpenedAt.localeCompare(a.lastOpenedAt))
    .slice(0, HISTORY_LIMIT);
}

export function removeVisit(
  items: HistoryItem[],
  mediaId: string,
): HistoryItem[] {
  return items.filter((item) => item.mediaId !== mediaId);
}

export function rateVisit(
  items: HistoryItem[],
  mediaId: string,
  rating: Rating | null,
): HistoryItem[] {
  return items.map((item) => {
    if (item.mediaId !== mediaId) return item;
    const next = { ...item };
    if (isRating(rating)) next.rating = rating;
    else delete next.rating;
    return next;
  });
}

export function clearVisits(): HistoryItem[] {
  return [];
}

/** Defensive read of whatever sits in localStorage. */
export function normalizeHistory(raw: unknown): HistoryItem[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const items: HistoryItem[] = [];
  for (const value of raw) {
    const record = value as Partial<HistoryItem> | null;
    const media = record?.media as Partial<HistoryMedia> | undefined;
    if (
      !record ||
      !media ||
      typeof media.id !== "string" ||
      !media.id ||
      media.id.length > 500 ||
      /(?:https?:|%3a%2f%2f)/i.test(media.id) ||
      typeof media.title !== "string" ||
      !media.title ||
      typeof media.kind !== "string" ||
      seen.has(media.id)
    )
      continue;
    seen.add(media.id);
    const item: HistoryItem = {
      mediaId: media.id,
      media: snapshotMedia({
        ...(media as HistoryMedia),
        description: media.description || "",
        tags: Array.isArray(media.tags) ? media.tags : [],
      } as Media),
      lastOpenedAt:
        typeof record.lastOpenedAt === "string" && record.lastOpenedAt
          ? record.lastOpenedAt
          : new Date(0).toISOString(),
      opens:
        Number.isInteger(record.opens) && (record.opens as number) > 0
          ? (record.opens as number)
          : 1,
    };
    if (isRating(record.rating)) item.rating = record.rating;
    if (typeof record.progress === "number" && Number.isFinite(record.progress))
      item.progress = Math.max(0, record.progress);
    if (typeof record.shelf === "string" && record.shelf)
      item.shelf = record.shelf as Shelf;
    const reader = normalizeReader(record.reader);
    if (reader) item.reader = reader;
    const chapterProgress = normalizeChapterProgress(record.chapterProgress);
    if (chapterProgress) item.chapterProgress = chapterProgress;
    if (record.position && typeof record.position === "object")
      item.position = record.position as Entry["position"];
    item.videoPositions = videoCheckpoints(record.videoPositions, media.id);
    items.push(item);
  }
  return items
    .sort((a, b) => b.lastOpenedAt.localeCompare(a.lastOpenedAt))
    .slice(0, HISTORY_LIMIT);
}

const dayKey = (iso: string) => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? "unknown"
    : new Date(date.getTime() - date.getTimezoneOffset() * 60000)
        .toISOString()
        .slice(0, 10);
};

export function dayLabel(key: string, now = new Date()): string {
  if (key === "unknown") return "Earlier";
  const today = dayKey(now.toISOString());
  const yesterday = dayKey(new Date(now.getTime() - 86400000).toISOString());
  if (key === today) return "Today";
  if (key === yesterday) return "Yesterday";
  const date = new Date(key + "T00:00:00");
  return Number.isNaN(date.getTime())
    ? key
    : date.toLocaleDateString(undefined, {
        weekday: "short",
        day: "numeric",
        month: "short",
        year: "numeric",
      });
}

/** Newest-first day groups for the history page. */
export function groupByDay(
  items: HistoryItem[],
  now = new Date(),
): { key: string; label: string; items: HistoryItem[] }[] {
  const groups = new Map<string, HistoryItem[]>();
  for (const item of items) {
    const key = dayKey(item.lastOpenedAt);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return [...groups.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([key, list]) => ({ key, label: dayLabel(key, now), items: list }));
}
