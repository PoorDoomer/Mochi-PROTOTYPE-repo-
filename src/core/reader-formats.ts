/** Pure layout/search helpers shared by the PDF, EPUB and comic readers. */

export type PdfFitMode = "page" | "width" | "actual" | "custom";

export function pdfFitScale(input: {
  fit: PdfFitMode;
  pageWidth: number;
  pageHeight: number;
  viewportWidth: number;
  viewportHeight: number;
  zoom: number;
}): number {
  const {
    fit,
    pageWidth,
    pageHeight,
    viewportWidth,
    viewportHeight,
    zoom,
  } = input;
  if (!(pageWidth > 0) || !(pageHeight > 0)) return Math.max(0.25, zoom || 1);
  let scale = zoom || 1;
  if (fit === "page") {
    scale = Math.min(
      Math.max(1, viewportWidth) / pageWidth,
      Math.max(1, viewportHeight) / pageHeight,
    );
  } else if (fit === "width") {
    scale = Math.max(1, viewportWidth) / pageWidth;
  } else if (fit === "actual") {
    scale = 1;
  }
  return Math.max(0.25, Math.min(5, scale));
}

export function pdfStepZoom(currentScale: number, direction: number): number {
  return Math.max(
    0.25,
    Math.min(5, Math.round((currentScale + direction * 0.25) * 100) / 100),
  );
}

/**
 * Place one PDF text item over a scaled page. Coordinates use the browser's
 * CSS pixel space so a transparent selectable layer lines up with the canvas.
 */
export function pdfTextLayerPosition(
  viewportTransform: number[],
  itemTransform: number[],
  ascentRatio = 0.8,
) {
  const [a, b, c, d, e, f] = viewportTransform;
  const [a2, b2, c2, d2, e2, f2] = itemTransform;
  const tx = [
    a * a2 + c * b2,
    b * a2 + d * b2,
    a * c2 + c * d2,
    b * c2 + d * d2,
    a * e2 + c * f2 + e,
    b * e2 + d * f2 + f,
  ];
  const angle = Math.atan2(tx[1], tx[0]);
  const fontSize = Math.max(1, Math.hypot(tx[2], tx[3]));
  const ascent = fontSize * Math.max(0, Math.min(1, ascentRatio || 0.8));
  const left =
    angle === 0 ? tx[4] : tx[4] + ascent * Math.sin(angle);
  const top =
    angle === 0 ? tx[5] - ascent : tx[5] - ascent * Math.cos(angle);
  return { left, top, fontSize, angle };
}

export function pdfSearchPages(
  pages: string[],
  query: string,
): { page: number; count: number }[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const results: { page: number; count: number }[] = [];
  pages.forEach((text, page) => {
    const haystack = (text || "").toLowerCase();
    let from = 0;
    let count = 0;
    while (from <= haystack.length) {
      const index = haystack.indexOf(needle, from);
      if (index < 0) break;
      count++;
      from = index + needle.length;
    }
    if (count) results.push({ page, count });
  });
  return results;
}

export interface EpubSearchHit {
  page: number;
  offset: number;
  excerpt: string;
}

export function epubSearchMatches(
  plain: string[],
  query: string,
  limit = 200,
): EpubSearchHit[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const hits: EpubSearchHit[] = [];
  for (let page = 0; page < plain.length && hits.length < limit; page++) {
    const text = plain[page] || "";
    const lower = text.toLowerCase();
    let from = 0;
    while (hits.length < limit) {
      const offset = lower.indexOf(needle, from);
      if (offset < 0) break;
      const start = Math.max(0, offset - 36);
      const end = Math.min(text.length, offset + needle.length + 48);
      hits.push({
        page,
        offset,
        excerpt:
          (start > 0 ? "…" : "") +
          text.slice(start, end).replace(/\s+/g, " ").trim() +
          (end < text.length ? "…" : ""),
      });
      from = offset + needle.length;
    }
  }
  return hits;
}

export function epubFontFamily(font: string): string {
  return font === "serif" ? "Georgia,serif" : "system-ui,sans-serif";
}

export function epubColumnPageCount(
  scrollWidth: number,
  viewportWidth: number,
): number {
  return Math.max(
    1,
    Math.ceil(Math.max(1, scrollWidth) / Math.max(1, viewportWidth)),
  );
}

/** Bounded object-URL window for local comics (current pages + neighbours). */
/** Use an actionable server JSON `{error}` message when a reader fetch fails. */
export async function readerErrorMessage(
  response: Pick<Response, "headers" | "text">,
  fallback: string,
): Promise<string> {
  try {
    const declared = Number(response.headers?.get?.("content-length") || 0);
    if (declared > 64 * 1024) return fallback;
    const body = (await response.text()).slice(0, 64 * 1024);
    if (!body.trim()) return fallback;
    try {
      const data = JSON.parse(body);
      if (data && typeof data.error === "string" && data.error.trim())
        return data.error.trim().slice(0, 500);
    } catch {}
  } catch {}
  return fallback;
}

export function clampProgress(value: number, total: number): number {
  const max = Number.isFinite(total) ? Math.max(0, total) : 0;
  const progress = Number.isFinite(value) ? Math.round(value) : 0;
  return Math.max(0, Math.min(max, progress));
}

export function comicUrlWindow(input: {
  page: number;
  count: number;
  radius?: number;
  spread?: boolean;
}): number[] {
  const { page, count } = input;
  if (count <= 0) return [];
  const radius = Math.max(0, input.radius ?? 2);
  const extra = input.spread ? 1 : 0;
  const start = Math.max(0, Math.min(count - 1, page) - radius);
  const end = Math.min(count - 1, Math.max(0, page) + extra + radius);
  const indices: number[] = [];
  for (let i = start; i <= end; i++) indices.push(i);
  return indices;
}
