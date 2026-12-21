/**
 * Optional OCR / language-learning text overlay protocol.
 *
 * Compatible with Mokuro-style sidecar JSON (per-page blocks with normalized
 * boxes) and plain per-page text blocks. Coordinates are normalized 0..1 so
 * overlays stay aligned at any zoom/width without shipping page pixel data.
 */

export interface OverlayTextBlock {
  text: string;
  /** Normalized page box in 0..1 coordinates. */
  box: { x: number; y: number; width: number; height: number };
  vertical: boolean;
  page: number;
  confidence?: number;
}

export interface ParsedOverlay {
  pages: number;
  blocks: OverlayTextBlock[];
}

function validBox(value: unknown) {
  if (!Array.isArray(value) || value.length < 4) return null;
  const [x, y, width, height] = value.map(Number);
  if (
    ![x, y, width, height].every(Number.isFinite) ||
    width <= 0 ||
    height <= 0
  )
    return null;
  return {
    x: Math.max(0, Math.min(1, x)),
    y: Math.max(0, Math.min(1, y)),
    width: Math.max(0, Math.min(1, width)),
    height: Math.max(0, Math.min(1, height)),
  };
}

function blockText(block: Record<string, unknown>) {
  if (typeof block.text === "string") return block.text.trim();
  const lines = block.lines;
  if (Array.isArray(lines)) {
    return lines
      .map((line) =>
        Array.isArray(line) ? line.map(String).join("") : String(line),
      )
      .join("\n")
      .trim();
  }
  if (typeof lines === "string") return lines.trim();
  return "";
}

/** Parse Mokuro / overlay JSON into bounded normalized text blocks. */
export function parseMokuroOverlay(
  input: unknown,
  options: { maxBlocks?: number; maxPages?: number } = {},
): ParsedOverlay {
  const maxBlocks = options.maxBlocks ?? 2000;
  const maxPages = options.maxPages ?? 5000;
  const pages = Array.isArray((input as { pages?: unknown })?.pages)
    ? (input as { pages: unknown[] }).pages
    : Array.isArray(input)
      ? input
      : [];
  const blocks: OverlayTextBlock[] = [];
  let pageCount = 0;
  for (let pageIndex = 0; pageIndex < pages.length && pageIndex < maxPages; pageIndex++) {
    const page = pages[pageIndex] as { blocks?: unknown };
    pageCount++;
    if (!Array.isArray(page?.blocks)) continue;
    for (const raw of page.blocks) {
      if (blocks.length >= maxBlocks) break;
      if (!raw || typeof raw !== "object") continue;
      const block = raw as Record<string, unknown>;
      const box = validBox(block.box);
      const text = blockText(block);
      if (!box || !text) continue;
      const vertical =
        block.vertical === true ||
        block.layout === "vertical" ||
        block.writingMode === "vertical";
      const confidence = Number.isFinite(Number(block.confidence))
        ? Number(block.confidence)
        : undefined;
      blocks.push({
        text,
        box,
        vertical,
        page: pageIndex,
        ...(confidence !== undefined ? { confidence } : {}),
      });
    }
  }
  return { pages: pageCount, blocks };
}

/** Merge block text near a normalized point for dictionary/lookup popovers. */
export function blocksAtPage(
  overlay: ParsedOverlay,
  page: number,
  point?: { x: number; y: number },
) {
  const pageBlocks = overlay.blocks.filter((block) => block.page === page);
  if (!point) return pageBlocks;
  return pageBlocks.filter(
    (block) =>
      point.x >= block.box.x &&
      point.x <= block.box.x + block.box.width &&
      point.y >= block.box.y &&
      point.y <= block.box.y + block.box.height,
  );
}
