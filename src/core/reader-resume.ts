import type { AnchorRef, Entry } from "./types";
import type { HistoryItem } from "./history";
import { visitEntry } from "./history.ts";

export interface MangaResumePoint {
  page: number;
  anchor?: AnchorRef;
  /** True when a synced entry/history record supplied the position. */
  synced: boolean;
}

function readerMatches(
  reader: Entry["reader"] | undefined,
  source: string,
  mangaId: string,
  chapterId: string,
): boolean {
  return Boolean(
    reader &&
      reader.source === source &&
      reader.mangaId === mangaId &&
      reader.chapterId === chapterId,
  );
}

/**
 * Resolve where a manga chapter should open. Synced entry/history positions
 * and durable anchors win over the device-local fallback so a title opened on
 * another device resumes at the exact page. Re-reading an earlier chapter
 * never applies another chapter's page.
 */
export function mangaResumePoint(
  input: {
    entries: Entry[];
    history: HistoryItem[];
    source: string;
    mangaId: string;
    chapterId: string;
    localPage: number;
  },
): MangaResumePoint {
  const { entries, history, source, mangaId, chapterId } = input;
  const localPage = Number.isFinite(input.localPage)
    ? Math.max(0, Math.floor(input.localPage))
    : 0;
  for (const entry of entries) {
    if (readerMatches(entry.reader, source, mangaId, chapterId) && entry.reader) {
      return {
        page: Number.isFinite(entry.reader.page)
          ? Math.max(0, Math.floor(entry.reader.page))
          : localPage,
        anchor: entry.reader.anchor,
        synced: true,
      };
    }
  }
  for (const item of history) {
    const visit = visitEntry(item);
    if (readerMatches(visit.reader, source, mangaId, chapterId) && visit.reader) {
      return {
        page: Number.isFinite(visit.reader.page)
          ? Math.max(0, Math.floor(visit.reader.page))
          : localPage,
        anchor: visit.reader.anchor,
        synced: true,
      };
    }
  }
  for (const entry of entries) {
    const perChapter = entry.chapterProgress?.[chapterId];
    if (
      perChapter &&
      entry.reader?.source === source &&
      entry.reader?.mangaId === mangaId &&
      Number.isFinite(perChapter.page)
    ) {
      return {
        page: Math.max(0, Math.floor(perChapter.page)),
        anchor: entry.reader.anchor,
        synced: true,
      };
    }
  }
  return { page: localPage, synced: false };
}

/**
 * Find the page matching a durable comic anchor. Nearby pages are checked
 * first (the common same-edition case) before the rest of the chapter.
 * Returns null when the anchor cannot be matched or is ambiguous.
 */
export async function resolveComicAnchorPage(
  anchor: { page: number; fingerprint: string },
  pageCount: number,
  fallbackPage: number,
  fingerprintAt: (index: number) => Promise<string | undefined>,
  options: { radius?: number; signal?: AbortSignal } = {},
): Promise<number | null> {
  if (!anchor.fingerprint || pageCount <= 0) return null;
  const radius = options.radius ?? 6;
  const fallback = Math.max(0, Math.min(pageCount - 1, fallbackPage));
  const anchorPage = Math.max(0, Math.min(pageCount - 1, anchor.page));
  const order: number[] = [];
  const seen = new Set<number>();
  const push = (index: number) => {
    if (index < 0 || index >= pageCount || seen.has(index)) return;
    seen.add(index);
    order.push(index);
  };
  push(anchorPage);
  push(fallback);
  for (let offset = 1; offset <= radius; offset++) {
    push(anchorPage + offset);
    push(anchorPage - offset);
  }
  for (let index = 0; index < pageCount; index++) push(index);

  const hits: number[] = [];
  for (const index of order) {
    if (options.signal?.aborted) return null;
    let fingerprint: string | undefined;
    try {
      fingerprint = await fingerprintAt(index);
    } catch {
      fingerprint = undefined;
    }
    if (options.signal?.aborted) return null;
    if (fingerprint && fingerprint === anchor.fingerprint) {
      // The page itself or the synced numeric fallback matching is decisive:
      // trust the same-edition position without hashing the whole chapter.
      if (index === anchorPage) return index;
      hits.push(index);
      if (index === fallback) return index;
      if (hits.length > 1) return null;
    }
  }
  return hits.length === 1 ? hits[0] : null;
}
