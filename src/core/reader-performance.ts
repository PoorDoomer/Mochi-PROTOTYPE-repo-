export type ReaderMode = "paged" | "vertical" | "webtoon";
export type ReaderQuality = "auto" | "high" | "original" | "saver";

export interface ReaderSignals {
  saveData: boolean;
  effectiveType: string;
  deviceMemory: number;
  reducedData: boolean;
  viewportWidth: number;
  devicePixelRatio: number;
}

export interface ReaderPreferences {
  mode: ReaderMode;
  width: number;
  quality: ReaderQuality;
}

export interface ReaderAdaptiveProfile {
  saveData: boolean;
  constrained: boolean;
  highEnd: boolean;
  windowRadius: number;
  activeRadius: number;
  prefetchDistance: number;
  imageWidth: number;
}

type ConnectionLike = {
  saveData?: boolean;
  effectiveType?: string;
  addEventListener?: (name: string, listener: () => void) => void;
  removeEventListener?: (name: string, listener: () => void) => void;
};

export function readerConnection(): ConnectionLike | undefined {
  if (typeof navigator === "undefined") return undefined;
  const nav = navigator as Navigator & {
    connection?: ConnectionLike;
    mozConnection?: ConnectionLike;
    webkitConnection?: ConnectionLike;
  };
  return nav.connection || nav.mozConnection || nav.webkitConnection;
}

export function detectReaderSignals(
  input: Partial<ReaderSignals> = {},
): ReaderSignals {
  const connection = readerConnection();
  const navigatorMemory =
    typeof navigator !== "undefined"
      ? Number(
          (navigator as Navigator & { deviceMemory?: number }).deviceMemory || 0,
        )
      : 0;
  const reducedData =
    typeof matchMedia === "function"
      ? Boolean(matchMedia("(prefers-reduced-data: reduce)").matches)
      : false;
  return {
    saveData: input.saveData ?? Boolean(connection?.saveData),
    effectiveType:
      input.effectiveType ?? String(connection?.effectiveType || ""),
    deviceMemory:
      input.deviceMemory ??
      (Number.isFinite(navigatorMemory) ? navigatorMemory : 0),
    reducedData: input.reducedData ?? reducedData,
    viewportWidth:
      input.viewportWidth ??
      (typeof innerWidth === "number" ? innerWidth : 1280),
    devicePixelRatio:
      input.devicePixelRatio ??
      (typeof devicePixelRatio === "number" ? devicePixelRatio : 1),
  };
}

export const READER_WIDTH_MIN = 160;
export const READER_WIDTH_MAX = 2560;
export const READER_WIDTH_STEP = 16;

export function snapReaderWidth(value: number) {
  if (!Number.isFinite(value) || value <= 0) return 0;
  const snapped = Math.round(value / READER_WIDTH_STEP) * READER_WIDTH_STEP;
  return Math.max(READER_WIDTH_MIN, Math.min(READER_WIDTH_MAX, snapped));
}

/** Two-page spreads render each page into roughly half the viewport width. */
export function spreadAwareImageWidth(baseWidth: number, spread: boolean) {
  if (!baseWidth) return 0;
  return spread ? snapReaderWidth(baseWidth / 2) : baseWidth;
}

export function readerAdaptiveProfile(
  signals: ReaderSignals,
  prefs: ReaderPreferences,
): ReaderAdaptiveProfile {
  const saveData = Boolean(signals.saveData || signals.reducedData);
  const effective = String(signals.effectiveType || "").toLowerCase();
  const slowNetwork = ["slow-2g", "2g", "3g"].includes(effective);
  const lowMemory = signals.deviceMemory > 0 && signals.deviceMemory <= 2;
  const constrained = saveData || slowNetwork || lowMemory;
  const highEnd =
    !constrained &&
    (signals.deviceMemory === 0 || signals.deviceMemory >= 4) &&
    (effective === "" || effective === "4g");
  const windowRadius = saveData ? 2 : constrained ? 3 : 4;
  const activeRadius =
    prefs.mode === "webtoon" ||
    prefs.mode === "paged" ||
    saveData ||
    constrained
      ? 1
      : 3;
  const prefetchDistance = saveData ? 0 : constrained ? 1 : 2;
  let imageWidth = 0;
  if (prefs.quality !== "original") {
    const viewport = Math.max(320, Math.min(2560, signals.viewportWidth || 1280));
    const dpr = Math.max(1, Math.min(4, signals.devicePixelRatio || 1));
    // Paged pages are bounded by the viewport/fit-height, not the reading
    // column width preference (which is for vertical/webtoon strips).
    const cssWidth =
      prefs.mode === "paged"
        ? viewport
        : Math.min(viewport, Math.max(320, prefs.width || 900));
    const deviceWidth = cssWidth * dpr;
    const cap =
      prefs.quality === "saver"
        ? 560
        : prefs.quality === "high"
          ? 2560
          : saveData
            ? 560
            : constrained
              ? 800
              : 2560;
    imageWidth = snapReaderWidth(Math.min(deviceWidth, cap));
  }
  return {
    saveData,
    constrained,
    highEnd,
    windowRadius,
    activeRadius,
    prefetchDistance,
    imageWidth,
  };
}

/** Inclusive mounted page range for the vertical/webtoon virtual strip. */
export function stripWindow(pageIndex: number, pageCount: number, radius: number) {
  if (pageCount <= 0) return { start: 0, end: -1 };
  const center = Math.max(0, Math.min(pageCount - 1, pageIndex));
  const safeRadius = Math.max(0, Math.floor(radius));
  return {
    start: Math.max(0, center - safeRadius),
    end: Math.min(pageCount - 1, center + safeRadius),
  };
}

/**
 * Paged/spread prefetch candidates in reading priority: next spread first,
 * then the previous spread when the connection is not constrained.
 */
export function pagedPrefetchTargets(
  page: number,
  step: number,
  pageCount: number,
  distance: number,
) {
  if (distance <= 0 || pageCount <= 0) return [];
  const span = Math.max(1, step);
  const active = new Set<number>();
  for (let offset = 0; offset < span; offset++) active.add(page + offset);
  const next: number[] = [];
  for (let offset = 0; offset < span; offset++) {
    const index = page + span + offset;
    if (index >= 0 && index < pageCount && !active.has(index))
      next.push(index);
  }
  if (distance < 2) return next.length ? [next[0]] : [];
  const previous: number[] = [];
  for (let offset = 0; offset < span; offset++) {
    const index = page - span + offset;
    if (index >= 0 && index < pageCount && !active.has(index))
      previous.push(index);
  }
  return [...next, ...previous];
}

/** Vertical/webtoon prefetch candidates in the current scroll direction. */
export function verticalPrefetchTargets(
  start: number,
  end: number,
  pageCount: number,
  direction: 1 | -1,
  distance: number,
) {
  if (distance <= 0 || pageCount <= 0) return [];
  const step = direction >= 0 ? 1 : -1;
  let index = direction >= 0 ? end + 1 : start - 1;
  const targets: number[] = [];
  for (let count = 0; count < distance; count++, index += step) {
    if (index >= 0 && index < pageCount) targets.push(index);
  }
  return targets;
}
