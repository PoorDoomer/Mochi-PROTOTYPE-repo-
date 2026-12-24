/**
 * Pure EPUB table-of-contents helpers (EPUB 3 nav documents and EPUB 2 NCX).
 *
 * TOC parsing lives outside the reader component so it can be unit-tested with
 * plain strings and reused by the lazy spine loader without a DOM.
 */

export interface EpubTocEntry {
  title: string;
  /** Path of the TOC document that declared this entry. */
  tocPath: string;
  /** Absolute archive path (relative to the ZIP root) of the linked document. */
  path: string;
  /** Fragment identifier without `#`, when the link points inside a page. */
  fragment?: string;
  depth: number;
  /** Spine index this entry resolves to, once mapped against the spine. */
  spineIndex?: number;
}

function decodeEntities(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_match, code: string) => {
      const point = Number.parseInt(code, 16);
      return Number.isFinite(point) && point > 0 && point <= 0x10ffff
        ? String.fromCodePoint(point)
        : "";
    })
    .replace(/&#(\d+);/g, (_match, code: string) => {
      const point = Number.parseInt(code, 10);
      return Number.isFinite(point) && point > 0 && point <= 0x10ffff
        ? String.fromCodePoint(point)
        : "";
    })
    .replace(
      /&(amp|lt|gt|quot|apos|nbsp|#39);/gi,
      (_match, name: string) =>
        ({
          amp: "&",
          lt: "<",
          gt: ">",
          quot: '"',
          apos: "'",
          nbsp: " ",
          "#39": "'",
        })[name.toLowerCase()] ?? "",
    );
}

function cleanText(value: string): string {
  return decodeEntities(value.replace(/<[^>]*>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

/** Resolve an EPUB-relative href against the document that contains it. */
export function resolveEpubPath(target: string, fromPath: string): string {
  const cleaned = (target || "").trim();
  if (!cleaned) return "";
  const base =
    "https://epub.invalid/" +
    fromPath.replace(/^\/+/, "").replace(/[^/]*$/, "");
  try {
    const resolved = new URL(cleaned, base);
    return decodeURIComponent(resolved.pathname.replace(/^\/+/, ""));
  } catch {
    return cleaned.replace(/^\/+/, "");
  }
}

function splitHref(
  href: string,
  tocPath: string,
): { path: string; fragment?: string } | null {
  const cleaned = decodeEntities(href.trim());
  if (!cleaned || /^[a-z][a-z0-9+.-]*:/i.test(cleaned)) return null;
  const hash = cleaned.indexOf("#");
  const target = hash >= 0 ? cleaned.slice(0, hash) : cleaned;
  const fragment = hash >= 0 ? decodeURIComponent(cleaned.slice(hash + 1)) : "";
  const path = target ? resolveEpubPath(target, tocPath) : resolveEpubPath(tocPath, tocPath);
  if (!path) return null;
  return { path, ...(fragment ? { fragment } : {}) };
}

/**
 * Parse an EPUB 3 navigation document. Prefers the `<nav epub:type="toc">`
 * element and falls back to the first `<nav>` with links.
 */
export function parseEpubNav(xhtml: string, navPath: string): EpubTocEntry[] {
  const source = String(xhtml || "")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, " ");
  const navMatches = Array.from(source.matchAll(/<nav\b([^>]*)>([\s\S]*?)<\/nav>/gi));
  const tocNav =
    navMatches.find((match) => /epub:type\s*=\s*["'][^"']*\btoc\b/i.test(match[1])) ||
    navMatches.find(
      (match) => /\bepub:type\s*=\s*["'][^"']*\b(toc|landmarks)\b/i.test(match[1]),
    ) ||
    navMatches.find((match) => /<a\b[^>]*href\s*=/i.test(match[2]));
  if (!tocNav) return [];
  const body = tocNav[2];
  const entries: EpubTocEntry[] = [];
  const seen = new Set<string>();
  let depth = 0;
  const token = /<(\/?)ol\b[^>]*>|<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  let match: RegExpExecArray | null;
  while ((match = token.exec(body)) !== null) {
    if (match[1] === "/") {
      depth = Math.max(0, depth - 1);
      continue;
    }
    if (/^<ol/i.test(match[0])) {
      depth++;
      continue;
    }
    const href = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(match[2] || "");
    if (!href) continue;
    const resolved = splitHref(href[1] ?? href[2] ?? "", navPath);
    if (!resolved) continue;
    const title = cleanText(match[3] || "");
    if (!title) continue;
    const key = resolved.path + "#" + (resolved.fragment || "");
    if (seen.has(key)) continue;
    seen.add(key);
    entries.push({
      title,
      tocPath: navPath,
      path: resolved.path,
      ...(resolved.fragment ? { fragment: resolved.fragment } : {}),
      depth: Math.max(0, depth - 1),
    });
  }
  return entries;
}

/** Parse an EPUB 2 NCX document into a flat, depth-tagged TOC list. */
export function parseEpubNcx(xml: string, ncxPath: string): EpubTocEntry[] {
  const source = String(xml || "")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, " ");
  const entries: EpubTocEntry[] = [];
  const seen = new Set<string>();
  let depth = 0;
  let pendingTitle = "";
  const token =
    /<navPoint\b[^>]*>|<\/navPoint\s*>|<text\b[^>]*>([\s\S]*?)<\/text\s*>|<content\b[^>]*\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)')[^>]*\/?>/gi;
  let match: RegExpExecArray | null;
  while ((match = token.exec(source)) !== null) {
    if (/^<navPoint/i.test(match[0])) {
      depth++;
      pendingTitle = "";
      continue;
    }
    if (/^<\/navPoint/i.test(match[0])) {
      depth = Math.max(0, depth - 1);
      pendingTitle = "";
      continue;
    }
    if (/^<text/i.test(match[0])) {
      pendingTitle = cleanText(match[1] || "");
      continue;
    }
    const href = match[2] ?? match[3] ?? "";
    const resolved = splitHref(href, ncxPath);
    if (!resolved) continue;
    const key = resolved.path + "#" + (resolved.fragment || "");
    if (seen.has(key)) continue;
    seen.add(key);
    entries.push({
      title: pendingTitle || resolved.path.split("/").pop() || "Chapter",
      tocPath: ncxPath,
      path: resolved.path,
      ...(resolved.fragment ? { fragment: resolved.fragment } : {}),
      depth: Math.max(0, depth - 1),
    });
    pendingTitle = "";
  }
  return entries;
}

/**
 * Attach spine indexes to TOC entries. Entries pointing at non-spine files
 * keep no spineIndex and are ignored by the chapter picker.
 */
export function mapTocToSpine(
  toc: EpubTocEntry[],
  spinePaths: string[],
): (EpubTocEntry & { spineIndex: number })[] {
  const indexByPath = new Map<string, number>();
  spinePaths.forEach((path, index) => {
    if (!indexByPath.has(path)) indexByPath.set(path, index);
  });
  const mapped: (EpubTocEntry & { spineIndex: number })[] = [];
  for (const entry of toc) {
    const spineIndex = indexByPath.get(entry.path);
    if (spineIndex === undefined) continue;
    mapped.push({ ...entry, spineIndex });
  }
  return mapped;
}

/** Choose the manifest item that holds the EPUB 3 navigation document. */
export function findNavItem(
  items: { href?: string | null; properties?: string | null }[],
): string | undefined {
  const nav = items.find((item) =>
    /\bnav\b/i.test(item.properties || ""),
  );
  return nav?.href || undefined;
}

/** Choose the manifest item that holds the EPUB 2 NCX document. */
export function findNcxItem(
  items: { href?: string | null; mediaType?: string | null }[],
  spineTocId?: string | null,
): string | undefined {
  const byType = items.find(
    (item) => /application\/x-dtbncx\+xml/i.test(item.mediaType || ""),
  );
  return byType?.href || undefined;
}
