/**
 * Durable reading anchors.
 *
 * Versioned, format-specific records of where the reader was: EPUB spine id
 * plus short text context, PDF page plus text context, comic page plus image
 * fingerprint. Anchors are resolved when a file opens by a bounded neighborhood
 * search first, then a cached shingle index; a passage that occurs more than
 * once is returned as "ambiguous" and must be approved by the reader, never
 * applied silently. Existing numeric positions always remain the fallback.
 *
 * Anchor text is private reading data: it lives in a device-local store and is
 * only offered to sync/backups when the reader explicitly enables that.
 */
export const ANCHOR_VERSION = 1;
export const ANCHOR_STORE_KEY = "mochi.anchors.v1";
export const ANCHOR_SYNC_KEY = "mochi.anchors.sync";
const QUOTE_LENGTH = 96;
const NEIGHBORHOOD = 3;
const MIN_QUOTE = 12;
const MAX_PER_MEDIA = 40;
const MAX_ANCHORS = 4000;
export interface AnchorContext {
  before: string;
  quote: string;
  after: string;
}
interface AnchorBase {
  v: number;
  id: string;
  mediaId: string;
  format: "epub" | "pdf" | "comic";
  page: number;
  createdAt: string;
}
export interface EpubAnchor extends AnchorBase {
  format: "epub";
  spineId: string;
  chapterIndex: number;
  textOffset: number;
  /** Canonical EPUB CFI path for interoperability with CFI-aware tools. */
  cfi?: string;
  context: AnchorContext;
}
export interface PdfAnchor extends AnchorBase {
  format: "pdf";
  context: AnchorContext;
}
export interface ComicAnchor extends AnchorBase {
  format: "comic";
  fingerprint: string;
}
export type ReadingAnchor = EpubAnchor | PdfAnchor | ComicAnchor;
export interface AnchorRef {
  id: string;
  v: number;
  format: "epub" | "pdf" | "comic";
}
export interface AnchorStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}
const deviceStore = (): AnchorStore | undefined =>
  typeof localStorage === "undefined" ? undefined : localStorage;
const normalize = (text: string) =>
  text.replace(/\s+/g, " ").trim().toLowerCase();
/** The order of words is kept: whitespace and case are the only noise. */
export function chapterText(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}
export function contextAround(text: string, offset: number): AnchorContext {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return { before: "", quote: "", after: "" };
  const start = Math.max(0, Math.min(clean.length, Math.floor(offset)));
  let quote = clean.slice(start, start + QUOTE_LENGTH);
  // Trim a trailing partial word so nearby wording edits do not break matching.
  const lastSpace = quote.lastIndexOf(" ");
  if (lastSpace > MIN_QUOTE) quote = quote.slice(0, lastSpace);
  const end = start + quote.length;
  return {
    before: clean.slice(Math.max(0, start - 32), start).trim(),
    quote: quote.trim(),
    after: clean.slice(end, end + 32).trim(),
  };
}
export function createEpubAnchor(input: {
  mediaId: string;
  spineId: string;
  chapterIndex: number;
  textOffset: number;
  text: string;
  cfi?: string;
}): EpubAnchor {
  return {
    v: ANCHOR_VERSION,
    id: `${input.mediaId}:epub:${input.chapterIndex}:${input.textOffset}`,
    mediaId: input.mediaId,
    format: "epub",
    spineId: input.spineId,
    chapterIndex: input.chapterIndex,
    textOffset: Math.max(0, Math.floor(input.textOffset)),
    ...(input.cfi ? { cfi: input.cfi } : {}),
    page: input.chapterIndex,
    context: contextAround(input.text, input.textOffset),
    createdAt: new Date().toISOString(),
  };
}
export function createPdfAnchor(input: {
  mediaId: string;
  page: number;
  text: string;
}): PdfAnchor {
  return {
    v: ANCHOR_VERSION,
    id: `${input.mediaId}:pdf:${input.page}`,
    mediaId: input.mediaId,
    format: "pdf",
    page: input.page,
    context: contextAround(input.text, 0),
    createdAt: new Date().toISOString(),
  };
}
export function createComicAnchor(input: {
  mediaId: string;
  page: number;
  fingerprint: string;
}): ComicAnchor {
  return {
    v: ANCHOR_VERSION,
    id: `${input.mediaId}:comic:${input.page}:${input.fingerprint.slice(0, 16)}`,
    mediaId: input.mediaId,
    format: "comic",
    page: input.page,
    fingerprint: input.fingerprint,
    createdAt: new Date().toISOString(),
  };
}
/** Content fingerprint of a page image, used to find it in a new collection. */
export async function imageFingerprint(
  input: Blob | ArrayBuffer | Uint8Array,
): Promise<string> {
  const bytes =
    input instanceof Blob
      ? await input.arrayBuffer()
      : input instanceof ArrayBuffer
        ? input
        : input.slice().buffer;
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}
const fingerprintCache = new Map<string, string>(),
  fingerprintPending = new Map<string, Promise<string | undefined>>();
const FINGERPRINT_CACHE_LIMIT = 80;
function rememberFingerprint(url: string, fingerprint: string) {
  fingerprintCache.delete(url);
  fingerprintCache.set(url, fingerprint);
  while (fingerprintCache.size > FINGERPRINT_CACHE_LIMIT)
    fingerprintCache.delete(fingerprintCache.keys().next().value!);
}
/**
 * Best effort: a page whose image cannot be fetched simply has no anchor.
 * Results are cached by URL and concurrent scans share one fetch, so scrolling
 * back over a page or reopening a chapter does not re-download or re-hash it.
 */
export async function fingerprintUrl(
  url: string,
  signal?: AbortSignal,
): Promise<string | undefined> {
  const cached = fingerprintCache.get(url);
  if (cached) {
    fingerprintCache.delete(url);
    fingerprintCache.set(url, cached);
    return cached;
  }
  if (signal?.aborted) return undefined;
  // A caller with its own abort signal gets an independent task; everyone
  // else shares the pending fetch for the same URL.
  if (!signal) {
    const pending = fingerprintPending.get(url);
    if (pending) return pending;
  }
  const task = (async () => {
    try {
      const response = await fetch(url, signal ? { signal } : undefined);
      if (!response.ok) return undefined;
      const fingerprint = await imageFingerprint(await response.blob());
      if (fingerprint) rememberFingerprint(url, fingerprint);
      return fingerprint;
    } catch {
      return undefined;
    }
  })();
  if (!signal) {
    fingerprintPending.set(url, task);
    task.finally(() => {
      if (fingerprintPending.get(url) === task) fingerprintPending.delete(url);
    });
  }
  return task;
}
// ---------------------------------------------------------------- local store
function readStore(store?: AnchorStore): Record<string, ReadingAnchor[]> {
  const target = store || deviceStore();
  if (!target) return {};
  try {
    const raw = JSON.parse(target.getItem(ANCHOR_STORE_KEY) || "null");
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    const result: Record<string, ReadingAnchor[]> = {};
    for (const [mediaId, anchors] of Object.entries(raw))
      if (Array.isArray(anchors))
        result[mediaId] = anchors.filter(
          (anchor): anchor is ReadingAnchor =>
            !!anchor &&
            typeof anchor === "object" &&
            typeof (anchor as ReadingAnchor).id === "string" &&
            (anchor as ReadingAnchor).v === ANCHOR_VERSION,
        );
    return result;
  } catch {
    return {};
  }
}
function writeStore(
  data: Record<string, ReadingAnchor[]>,
  store?: AnchorStore,
) {
  const target = store || deviceStore();
  if (!target) return;
  try {
    target.setItem(ANCHOR_STORE_KEY, JSON.stringify(data));
  } catch {}
}
export function saveAnchor(
  anchor: ReadingAnchor,
  store?: AnchorStore,
): AnchorRef {
  const data = readStore(store);
  const list = (data[anchor.mediaId] || []).filter(
    (item) =>
      item.id !== anchor.id &&
      // Keep resume anchors focused: drop older anchors of the same format
      // that point at the same place.
      !(
        item.format === anchor.format &&
        item.page === anchor.page &&
        item.v === anchor.v
      ),
  );
  list.push(anchor);
  data[anchor.mediaId] = list.slice(-MAX_PER_MEDIA);
  const keys = Object.keys(data);
  while (keys.length > MAX_ANCHORS) delete data[keys.shift()!];
  writeStore(data, store);
  return { id: anchor.id, v: anchor.v, format: anchor.format };
}
export function anchorsFor(
  mediaId: string,
  store?: AnchorStore,
): ReadingAnchor[] {
  return readStore(store)[mediaId] || [];
}
export function latestAnchor(
  mediaId: string,
  store?: AnchorStore,
  format?: ReadingAnchor["format"],
): ReadingAnchor | undefined {
  const list = anchorsFor(mediaId, store).filter(
    (anchor) => !format || anchor.format === format,
  );
  return list[list.length - 1];
}
export function anchorById(
  id: string,
  store?: AnchorStore,
): ReadingAnchor | undefined {
  for (const list of Object.values(readStore(store)))
    for (const anchor of list) if (anchor.id === id) return anchor;
  return undefined;
}
export function clearAnchors(mediaId: string, store?: AnchorStore) {
  const data = readStore(store);
  delete data[mediaId];
  writeStore(data, store);
}
export function setAnchorSync(enabled: boolean, store?: AnchorStore) {
  const target = store || deviceStore();
  if (!target) return;
  try {
    target.setItem(ANCHOR_SYNC_KEY, enabled ? "1" : "");
  } catch {}
}
export function anchorSyncEnabled(store?: AnchorStore): boolean {
  const target = store || deviceStore();
  if (!target) return false;
  try {
    return target.getItem(ANCHOR_SYNC_KEY) === "1";
  } catch {
    return false;
  }
}
/**
 * Anchors that may enter sync or a backup export. Empty unless the reader
 * turned anchor sharing on, so private passage text stays on the device.
 */
export function anchorsForBackup(store?: AnchorStore): ReadingAnchor[] {
  if (!anchorSyncEnabled(store)) return [];
  return Object.values(readStore(store)).flat();
}
// ---------------------------------------------------------------- resolution
export interface AnchorIndex {
  shingles: Map<string, number[]>;
  size: number;
}
const SHINGLE_WORDS = 5;
const SHINGLE_STEP = 3;
const indexCache = new Map<string, AnchorIndex>();
export function buildAnchorIndex(chapters: { text: string }[]): AnchorIndex {
  const shingles = new Map<string, number[]>();
  chapters.forEach((chapter, chapterIndex) => {
    const words = normalize(chapter.text).split(" ").filter(Boolean);
    for (let i = 0; i + SHINGLE_WORDS <= words.length; i += SHINGLE_STEP) {
      const key = words.slice(i, i + SHINGLE_WORDS).join(" ");
      const list = shingles.get(key);
      if (!list) shingles.set(key, [chapterIndex]);
      else if (list[list.length - 1] !== chapterIndex) list.push(chapterIndex);
    }
  });
  return { shingles, size: chapters.length };
}
export function indexKey(chapters: { spineId?: string; text: string }[]) {
  return (
    chapters.length +
    ":" +
    chapters
      .map((c) => (c.spineId || "") + ":" + c.text.length)
      .join("|")
  );
}
/** Bounded cache: only indexes of recently opened files are kept. */
export function cachedAnchorIndex(
  chapters: { spineId?: string; text: string }[],
  key = indexKey(chapters),
): AnchorIndex {
  const hit = indexCache.get(key);
  if (hit) return hit;
  const index = buildAnchorIndex(chapters);
  indexCache.set(key, index);
  if (indexCache.size > 4) indexCache.delete(indexCache.keys().next().value!);
  return index;
}
export function clearAnchorIndexCache() {
  indexCache.clear();
}
export type AnchorStatus = "exact" | "indexed" | "ambiguous" | "fallback";
export interface AnchorCandidate {
  page: number;
  spineId?: string;
  score: number;
  excerpt: string;
}
export interface AnchorResolution {
  status: AnchorStatus;
  page: number;
  candidates: AnchorCandidate[];
  /** True when the reader must approve the jump before it is applied. */
  needsApproval: boolean;
  reason: string;
}
function occurrences(haystack: string, needle: string): number[] {
  const found: number[] = [];
  let from = 0;
  while (true) {
    const at = haystack.indexOf(needle, from);
    if (at < 0) return found;
    found.push(at);
    from = at + needle.length;
  }
}
const excerptAt = (text: string, start: number) =>
  text.slice(Math.max(0, start - 16), start + 56).trim();
/** Every chapter that contains the anchor passage, with its match count. */
function scanChapters(
  chapters: { spineId?: string; text: string }[],
  quote: string,
) {
  const needle = normalize(quote);
  const quoteShingles = shinglesOf(needle);
  return chapters.map((chapter, index) => {
    const text = normalize(chapter.text);
    const hits = occurrences(text, needle);
    let score = 0;
    let first = hits.length ? hits[0] : 0;
    if (!hits.length && quoteShingles.length) {
      const present = new Set(shinglesOf(text));
      let matched = 0;
      for (const shingle of quoteShingles) if (present.has(shingle)) matched++;
      score = matched / quoteShingles.length;
    }
    return {
      index,
      spineId: chapter.spineId,
      hits: hits.length,
      first,
      score,
      text,
    };
  });
}
/** Fuzzy wording fallback threshold: share of the quote's word shingles found. */
const FUZZY_MIN = 0.6;
function shinglesOf(text: string) {
  const words = text.split(" ").filter(Boolean);
  const out: string[] = [];
  for (let i = 0; i + SHINGLE_WORDS <= words.length; i++)
    out.push(words.slice(i, i + SHINGLE_WORDS).join(" "));
  return out;
}
function finish(
  scans: {
    index: number;
    spineId?: string;
    hits: number;
    score: number;
    first: number;
    text: string;
  }[],
  chapters: { spineId?: string; text: string }[],
  anchor: ReadingAnchor,
  numericPage: number,
  indexed: boolean,
  radius: number,
): AnchorResolution {
  const excerpt = (scan: { index: number; first: number }) =>
    excerptAt(
      chapters[scan.index].text.replace(/\s+/g, " "),
      Math.max(0, scan.first),
    );
  const exact = scans.filter((scan) => scan.hits > 0);
  const totalHits = exact.reduce((sum, scan) => sum + scan.hits, 0);
  if (totalHits === 1 && exact.length === 1) {
    return {
      status: indexed ? "indexed" : "exact",
      page: exact[0].index,
      candidates: [
        {
          page: exact[0].index,
          spineId: exact[0].spineId,
          score: 1,
          excerpt: excerpt(exact[0]),
        },
      ],
      needsApproval: false,
      reason: indexed
        ? "Found through the cached content index."
        : anchor.format === "epub"
          ? "Spine id and passage match this edition."
          : "Page text matches this edition.",
    };
  }
  if (totalHits > 1) {
    const near = exact.some((scan) =>
      anchor.format === "epub"
        ? Math.abs(scan.index - (anchor as EpubAnchor).chapterIndex) <= radius
        : Math.abs(scan.index - anchor.page) <= radius,
    );
    return {
      status: "ambiguous",
      // Never applied silently: the numeric position stays until approved.
      page: numericPage,
      candidates: exact.slice(0, 5).map((scan) => ({
        page: scan.index,
        spineId: scan.spineId,
        score: scan.hits === 1 ? 1 : 0.6,
        excerpt: excerpt(scan),
      })),
      needsApproval: true,
      reason: near
        ? "This passage appears more than once in the edition. Choose where to continue."
        : "This passage appears in several places. Choose where to continue.",
    };
  }
  // No verbatim copy survived: match by shared wording, and still refuse to
  // guess between two plausible chapters.
  const fuzzy = scans
    .filter((scan) => scan.score >= FUZZY_MIN)
    .sort((a, b) => b.score - a.score);
  if (fuzzy.length && (fuzzy.length === 1 || fuzzy[0].score - fuzzy[1].score >= 0.25)) {
    return {
      status: indexed ? "indexed" : "exact",
      page: fuzzy[0].index,
      candidates: [
        {
          page: fuzzy[0].index,
          spineId: fuzzy[0].spineId,
          score: fuzzy[0].score,
          excerpt: excerpt(fuzzy[0]),
        },
      ],
      needsApproval: false,
      reason: "Passage matched after minor wording changes.",
    };
  }
  if (fuzzy.length > 1) {
    return {
      status: "ambiguous",
      page: numericPage,
      candidates: fuzzy.slice(0, 5).map((scan) => ({
        page: scan.index,
        spineId: scan.spineId,
        score: scan.score,
        excerpt: excerpt(scan),
      })),
      needsApproval: true,
      reason: "Several passages read similarly. Choose where to continue.",
    };
  }
  return {
    status: "fallback",
    page: numericPage,
    candidates: [],
    needsApproval: false,
    reason: "No matching passage; kept the saved position.",
  };
}
export function resolveAnchor(
  anchor: ReadingAnchor,
  book:
    | {
        format: "epub";
        chapters: { spineId: string; text: string }[];
        page: number;
      }
    | { format: "pdf"; pages: string[]; page: number }
    | { format: "comic"; fingerprints: string[]; page: number },
  options: { radius?: number; index?: AnchorIndex } = {},
): AnchorResolution {
  const radius = options.radius ?? NEIGHBORHOOD;
  if (anchor.format !== book.format)
    return {
      status: "fallback",
      page: book.page,
      candidates: [],
      needsApproval: false,
      reason: "Anchor format does not match this file.",
    };
  if (anchor.format === "comic") {
    const fingerprints = (book as { fingerprints: string[] }).fingerprints;
    const hits: number[] = [];
    fingerprints.forEach((fingerprint, index) => {
      if (fingerprint && fingerprint === anchor.fingerprint) hits.push(index);
    });
    if (!hits.length)
      return {
        status: "fallback",
        page: book.page,
        candidates: [],
        needsApproval: false,
        reason: "No matching page image; kept the saved position.",
      };
    if (hits.length > 1)
      return {
        status: "ambiguous",
        page: book.page,
        candidates: hits.slice(0, 5).map((page) => ({
          page,
          score: 1,
          excerpt: "Page image " + (page + 1),
        })),
        needsApproval: true,
        reason: "This page image repeats. Choose where to continue.",
      };
    return {
      status: "exact",
      page: hits[0],
      candidates: [{ page: hits[0], score: 1, excerpt: "Page image " + (hits[0] + 1) }],
      needsApproval: false,
      reason: "Page image fingerprint matches.",
    };
  }
  const chapters =
    anchor.format === "epub"
      ? (
          book as {
            format: "epub";
            chapters: { spineId: string; text: string }[];
          }
        ).chapters
      : (book as { format: "pdf"; pages: string[] }).pages.map((text, index) => ({
          spineId: String(index),
          text,
        }));
  const quote = normalize(anchor.context?.quote || "");
  if (quote.length < MIN_QUOTE)
    return {
      status: "fallback",
      page: book.page,
      candidates: [],
      needsApproval: false,
      reason: "Not enough text context; kept the saved position.",
    };
  const matches = scanChapters(chapters, quote);
  if (anchor.format === "epub") {
    // 1. The chapter this anchor came from, when that spine id still exists.
    const sameSpine = chapters.findIndex(
      (chapter) => chapter.spineId === anchor.spineId,
    );
    if (
      sameSpine >= 0 &&
      (matches[sameSpine].hits > 0 || matches[sameSpine].score >= FUZZY_MIN)
    )
      return finish(matches, chapters, anchor, book.page, false, radius);
    // 2. A bounded neighborhood around the old chapter index.
    const near = matches.filter(
      (scan) => Math.abs(scan.index - anchor.chapterIndex) <= radius,
    );
    if (near.some((scan) => scan.hits > 0 || scan.score >= FUZZY_MIN))
      return finish(matches, chapters, anchor, book.page, false, radius);
    // 3. The cached shingle index across the whole edition.
    const index = options.index || cachedAnchorIndex(chapters);
    const words = quote.split(" ");
    const searched = new Set<number>();
    for (let i = 0; i + SHINGLE_WORDS <= words.length; i += 1) {
      const shingle = words.slice(i, i + SHINGLE_WORDS).join(" ");
      for (const candidate of index.shingles.get(shingle) || [])
        searched.add(candidate);
    }
    if (
      matches.some(
        (scan) =>
          searched.has(scan.index) &&
          (scan.hits > 0 || scan.score >= FUZZY_MIN),
      )
    )
      return finish(matches, chapters, anchor, book.page, true, radius);
    return finish([], chapters, anchor, book.page, false, radius);
  }
  // PDF: neighborhood around the saved page, then the page-text index.
  const near = matches.filter((scan) => Math.abs(scan.index - anchor.page) <= radius);
  if (near.some((scan) => scan.hits > 0 || scan.score >= FUZZY_MIN))
    return finish(matches, chapters, anchor, book.page, false, radius);
  return finish(matches, chapters, anchor, book.page, true, radius);
}
/**
 * The single place a resolution turns into a position. Ambiguous matches keep
 * the numeric fallback until a person approves one of the candidates.
 */
export function acceptedPage(
  resolution: AnchorResolution,
  numericPage: number,
): number {
  return resolution.needsApproval ? numericPage : resolution.page;
}
