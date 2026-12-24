/**
 * Shared reader interaction helpers used by PDF, TXT, EPUB, CBZ and manga.
 * Keeping tap/swipe/keyboard decisions pure makes parity behavior testable
 * without mounting a reader.
 */

export type ReaderDirection = "rtl" | "ltr";
export type ReaderTapZones = "edges" | "reverse" | "off";

export interface SwipeInput {
  dx: number;
  dy: number;
  elapsedMs?: number;
  width?: number;
  direction?: ReaderDirection;
  /** Pixels a horizontal drag must exceed before it counts as a swipe. */
  threshold?: number;
}

/**
 * Resolve a horizontal swipe into a reading step (+1 next, -1 previous, 0 none).
 * Vertical-dominant gestures never turn the page.
 */
export function swipeStep(input: SwipeInput): -1 | 0 | 1 {
  const dx = Number.isFinite(input.dx) ? input.dx : 0;
  const dy = Number.isFinite(input.dy) ? input.dy : 0;
  const threshold = Math.max(24, input.threshold ?? 56);
  if (Math.abs(dx) < threshold || Math.abs(dx) <= Math.abs(dy) * 1.4)
    return 0;
  const direction = input.direction ?? "ltr";
  // Swipe left (dx < 0) advances left-to-right reading and goes back in RTL.
  const forward = dx < 0;
  return ((forward ? 1 : -1) * (direction === "rtl" ? -1 : 1)) as -1 | 1;
}

/**
 * Resolve an edge tap into a page step. `xRatio` is 0..1 within the reading
 * surface. Taps outside the reading edges return 0 so center taps can toggle
 * chrome instead.
 */
export function tapZoneStep(input: {
  xRatio: number;
  direction?: ReaderDirection;
  tapZones?: ReaderTapZones;
  edge?: number;
}): -1 | 0 | 1 {
  const zones = input.tapZones ?? "edges";
  if (zones === "off") return 0;
  const edge = Math.max(0.08, Math.min(0.45, input.edge ?? 0.22));
  const ratio = Number.isFinite(input.xRatio) ? input.xRatio : 0.5;
  if (ratio > edge && ratio < 1 - edge) return 0;
  const left = ratio <= edge;
  const direction = input.direction ?? "ltr";
  // Standard manga zones advance on the right edge in RTL and left in LTR.
  // Swapped zones flip the forward edge.
  const forwardOnLeft =
    zones === "reverse" ? direction !== "rtl" : direction === "rtl";
  const forward = forwardOnLeft === left;
  return forward ? 1 : -1;
}

/** True for a light tap with negligible movement suitable for tap zones. */
export function isTapGesture(input: {
  dx: number;
  dy: number;
  elapsedMs: number;
  maxDistance?: number;
  maxDuration?: number;
}) {
  const limit = input.maxDistance ?? 12;
  return (
    Math.abs(input.dx) < limit &&
    Math.abs(input.dy) < limit &&
    Number.isFinite(input.elapsedMs) &&
    input.elapsedMs < (input.maxDuration ?? 450)
  );
}

/** Pointer/touch targets that must never trigger reader page gestures. */
export function isInteractiveTarget(target: unknown): boolean {
  if (!target || typeof target !== "object") return false;
  const node = target as {
    closest?: (selector: string) => unknown;
    tagName?: string;
  };
  if (typeof node.closest === "function") {
    return Boolean(
      node.closest(
        "a,button,input,select,textarea,label,summary,[role='button'],[role='link'],[contenteditable='true'],.pdf-link-annotation,.zoom-controls",
      ),
    );
  }
  const tag = String(node.tagName || "").toLowerCase();
  return ["a", "button", "input", "select", "textarea", "label"].includes(tag);
}

/** Whether a DOM selection currently prevents accidental page turns. */
export function hasActiveSelection(selection?: { toString: () => string } | null) {
  return Boolean(selection?.toString().trim());
}

export interface ReaderKeyContext {
  direction?: ReaderDirection;
  mode?: "paged" | "vertical" | "webtoon";
  /** Into an EPUB paginated column view, ArrowLeft/Right always step columns. */
  pagedColumns?: boolean;
  hasNextChapter?: boolean;
  hasPreviousChapter?: boolean;
  canNext?: boolean;
  canPrevious?: boolean;
}

export type ReaderKeyAction =
  | "next"
  | "previous"
  | "first"
  | "last"
  | "chapter-next"
  | "chapter-previous"
  | "immersive"
  | "shortcuts"
  | "toggle-spread"
  | "cycle-mode"
  | "toggle-background"
  | "hud"
  | null;

/**
 * Shared reader keyboard map. Book readers always advance with ArrowRight and
 * go back with ArrowLeft; manga honors its reading direction. F, ?, N/P, S, M,
 * B and Shift+D mirror the manga shortcut sheet across formats where sensible.
 */
export function readerKeyAction(
  key: string,
  context: ReaderKeyContext = {},
): ReaderKeyAction {
  const lower = key.length === 1 ? key.toLowerCase() : key;
  if (lower === "?") return "shortcuts";
  if (lower === "f") return "immersive";
  if (lower === "s") return "toggle-spread";
  if (lower === "m") return "cycle-mode";
  if (lower === "b") return "toggle-background";
  if (lower === "n") return context.hasNextChapter ? "chapter-next" : null;
  if (lower === "p")
    return context.hasPreviousChapter ? "chapter-previous" : null;
  if (key === "D" && context.mode === undefined) return "hud";
  if (key === "ArrowRight") {
    if (context.mode === "paged" && context.direction === "rtl")
      return context.canNext === false ? null : "previous";
    return context.canNext === false ? null : "next";
  }
  if (key === "ArrowLeft") {
    if (context.mode === "paged" && context.direction === "rtl")
      return context.canPrevious === false ? null : "next";
    return context.canPrevious === false ? null : "previous";
  }
  if (key === "ArrowDown" || key === "PageDown") return "next";
  if (key === "ArrowUp" || key === "PageUp") return "previous";
  if (key === " ") return "next";
  if (key === "Home") return "first";
  if (key === "End") return "last";
  return null;
}

/** Direction a keyboard page turn should move for paged manga navigation. */
export function keyboardPagedStep(
  key: string,
  direction: ReaderDirection,
): -1 | 0 | 1 {
  if (key === "ArrowLeft") return direction === "rtl" ? 1 : -1;
  if (key === "ArrowRight") return direction === "rtl" ? -1 : 1;
  if (key === "ArrowDown" || key === "PageDown" || key === " ") return 1;
  if (key === "ArrowUp" || key === "PageUp") return -1;
  return 0;
}

export interface FormatLayoutPreset {
  mode: "paged" | "vertical" | "webtoon";
  direction: ReaderDirection;
  fit: "height" | "width";
}

/**
 * Automatic layout preset per manga format. Manhwa and webtoons are vertical
 * long strips; manhua is left-to-right (some manhua are page-based, so paged
 * LTR keeps gutters readable while still letting the user switch to strips);
 * manga defaults to right-to-left paged.
 */
export function formatLayoutPreset(format?: string | null): FormatLayoutPreset {
  const value = String(format || "").toLowerCase();
  if (value === "manhwa" || value === "manhua" || value === "webtoon")
    return { mode: "webtoon", direction: "ltr", fit: "width" };
  if (value === "comic")
    return { mode: "paged", direction: "ltr", fit: "height" };
  return { mode: "paged", direction: "rtl", fit: "height" };
}

/**
 * Smart comic spreads: landscape pages stay solo, pairs only combine when both
 * pages are portrait-ish, and an optional cover page stays alone. `direction`
 * only affects display order, not grouping.
 */
export function smartComicSpreads(
  count: number,
  ratioFor: (index: number) => number | undefined,
  options: { coverAlone?: boolean } = {},
): number[][] {
  if (!(count > 0)) return [];
  const groups: number[][] = [];
  let index = options.coverAlone ? 1 : 0;
  if (options.coverAlone) groups.push([0]);
  while (index < count) {
    const raw = ratioFor(index);
    const ratio = Number.isFinite(raw) && raw! > 0 ? raw! : 0.7;
    const portrait = ratio <= 1.05;
    const nextRatio = ratioFor(index + 1);
    const nextPortrait =
      index + 1 < count &&
      (Number.isFinite(nextRatio) && nextRatio! > 0
        ? nextRatio! <= 1.05
        : true);
    if (portrait && nextPortrait && index + 1 < count) {
      groups.push([index, index + 1]);
      index += 2;
    } else {
      groups.push([index]);
      index += 1;
    }
  }
  return groups;
}

/** Virtual window for long vertical comic strips; small strips stay complete. */
export function comicStripWindow(input: {
  page: number;
  count: number;
  radius?: number;
  /** Below this page count every page renders as a lightweight placeholder. */
  fullThreshold?: number;
}): { start: number; end: number; virtualized: boolean } {
  const count = Math.max(0, Math.floor(input.count || 0));
  const radius = Math.max(0, input.radius ?? 2);
  const threshold = Math.max(1, input.fullThreshold ?? 40);
  if (!count) return { start: 0, end: -1, virtualized: false };
  const page = Math.max(0, Math.min(count - 1, Math.floor(input.page || 0)));
  if (count <= threshold) return { start: 0, end: count - 1, virtualized: false };
  return {
    start: Math.max(0, page - radius),
    end: Math.min(count - 1, page + radius),
    virtualized: true,
  };
}
