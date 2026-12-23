export type ReaderMode = "paged" | "vertical" | "webtoon";

export interface ReaderSignals {
  saveData: boolean;
  effectiveType: string;
  deviceMemory: number;
  reducedData: boolean;
  viewportWidth: number;
  devicePixelRatio: number;
}

export type ReaderQuality = "saver" | "auto" | "high" | "original";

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
export const READER_SAVER_WIDTH_MAX = 800;

/** Round request widths up to a codec-friendly multiple of 16. */
export function snapReaderWidth(value: number, cap = READER_WIDTH_MAX) {
  if (!Number.isFinite(value) || value <= 0) return 0;
  const stepped = Math.ceil(value / READER_WIDTH_STEP) * READER_WIDTH_STEP;
  return Math.max(
    READER_WIDTH_MIN,
    Math.min(Math.min(READER_WIDTH_MAX, cap), stepped),
  );
}

export function normalizeReaderQuality(value: unknown): ReaderQuality {
  return value === "saver" || value === "high" || value === "original"
    ? value
    : "auto";
}

export function readerEffectiveDpr(
  value: number,
  quality: ReaderQuality,
  saveData = false,
) {
  const dpr = Math.max(1, Number.isFinite(value) && value > 0 ? value : 1);
  if (quality === "saver") return Math.min(dpr, 2);
  if (quality === "high") return Math.min(dpr, 4);
  if (saveData) return Math.min(dpr, 2);
  return Math.min(dpr, 3);
}

export function readerWidthCap(quality: ReaderQuality, saveData = false) {
  if (quality === "saver") return READER_SAVER_WIDTH_MAX;
  if (quality === "high") return READER_WIDTH_MAX;
  if (saveData) return 1024;
  return 2048;
}

/**
 * Physical-pixel request width for a page. Paged fit-height books derive width
 * from the physical viewport height and the page aspect ratio; vertical and
 * fit-width strips use the rendered column width.
 */
export function readerImageWidth(input: {
  viewportWidth: number;
  viewportHeight: number;
  devicePixelRatio: number;
  cssWidth?: number;
  viewportWidthPref?: number;
  mode?: ReaderMode;
  fit?: "height" | "width";
  spread?: boolean;
  aspect?: number;
  quality?: ReaderQuality;
  saveData?: boolean;
  constrained?: boolean;
}) {
  const quality = normalizeReaderQuality(input.quality);
  if (quality === "original") return 0;
  const dpr = readerEffectiveDpr(
    input.devicePixelRatio,
    quality,
    Boolean(input.saveData),
  );
  const viewport = Math.max(
    320,
    Math.min(2560, input.viewportWidth || 1280),
  );
  const preferred = input.viewportWidthPref
    ? Math.max(320, input.viewportWidthPref)
    : viewport;
  const column = Math.max(
    160,
    Math.min(input.cssWidth || viewport, preferred),
  );
  const mode = input.mode || "paged";
  const aspect =
    Number.isFinite(input.aspect) && (input.aspect || 0) > 0
      ? Math.min(3, Math.max(0.15, input.aspect!))
      : 0;
  let cssTarget = column;
  if (mode === "paged" && input.fit === "height" && aspect) {
    const height = Math.max(320, input.viewportHeight || 800);
    cssTarget = height * aspect;
  }
  const spread = Boolean(input.spread && mode === "paged");
  let target = cssTarget * dpr * (spread ? 0.5 : 1);
  const cap = readerWidthCap(quality, Boolean(input.saveData));
  if (input.constrained && quality === "auto") target = Math.min(target, 1280);
  target = Math.min(target, cap);
  // use precise column width for vertical strips instead of the viewport when
  // a max-width preference is narrower.
  return snapReaderWidth(target, cap);
}

export function imageRequestOptions(input: {
  quality?: ReaderQuality;
  dpr?: number;
  viewportWidth?: number;
  viewportHeight?: number;
  cssWidth?: number;
  widthPref?: number;
  mode?: ReaderMode;
  fit?: "height" | "width";
  spread?: boolean;
  aspect?: number;
  saveData?: boolean;
  constrained?: boolean;
  webp?: boolean;
}) {
  const quality = normalizeReaderQuality(input.quality);
  if (quality === "original")
    return { tier: "original" as const, width: 0, format: "original" as const };
  const width = readerImageWidth({
    viewportWidth: input.viewportWidth || 1280,
    viewportHeight: input.viewportHeight || 800,
    devicePixelRatio: input.dpr || 1,
    cssWidth: input.cssWidth,
    viewportWidthPref: input.widthPref,
    mode: input.mode,
    fit: input.fit,
    spread: input.spread,
    aspect: input.aspect,
    quality,
    saveData: input.saveData,
    constrained: input.constrained,
  });
  return {
    tier: quality,
    width,
    ...(input.webp ? { format: "webp" as const } : {}),
  };
}

/** Two-page spreads render each page into roughly half the viewport width. */
export function spreadAwareImageWidth(baseWidth: number, spread: boolean) {
  if (!baseWidth) return 0;
  return spread ? snapReaderWidth(baseWidth / 2) : snapReaderWidth(baseWidth);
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
  const quality = normalizeReaderQuality(prefs.quality);
  const imageWidth =
    quality === "original"
      ? 0
      : readerImageWidth({
          viewportWidth: signals.viewportWidth || 1280,
          viewportHeight:
            typeof innerHeight === "number" ? innerHeight : 800,
          devicePixelRatio: signals.devicePixelRatio || 1,
          viewportWidthPref: prefs.width || 900,
          mode: prefs.mode,
          fit: "width",
          quality,
          saveData,
          constrained,
        });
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
