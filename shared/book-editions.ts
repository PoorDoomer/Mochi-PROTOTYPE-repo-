/**
 * Bundled book editions that also appear in metadata catalogs such as Open
 * Library. Matching provider docs back to these editions keeps one connected
 * title instead of creating a second row keyed by an arbitrary edition ISBN.
 */
export interface BundledBookEdition {
  id: string;
  isbn: string;
  title: string;
  creator: string;
  /** Canonical Open Library work key when the bundled edition has one. */
  workKey?: string;
}

export const BUNDLED_BOOK_EDITIONS: BundledBookEdition[] = [
  {
    id: "isbn:9780099458326",
    isbn: "9780099458326",
    title: "Kafka on the Shore",
    creator: "Haruki Murakami",
    workKey: "/works/OL2625431W",
  },
  {
    id: "isbn:9780141439518",
    isbn: "9780141439518",
    title: "Pride and Prejudice",
    creator: "Jane Austen",
    workKey: "/works/OL66554W",
  },
];

/** Normalize ISBN-10/13 values to a comparable ISBN-13 where possible. */
export function normalizeIsbn(value: unknown): string {
  if (typeof value !== "string" && typeof value !== "number") return "";
  const raw = String(value)
    .replace(/[^0-9Xx]/g, "")
    .toUpperCase();
  if (/^\d{13}$/.test(raw)) return raw;
  if (/^\d{9}[\dX]$/.test(raw)) {
    const core = "978" + raw.slice(0, 9);
    let sum = 0;
    for (let i = 0; i < 12; i++) sum += Number(core[i]) * (i % 2 ? 3 : 1);
    return core + ((10 - (sum % 10)) % 10);
  }
  return raw.length >= 10 ? raw : "";
}

export function normalizeOpenLibraryKey(value: unknown): string {
  if (typeof value !== "string") return "";
  const key = value
    .trim()
    .replace(/^https?:\/\/(?:www\.)?openlibrary\.org/i, "")
    .split(/[?#]/)[0]
    .replace(/\/+$/, "");
  return /^\/works\/[a-z0-9]+$/i.test(key) ? key.toLowerCase() : "";
}

const bundledIsbnMap = new Map(
  BUNDLED_BOOK_EDITIONS.map((edition) => [
    normalizeIsbn(edition.isbn),
    edition,
  ]).filter(([isbn]) => isbn),
);
const bundledWorkMap = new Map(
  BUNDLED_BOOK_EDITIONS.filter((edition) => edition.workKey).map((edition) => [
    normalizeOpenLibraryKey(edition.workKey),
    edition,
  ]),
);

export function matchBundledBookEdition(input: {
  isbn?: unknown;
  key?: unknown;
}): BundledBookEdition | undefined {
  const isbns = Array.isArray(input.isbn) ? input.isbn : [input.isbn];
  for (const value of isbns) {
    const edition = bundledIsbnMap.get(normalizeIsbn(value));
    if (edition) return edition;
  }
  const workKey = normalizeOpenLibraryKey(input.key);
  if (workKey) return bundledWorkMap.get(workKey);
  return undefined;
}

function hasLatinLetters(value: string) {
  return /\p{Script=Latin}/u.test(value);
}

/**
 * Prefer a bundled edition's title, then a Latin/English edition title when an
 * Open Library work's primary title is written in another script. Returns the
 * primary title otherwise so ordinary works keep their canonical wording.
 */
export function pickOpenLibraryTitle(
  primary: unknown,
  editions: unknown,
  bundled?: BundledBookEdition,
): string {
  if (bundled?.title) return bundled.title;
  const title = typeof primary === "string" ? primary.trim() : "";
  const docs = Array.isArray(
    (editions as { docs?: unknown } | undefined)?.docs,
  )
    ? ((editions as { docs: unknown[] }).docs || [])
    : Array.isArray(editions)
      ? editions
      : [];
  const candidates = docs
    .map((entry) =>
      entry && typeof entry === "object"
        ? String((entry as { title?: unknown }).title ?? "").trim()
        : "",
    )
    .filter(Boolean);
  if (title && hasLatinLetters(title)) return title;
  const latin = candidates.find(hasLatinLetters);
  return latin || title || candidates[0] || "Untitled";
}
