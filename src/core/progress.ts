import type { ChapterProgressEntry, Entry, Media, Shelf } from "./types";

/**
 * Pure helpers for reading progress.
 *
 * Manga progress is chapter-aware: a percentage is based on the whole work
 * (`((chapter - 1) + fraction) / totalChapters`), not just the current chapter.
 * Finishing chapter 1 of 2 therefore reads 50%, even on its last page.
 */

export interface MangaProgressInput {
  chapterNumber: number;
  chapterTotal: number;
  chapterFraction: number;
}

export interface MangaProgressResult {
  progress: number;
  shelf: Shelf;
}

export interface MergeMangaProgressOptions {
  completed?: boolean;
  /** Explicit reset (e.g. a new edition): use the next value as-is. */
  reset?: boolean;
}

export interface MangaProgressUpdateInput {
  previousProgress?: number;
  previousShelf?: Shelf;
  chapterNumber: number;
  chapterTotal: number;
  /** Number of pages visible so far in the current chapter (1-based count). */
  pagesRead: number;
  totalPages: number;
  /** 0-based index of the current page in the chapter. */
  currentPage?: number;
  updatedAt?: string;
}

export interface MangaProgressUpdateResult {
  progress: number;
  shelf: Shelf;
  chapterProgressEntry: ChapterProgressEntry;
}

export interface ProgressItem {
  progress: number;
  reader?: Entry["reader"];
  chapterProgress?: Entry["chapterProgress"];
}

interface ProgressMedia {
  kind?: string;
  unit?: string;
  total?: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function positiveInteger(value: unknown): number | undefined {
  if (!finite(value) || value < 1) return undefined;
  return Math.floor(value);
}

function percent(value: unknown): number {
  return finite(value) ? clamp(value, 0, 100) : 0;
}

/** Fraction of a chapter read, clamped to 0..1. Invalid input yields 0. */
export function chapterFraction(pagesRead: number, totalPages: number): number {
  if (!finite(pagesRead) || !finite(totalPages) || totalPages <= 0) return 0;
  if (pagesRead <= 0) return 0;
  return clamp(pagesRead / totalPages, 0, 1);
}

/**
 * Whole-work manga percentage from chapter position.
 * Invalid chapter metadata yields 0.
 */
export function mangaProgress({
  chapterNumber,
  chapterTotal,
  chapterFraction: fraction,
}: MangaProgressInput): number {
  if (
    !finite(chapterNumber) ||
    !finite(chapterTotal) ||
    !finite(fraction) ||
    chapterTotal < 1 ||
    chapterNumber < 1
  ) {
    return 0;
  }
  const n = Math.min(chapterNumber, chapterTotal);
  const f = clamp(fraction, 0, 1);
  const raw = (((n - 1) + f) / chapterTotal) * 100;
  return clamp(Math.round(raw), 0, 100);
}

/**
 * Merge a new manga percentage with the stored one. Progress is monotonic
 * (re-reading never lowers it) unless `reset` is requested. The shelf is
 * "Completed" only when the caller reports completion.
 */
export function mergeMangaProgress(
  previousProgress: number | undefined | null,
  nextProgress: number,
  { completed = false, reset = false }: MergeMangaProgressOptions = {},
): MangaProgressResult {
  const previous = percent(previousProgress);
  const next = percent(nextProgress);
  return {
    progress: reset ? next : Math.max(previous, next),
    shelf: completed ? "Completed" : "In progress",
  };
}

/** Build a complete progress update for a manga reader position. */
export function mangaProgressUpdate(
  input: MangaProgressUpdateInput,
): MangaProgressUpdateResult {
  const {
    previousProgress,
    chapterNumber,
    chapterTotal,
    pagesRead,
    totalPages,
    currentPage,
    updatedAt,
  } = input;

  const pages = positiveInteger(totalPages) ?? 0;
  const read = finite(pagesRead) ? Math.max(0, pagesRead) : 0;
  const chapters = positiveInteger(chapterTotal) ?? 0;
  const chapter = positiveInteger(chapterNumber) ?? 0;

  const fraction = chapterFraction(read, pages);
  const nextProgress =
    chapter > 0 && chapters > 0
      ? mangaProgress({
          chapterNumber: chapter,
          chapterTotal: chapters,
          chapterFraction: fraction,
        })
      : 0;

  const completed =
    chapter > 0 &&
    chapters > 0 &&
    pages > 0 &&
    chapter >= chapters &&
    read >= pages;

  const merged = mergeMangaProgress(previousProgress, nextProgress, {
    completed,
  });

  const page = clamp(
    finite(currentPage) ? Math.floor(currentPage) : 0,
    0,
    Math.max(0, pages - 1),
  );
  const chapterProgressEntry: ChapterProgressEntry = {
    page,
    pages,
    completed,
    ...(updatedAt ? { updatedAt } : {}),
  };

  return {
    progress: merged.progress,
    shelf: merged.shelf,
    chapterProgressEntry,
  };
}

/**
 * Format for a non-chapter-aware progress value, matching the previous card
 * wording: "Read N%" for percent media, otherwise "x / total unit".
 */
export function progressLabel(
  media: Pick<Media, "unit" | "total"> | ProgressMedia,
  progress: number,
): string {
  const value = percent(progress);
  if (media.unit === "%") return `Read ${Math.round(value)}%`;
  if (finite(media.total) && media.total > 0) {
    const raw = finite(progress) ? Math.max(0, progress) : 0;
    return `${raw} / ${media.total} ${media.unit ?? ""}`.trim();
  }
  return `${Math.round(value)}%`;
}

/** Human caption for a card's progress row. */
export function progressCaption(
  media: Pick<Media, "kind" | "unit" | "total"> | ProgressMedia,
  item: ProgressItem | Entry | null | undefined,
): string {
  const value = percent(item?.progress);
  if (media.kind === "manga" && item?.reader) {
    const chapter = positiveInteger(item.reader.chapterNumber);
    const total = positiveInteger(item.reader.chapterTotal);
    if (chapter !== undefined && total !== undefined) {
      return `Ch. ${chapter}/${total} · ${Math.round(value)}%`;
    }
    if (chapter !== undefined) {
      return `Ch. ${chapter} · ${Math.round(value)}%`;
    }
  }
  return progressLabel(media, value);
}

export interface ReaderProgressUpdateInput {
  previousProgress?: number;
  previousShelf?: Shelf;
  /** Progress reported by the reader for the current position. */
  nextProgress: number;
  /** Total progress value that represents a finished work. */
  total: number;
  /** Explicit "Mark complete" action from the reader. */
  completed?: boolean;
  /** Maximum progress percentage/value clamp. */
  max?: number;
}

export interface ReaderProgressUpdateResult {
  progress: number;
  shelf: Shelf;
}

/**
 * Monotonic progress for file readers (PDF/EPUB/TXT/CBZ). Re-reading earlier
 * pages never lowers progress or downgrades a Completed shelf; completion is
 * only recorded when the reader reaches the end or explicitly marks complete.
 */
export function mergeReaderProgress(
  input: ReaderProgressUpdateInput,
): ReaderProgressUpdateResult {
  const maxValue =
    finite(input.max) && input.max! > 0
      ? input.max!
      : finite(input.total) && input.total! > 0
        ? input.total!
        : 100;
  const next = finite(input.nextProgress)
    ? clamp(input.nextProgress, 0, maxValue)
    : 0;
  const previous = finite(input.previousProgress)
    ? Math.max(0, input.previousProgress)
    : 0;
  const total = finite(input.total) ? Math.max(0, input.total) : maxValue;
  const completed =
    input.completed === true ||
    input.previousShelf === "Completed" ||
    (total > 0 && next >= total);
  const progress = Math.max(previous, next);
  return {
    progress,
    shelf: completed
      ? "Completed"
      : progress > 0
        ? "In progress"
        : input.previousShelf && input.previousShelf !== "Completed"
          ? input.previousShelf
          : "In progress",
  };
}

/** 0..1 fraction for an end-of-book prompt; step accounts for spreads. */
export function atBookEnd(input: {
  page: number;
  total: number;
  step?: number;
}): boolean {
  const total = Math.max(0, Math.floor(input.total || 0));
  if (total <= 0) return false;
  const step = Math.max(1, Math.floor(input.step || 1));
  return Math.max(0, Math.floor(input.page || 0)) + step >= total;
}
