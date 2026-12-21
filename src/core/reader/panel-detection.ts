/**
 * Lightweight, model-free manga/comic page analysis.
 *
 * Runs on a small luminance thumbnail decoded off the main thread. Detects
 * contiguous ink/panel regions separated by gutters and returns normalized
 * boxes in reading order, plus an auto-crop content box that strips uniform
 * scan borders. No ML weights or network calls are required.
 */

export interface PanelBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PageAnalysis {
  panels: PanelBox[];
  contentBounds: PanelBox;
  cropped: boolean;
  averageLuma: number;
}

function clamp01(value: number) {
  return Math.max(0, Math.min(1, value));
}

/** Convert an RGBA pixel buffer into a compact luminance array. */
export function rgbaToLuma(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
): Uint8Array {
  const count = Math.max(0, width * height);
  const luma = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    const offset = i * 4;
    luma[i] = Math.round(
      (rgba[offset] * 299 + rgba[offset + 1] * 587 + rgba[offset + 2] * 114) /
        1000,
    );
  }
  return luma;
}

function isGutterLine(
  luma: Uint8Array,
  width: number,
  height: number,
  axis: "row" | "column",
  index: number,
  border: number,
) {
  if (axis === "column") {
    // Column of pixels at x=index.
    let sum = 0;
    for (let y = 0; y < height; y++) sum += luma[y * width + index];
    const mean = sum / Math.max(1, height);
    return mean >= border;
  }
  let sum = 0;
  for (let x = 0; x < width; x++) sum += luma[index * width + x];
  const mean = sum / Math.max(1, width);
  return mean >= border;
}

function contentRuns(
  luma: Uint8Array,
  width: number,
  height: number,
  axis: "row" | "column",
  border: number,
) {
  const length = axis === "row" ? height : width;
  const runs: { start: number; end: number }[] = [];
  let start = -1;
  for (let i = 0; i < length; i++) {
    const gutter = isGutterLine(luma, width, height, axis, i, border);
    if (!gutter) {
      if (start < 0) start = i;
    } else if (start >= 0) {
      if (i - start >= 2) runs.push({ start, end: i - 1 });
      start = -1;
    }
  }
  if (start >= 0 && length - start >= 2)
    runs.push({ start, end: length - 1 });
  return runs;
}

/** Trim uniform white or black page borders. */
export function detectContentBounds(luma: Uint8Array, width: number, height: number): PanelBox {
  if (!width || !height || !luma.length) return { x: 0, y: 0, width: 1, height: 1 };
  const pixels = width * height;
  let dark = 0;
  let light = 0;
  for (let i = 0; i < pixels; i++) {
    if (luma[i] < 24) dark++;
    if (luma[i] > 238) light++;
  }
  const lightPage = light >= dark;
  // A row/column is background when nearly all its pixels match the border tone.
  const isBackgroundLine = (axis: "row" | "column", index: number) => {
    let matching = 0;
    const length = axis === "row" ? width : height;
    for (let i = 0; i < length; i++) {
      const value =
        axis === "row" ? luma[index * width + i] : luma[i * width + index];
      if (lightPage ? value > 238 : value < 24) matching++;
    }
    return matching / Math.max(1, length) > 0.985;
  };
  const full = { x: 0, y: 0, width: 1, height: 1 };
  let top = 0;
  while (top < height && isBackgroundLine("row", top)) top++;
  if (top >= height) return full;
  let bottom = height - 1;
  while (bottom >= top && isBackgroundLine("row", bottom)) bottom--;
  let left = 0;
  while (left < width && isBackgroundLine("column", left)) left++;
  if (left >= width) return full;
  let right = width - 1;
  while (right >= left && isBackgroundLine("column", right)) right--;
  const x = left / width;
  const y = top / height;
  const w = (right - left + 1) / width;
  const h = (bottom - top + 1) / height;
  // Ignore trivial 1px trims to avoid pointless layout shifts.
  if (w > 0.985 && h > 0.985) return { x: 0, y: 0, width: 1, height: 1 };
  return { x: clamp01(x), y: clamp01(y), width: clamp01(w), height: clamp01(h) };
}

/**
 * Detect panel bounding boxes from a grayscale thumbnail. `direction` orders
 * columns inside each row (RTL for manga, LTR for comics).
 */
export function analyzePageLuma(
  luma: Uint8Array,
  width: number,
  height: number,
  direction: "rtl" | "ltr" = "rtl",
  precomputedBounds?: PanelBox,
): PageAnalysis {
  let sum = 0;
  for (let i = 0; i < luma.length; i++) sum += luma[i];
  const averageLuma = luma.length ? sum / luma.length : 0;
  const contentBounds =
    precomputedBounds || detectContentBounds(luma, width, height);
  if (!width || !height || !luma.length)
    return { panels: [], contentBounds, cropped: false, averageLuma };
  const boundsW = Math.max(1, Math.round(contentBounds.width * width));
  const boundsH = Math.max(1, Math.round(contentBounds.height * height));
  const left = Math.round(contentBounds.x * width);
  const top = Math.round(contentBounds.y * height);
  const crop = new Uint8Array(boundsW * boundsH);
  for (let y = 0; y < boundsH; y++)
    crop.set(
      luma.subarray((top + y) * width + left, (top + y) * width + left + boundsW),
      y * boundsW,
    );
  const border = averageLuma > 128 ? 225 : 42;
  const rows = contentRuns(crop, boundsW, boundsH, "row", border);
  const panels: PanelBox[] = [];
  const pushBox = (rx0: number, rx1: number, ry0: number, ry1: number) => {
    const x0 = (left + rx0) / width;
    const y0 = (top + ry0) / height;
    const w = (rx1 - rx0 + 1) / width;
    const h = (ry1 - ry0 + 1) / height;
    if (w < 0.06 || h < 0.04) return;
    panels.push({
      x: clamp01(x0),
      y: clamp01(y0),
      width: clamp01(w),
      height: clamp01(h),
    });
  };
  if (rows.length > 1) {
    for (const row of rows) {
      const rowHeight = row.end - row.start + 1;
      const columns: { start: number; end: number }[] = [];
      let start = -1;
      for (let x = 0; x < boundsW; x++) {
        let sumCol = 0;
        for (let y = row.start; y <= row.end; y++)
          sumCol += crop[y * boundsW + x];
        const mean = sumCol / Math.max(1, rowHeight);
        const gutter = mean >= border;
        if (!gutter) {
          if (start < 0) start = x;
        } else if (start >= 0) {
          if (x - start >= Math.max(4, boundsW * 0.04))
            columns.push({ start, end: x - 1 });
          start = -1;
        }
      }
      if (start >= 0) columns.push({ start, end: boundsW - 1 });
      if (!columns.length) continue;
      columns.sort((a, b) =>
        direction === "rtl" ? b.start - a.start : a.start - b.start,
      );
      for (const column of columns)
        pushBox(column.start, column.end, row.start, row.end);
    }
  }
  if (!panels.length) {
    // Single-panel page or borderless webtoon strip.
    pushBox(0, boundsW - 1, 0, boundsH - 1);
    if (!panels.length)
      panels.push({ x: 0, y: 0, width: 1, height: 1 });
  }
  return {
    panels,
    contentBounds,
    cropped:
      contentBounds.x > 0.005 ||
      contentBounds.y > 0.005 ||
      contentBounds.width < 0.995 ||
      contentBounds.height < 0.995,
    averageLuma,
  };
}

/** Sort existing panels into row-major reading order for a direction. */
export function orderPanels(panels: PanelBox[], direction: "rtl" | "ltr" = "rtl") {
  return [...panels].sort((a, b) => {
    const rowDelta = a.y - b.y;
    if (Math.abs(rowDelta) > 0.05) return rowDelta;
    return direction === "rtl" ? b.x - a.x : a.x - b.x;
  });
}
