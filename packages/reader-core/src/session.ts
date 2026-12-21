import { pageAnchor } from "../../../src/core/journeys.ts";
import type {
  DocumentSource,
  ReaderMode,
  ReaderSessionSnapshot,
  ReadingDirection,
} from "./types.ts";

export interface SpreadPlanOptions {
  /** Keep the first page solo as a cover. */
  offset?: boolean;
  /** Aspect ratio above which a page is treated as landscape and solo. */
  landscapeThreshold?: number;
}

/**
 * Smart spread planner: portrait pages pair two-up, landscape pages render solo,
 * and the optional cover offset keeps page 1 alone before pairing begins.
 */
export function planSpreads(
  pageCount: number,
  ratioFor: (index: number) => number | undefined,
  options: SpreadPlanOptions = {},
): number[][] {
  const threshold = options.landscapeThreshold ?? 1.05;
  const groups: number[][] = [];
  let index = 0;
  if (options.offset && pageCount > 0) {
    groups.push([0]);
    index = 1;
  }
  while (index < pageCount) {
    const ratio = ratioFor(index);
    const nextRatio = ratioFor(index + 1);
    const portrait = !ratio || ratio <= threshold;
    const nextPortrait = !nextRatio || nextRatio <= threshold;
    if (portrait && nextPortrait && index + 1 < pageCount) {
      groups.push([index, index + 1]);
      index += 2;
    } else {
      groups.push([index]);
      index += 1;
    }
  }
  return groups;
}

/** Resolve the spread/step anchored page from a raw position. */
export function anchorPage(
  position: number,
  pageCount: number,
  step: number,
  spreads: number[][] | null,
) {
  if (!pageCount) return 0;
  if (spreads) {
    const index = spreads.findIndex((group) => group.includes(position));
    return spreads[Math.max(0, index)]?.[0] ?? 0;
  }
  return pageAnchor(position, pageCount, step);
}

/** Return the next page at a paged boundary, or null when the edge is reached. */
export function nextPagedStep(
  page: number,
  step: number,
  pageCount: number,
  spreads: number[][] | null = null,
): number | null {
  if (!pageCount) return null;
  if (spreads) {
    const index = spreads.findIndex((group) => group.includes(page));
    if (index < 0) return spreads[0]?.[0] ?? null;
    if (index >= spreads.length - 1) return null;
    return spreads[index + 1][0];
  }
  if (page + step >= pageCount) return null;
  return pageAnchor(page + step, pageCount, step);
}

export function previousPagedStep(
  page: number,
  step: number,
  pageCount: number,
  spreads: number[][] | null = null,
): number | null {
  if (!pageCount) return null;
  if (spreads) {
    const index = spreads.findIndex((group) => group.includes(page));
    if (index <= 0) return null;
    return spreads[index - 1][0];
  }
  if (page <= 0) return null;
  return pageAnchor(page - step, pageCount, step);
}

/** Framework-free reader session used by React shells and headless tests. */
export class ReaderSession {
  page: number;
  pageCount: number;
  mode: ReaderMode;
  direction: ReadingDirection;
  spread: boolean;
  spreadOffset: boolean;
  source?: DocumentSource;
  private listeners = new Set<(snapshot: ReaderSessionSnapshot) => void>();

  constructor(init: Partial<ReaderSessionSnapshot> & { source?: DocumentSource } = {}) {
    this.page = Math.max(0, init.page ?? 0);
    this.pageCount = Math.max(0, init.pageCount ?? 0);
    this.mode = init.mode ?? "paged";
    this.direction = init.direction ?? "rtl";
    this.spread = init.spread ?? false;
    this.spreadOffset = init.spreadOffset ?? false;
    this.source = init.source;
  }

  snapshot(): ReaderSessionSnapshot {
    return {
      page: this.page,
      pageCount: this.pageCount,
      mode: this.mode,
      direction: this.direction,
      spread: this.spread,
      spreadOffset: this.spreadOffset,
    };
  }

  subscribe(listener: (snapshot: ReaderSessionSnapshot) => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit() {
    const snapshot = this.snapshot();
    for (const listener of this.listeners) listener(snapshot);
  }

  setLayout(patch: Partial<Pick<ReaderSessionSnapshot, "mode" | "direction" | "spread" | "spreadOffset" | "pageCount">>) {
    if (patch.mode !== undefined) this.mode = patch.mode;
    if (patch.direction !== undefined) this.direction = patch.direction;
    if (patch.spread !== undefined) this.spread = patch.spread;
    if (patch.spreadOffset !== undefined) this.spreadOffset = patch.spreadOffset;
    if (patch.pageCount !== undefined)
      this.pageCount = Math.max(0, patch.pageCount);
    this.page = Math.max(0, Math.min(this.page, Math.max(0, this.pageCount - 1)));
    this.emit();
  }

  setPage(page: number) {
    const next = Math.max(0, Math.min(Math.max(0, this.pageCount - 1), page));
    if (next === this.page) return;
    this.page = next;
    this.emit();
  }

  move(
    delta: number,
    ratios?: (index: number) => number | undefined,
  ): "moved" | "start" | "end" {
    if (!this.pageCount) return "moved";
    if (this.mode === "paged") {
      const wideSpread = this.spread;
      const spreads =
        wideSpread && ratios
          ? planSpreads(this.pageCount, ratios, { offset: this.spreadOffset })
          : null;
      const step = spreads
        ? Math.max(1, spreads.find(group => group.includes(this.page))?.length || 1)
        : wideSpread
          ? 2
          : 1;
      const next =
        delta > 0
          ? nextPagedStep(this.page, step, this.pageCount, spreads)
          : previousPagedStep(this.page, step, this.pageCount, spreads);
      if (next === null) return delta > 0 ? "end" : "start";
      this.setPage(next);
      return "moved";
    }
    const next = Math.max(
      0,
      Math.min(this.pageCount - 1, this.page + delta),
    );
    if (next === this.page) return delta > 0 ? "end" : "start";
    this.setPage(next);
    return "moved";
  }
}

