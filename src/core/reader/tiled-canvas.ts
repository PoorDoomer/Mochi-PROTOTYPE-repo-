/** Pure sizing/tiling helpers for the GPU page compositor. */

export interface CanvasBudget {
  width: number;
  height: number;
  scale: number;
}

/**
 * Fit a decoded bitmap inside GPU texture/pixel budgets while preserving aspect
 * ratio. Full-resolution zoom is retained until a hard device/driver ceiling.
 */
export function fitBitmapToBudget(
  width: number,
  height: number,
  maxDimension = 8192,
  maxPixels = 16_000_000,
): CanvasBudget {
  const safeWidth = Math.max(1, width);
  const safeHeight = Math.max(1, height);
  const dimensionScale = Math.min(
    1,
    maxDimension / Math.max(safeWidth, safeHeight),
  );
  const pixelScale = Math.min(1, Math.sqrt(maxPixels / (safeWidth * safeHeight)));
  const scale = Math.max(0.01, Math.min(dimensionScale, pixelScale));
  return {
    width: Math.max(1, Math.floor(safeWidth * scale)),
    height: Math.max(1, Math.floor(safeHeight * scale)),
    scale,
  };
}

export interface TileRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Split a large page bitmap into bounded textures for mobile GPU limits. */
export function tileRects(
  width: number,
  height: number,
  tileSize = 1024,
): TileRect[] {
  const size = Math.max(64, Math.floor(tileSize));
  const safeWidth = Math.max(1, width);
  const safeHeight = Math.max(1, height);
  const rects: TileRect[] = [];
  for (let y = 0; y < safeHeight; y += size) {
    for (let x = 0; x < safeWidth; x += size) {
      rects.push({
        x,
        y,
        width: Math.min(size, safeWidth - x),
        height: Math.min(size, safeHeight - y),
      });
    }
  }
  return rects;
}

export function visibleTileRects(
  viewport: { width: number; height: number },
  page: { width: number; height: number },
  transform: { zoom: number; x: number; y: number },
  tileSize = 1024,
) {
  const zoom = Math.max(1, transform.zoom);
  // Screen-space visible bounds projected back into page coordinates.
  const left = Math.max(0, -transform.x / zoom);
  const top = Math.max(0, -transform.y / zoom);
  const right = Math.min(page.width, (viewport.width - transform.x) / zoom);
  const bottom = Math.min(page.height, (viewport.height - transform.y) / zoom);
  return tileRects(page.width, page.height, tileSize).filter((tile) => {
    return (
      tile.x < right &&
      tile.x + tile.width > left &&
      tile.y < bottom &&
      tile.y + tile.height > top
    );
  });
}

export type PageTone = "none" | "warm" | "gray" | "contrast" | "invert";

export const PAGE_TONE_MODES: Record<PageTone, number> = {
  none: 0,
  warm: 1,
  gray: 2,
  contrast: 3,
  invert: 4,
};

export function gpuToneUniforms(
  tone: string,
  brightness: number,
  sharpen = false,
) {
  const mode =
    tone in PAGE_TONE_MODES
      ? PAGE_TONE_MODES[tone as PageTone]
      : PAGE_TONE_MODES.none;
  return {
    mode,
    brightness: Number.isFinite(brightness)
      ? Math.max(0.2, Math.min(2.5, brightness))
      : 1,
    sharpen: sharpen ? 1 : 0,
  };
}

/**
 * Split a tall webtoon strip along detected blank gutters near target tile
 * boundaries, never through artwork or speech bubbles.
 */
export function planStripSlices(
  totalHeight: number,
  seamRows: number[],
  maxSliceHeight = 1600,
) {
  const height = Math.max(0, Math.floor(totalHeight));
  const max = Math.max(320, Math.floor(maxSliceHeight));
  const seams = [...new Set(seamRows)]
    .filter((row) => Number.isFinite(row) && row > 0 && row < height)
    .sort((a, b) => a - b);
  const slices: { top: number; height: number }[] = [];
  let top = 0;
  while (height - top > max) {
    const target = top + max;
    let seam = target;
    for (let i = seams.length - 1; i >= 0; i--) {
      if (seams[i] > top + max * 0.4 && seams[i] <= target) {
        seam = seams[i];
        break;
      }
    }
    if (seam <= top) seam = target;
    slices.push({ top, height: seam - top });
    top = seam;
  }
  if (height > top) slices.push({ top, height: height - top });
  return slices;
}

export function gpuToneStats(
  stats: { workerAvailable: boolean },
  tone: string,
  brightness: number,
) {
  return {
    ...gpuToneUniforms(tone, brightness),
    accelerated: Boolean(stats.workerAvailable),
  };
}
