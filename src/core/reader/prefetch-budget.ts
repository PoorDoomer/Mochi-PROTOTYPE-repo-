/**
 * Prefetch byte budgets for the manga reader.
 *
 * Higher resolutions multiply per-page bytes, so prefetch is planned by an
 * explicit byte envelope instead of page count alone: the immediate next page
 * always wins, and distant speculation stops once the budget is spent.
 */
import type { ReaderMode, ReaderQuality } from "../reader-performance";

export interface PrefetchBudgetInput {
  quality: ReaderQuality;
  mode: ReaderMode;
  imageWidth: number;
  saveData?: boolean;
  constrained?: boolean;
}

export interface PrefetchPageShape {
  width?: number;
  height?: number;
  estimatedBytes?: number;
}

export interface PrefetchCandidate extends PrefetchPageShape {
  index: number;
}

const QUALITY_BYTES: Record<ReaderQuality, number> = {
  saver: 1_600_000,
  auto: 6_500_000,
  high: 14_000_000,
  original: 22_000_000,
};

/** Bytes per compressed pixel used to estimate a page's transfer size. */
const QUALITY_BYTES_PER_PIXEL: Record<ReaderQuality, number> = {
  saver: 0.045,
  auto: 0.12,
  high: 0.2,
  original: 0.32,
};

/** Total bytes a reader may spend on look-ahead prefetch for one batch. */
export function prefetchByteBudget(input: PrefetchBudgetInput): number {
  const base = QUALITY_BYTES[input.quality] ?? QUALITY_BYTES.auto;
  const modeFactor = input.mode === "paged" ? 0.75 : 1;
  const widthFactor =
    input.imageWidth > 1600 ? 1.5 : input.imageWidth > 0 && input.imageWidth < 600 ? 0.6 : 1;
  const networkFactor = input.saveData
    ? 0
    : input.constrained
      ? 0.4
      : 1;
  return Math.round(base * modeFactor * widthFactor * networkFactor);
}

/** Estimate transfer bytes for one page at the requested resolution. */
export function estimatePageBytes(input: {
  width?: number;
  height?: number;
  imageWidth: number;
  quality: ReaderQuality;
  aspect?: number;
}): number {
  const { width, height, imageWidth, quality } = input;
  const bpp = QUALITY_BYTES_PER_PIXEL[quality] ?? QUALITY_BYTES_PER_PIXEL.auto;
  if (quality === "original") {
    if (Number.isFinite(width) && width! > 0 && Number.isFinite(height) && height! > 0)
      return Math.max(24_000, Math.min(20_000_000, Math.round(width! * height! * bpp)));
  }
  const targetWidth = Math.max(
    120,
    Math.min(2560, imageWidth > 0 ? imageWidth : Number.isFinite(width) && width! > 0 ? width! : 800),
  );
  let ratio = input.aspect;
  if (!ratio || !Number.isFinite(ratio) || ratio <= 0) {
    ratio =
      Number.isFinite(width) && width! > 0 && Number.isFinite(height) && height! > 0
        ? width! / height!
        : 0.7;
  }
  const targetHeight = targetWidth / Math.max(0.08, Math.min(8, ratio));
  const boundedWidth = Math.min(targetWidth, Number.isFinite(width) && width! > 0 ? Math.max(width!, targetWidth * 0.5) : targetWidth);
  return Math.max(
    24_000,
    Math.min(
      12_000_000,
      Math.round(boundedWidth * targetHeight * bpp),
    ),
  );
}

/**
 * Greedy ordered selection under a byte budget. The first candidate (the
 * immediate next page) is always kept when any budget exists, even if a single
 * page is larger than the envelope, so page turns never lose their head start.
 */
export function selectPrefetchWithinBudget<T extends PrefetchCandidate>(
  candidates: T[],
  budgetBytes: number,
  options: { alwaysFirst?: boolean } = {},
): T[] {
  if (!(budgetBytes > 0) || !candidates.length) return [];
  const alwaysFirst = options.alwaysFirst !== false;
  const selected: T[] = [];
  let spent = 0;
  for (const candidate of candidates) {
    const cost = Math.max(1, Math.round(candidate.estimatedBytes || 24_000));
    if (!selected.length && alwaysFirst) {
      selected.push(candidate);
      spent += cost;
      continue;
    }
    if (spent + cost > budgetBytes) continue;
    selected.push(candidate);
    spent += cost;
  }
  return selected;
}

/** Build prefetch candidates with byte estimates from reader page entries. */
export function prefetchCandidates(
  indexes: number[],
  pages: PrefetchPageShape[],
  input: { imageWidth: number; quality: ReaderQuality; ratioFor?: (index: number) => number | undefined },
): PrefetchCandidate[] {
  return indexes
    .filter((index) => index >= 0 && index < pages.length)
    .map((index) => {
      const page = pages[index] || {};
      const aspect = input.ratioFor?.(index);
      return {
        index,
        width: page.width,
        height: page.height,
        aspect,
        estimatedBytes:
          page.estimatedBytes ??
          estimatePageBytes({
            width: page.width,
            height: page.height,
            aspect,
            imageWidth: input.imageWidth,
            quality: input.quality,
          }),
      };
    });
}
