export type ChapterOrder = "desc" | "asc";

const STORAGE_KEY = "mochi.manga.chapterOrder";

export function readChapterOrder(): ChapterOrder {
  try {
    return localStorage.getItem(STORAGE_KEY) === "asc" ? "asc" : "desc";
  } catch {
    return "desc";
  }
}

export function saveChapterOrder(order: ChapterOrder) {
  try {
    localStorage.setItem(STORAGE_KEY, order);
  } catch {}
}

function parseChapterNumber(value?: string): number | null {
  const text = String(value ?? "").trim();
  if (!text) return null;
  const match = /(\d+(?:\.\d+)?)/.exec(text);
  if (!match) return null;
  const parsed = Number(match[1]);
  return Number.isFinite(parsed) ? parsed : null;
}

export interface SortableChapter {
  id?: string;
  number?: string;
  title?: string;
  volume?: string;
}

export function compareChapters(
  a: SortableChapter,
  b: SortableChapter,
  order: ChapterOrder = "desc",
): number {
  const aNumber = parseChapterNumber(a.number || a.title);
  const bNumber = parseChapterNumber(b.number || b.title);
  if (aNumber !== null && bNumber !== null && aNumber !== bNumber)
    return order === "desc" ? bNumber - aNumber : aNumber - bNumber;
  // Numbered chapters always come before unnumbered specials/extras.
  if (aNumber !== null && bNumber === null) return -1;
  if (aNumber === null && bNumber !== null) return 1;
  if (aNumber !== null && bNumber !== null) {
    const aVolume = parseChapterNumber(a.volume);
    const bVolume = parseChapterNumber(b.volume);
    if (aVolume !== null && bVolume !== null && aVolume !== bVolume)
      return order === "desc" ? bVolume - aVolume : aVolume - bVolume;
    return 0;
  }
  const aText = String(a.number || a.title || a.id || "");
  const bText = String(b.number || b.title || b.id || "");
  const natural = aText.localeCompare(bText, undefined, {
    numeric: true,
    sensitivity: "base",
  });
  return order === "desc" ? -natural : natural;
}

/** Return a new array ordered by chapter number without mutating the input. */
export function sortChapters<T extends SortableChapter>(
  chapters: readonly T[],
  order: ChapterOrder = "desc",
): T[] {
  return [...chapters].sort((a, b) => compareChapters(a, b, order));
}
