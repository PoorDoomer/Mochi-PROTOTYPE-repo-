// Bounded persistence for measured/server-reported manga page aspect ratios so
// virtual spacers start near their real height on later visits. Keys are the
// original (never signed-in) source page URLs.
const RATIO_KEY = "mochi.image-ratios.v1";
const RATIO_LIMIT = 1200;
const RATIO_MIN = 0.01;
const RATIO_MAX = 20;

export interface StoredImageRatio {
  ratio: number;
  width?: number;
  height?: number;
  at: number;
}

const ratios = new Map<string, StoredImageRatio>();
let loaded = false;
let persistTimer: ReturnType<typeof setTimeout> | undefined;

function storage(): Storage | undefined {
  try {
    return typeof localStorage === "undefined" ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

function validRatio(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= RATIO_MIN &&
    value <= RATIO_MAX
  );
}

function validDimension(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value > 0 &&
    value <= 100000
  );
}

function load() {
  if (loaded) return;
  loaded = true;
  const store = storage();
  if (!store) return;
  try {
    const parsed = JSON.parse(store.getItem(RATIO_KEY) || "{}");
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return;
    for (const [url, entry] of Object.entries(parsed)) {
      if (
        !url ||
        !entry ||
        typeof entry !== "object" ||
        !validRatio((entry as StoredImageRatio).ratio)
      )
        continue;
      const item = entry as Partial<StoredImageRatio>;
      ratios.set(url, {
        ratio: item.ratio!,
        ...(validDimension(item.width) ? { width: item.width } : {}),
        ...(validDimension(item.height) ? { height: item.height } : {}),
        at:
          typeof item.at === "number" && Number.isFinite(item.at)
            ? item.at
            : 0,
      });
    }
    if (ratios.size > RATIO_LIMIT) {
      const ordered = [...ratios.entries()].sort(
        ([, a], [, b]) => a.at - b.at,
      );
      ratios.clear();
      for (const [url, entry] of ordered.slice(-RATIO_LIMIT))
        ratios.set(url, entry);
    }
  } catch {}
}

function persist() {
  if (persistTimer !== undefined) {
    clearTimeout(persistTimer);
    persistTimer = undefined;
  }
  const store = storage();
  if (!store) return;
  try {
    store.setItem(RATIO_KEY, JSON.stringify(Object.fromEntries(ratios)));
  } catch {}
}

function schedulePersist() {
  if (persistTimer !== undefined) clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    persistTimer = undefined;
    persist();
  }, 150);
}

export function cachedImageRatio(url: string): StoredImageRatio | undefined {
  if (!url) return undefined;
  load();
  const hit = ratios.get(url);
  return hit ? { ...hit } : undefined;
}

export function rememberImageRatio(url: string, ratio: number) {
  if (!url || !validRatio(ratio)) return;
  load();
  const previous = ratios.get(url);
  ratios.delete(url);
  ratios.set(url, {
    ratio,
    ...(previous?.width ? { width: previous.width } : {}),
    ...(previous?.height ? { height: previous.height } : {}),
    at: Date.now(),
  });
  while (ratios.size > RATIO_LIMIT) ratios.delete(ratios.keys().next().value!);
  schedulePersist();
}

export function rememberImageDimensions(
  url: string,
  width: number,
  height: number,
) {
  if (
    !url ||
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  )
    return;
  const ratio = width / height;
  if (!validRatio(ratio)) return;
  load();
  ratios.delete(url);
  ratios.set(url, { ratio, width, height, at: Date.now() });
  while (ratios.size > RATIO_LIMIT) ratios.delete(ratios.keys().next().value!);
  schedulePersist();
}

/** Persist pending ratio updates immediately (used on unmount and in tests). */
export function flushImageRatios() {
  load();
  if (persistTimer !== undefined) persist();
}

export function resetImageRatioCacheForTests() {
  ratios.clear();
  loaded = false;
  if (persistTimer !== undefined) {
    clearTimeout(persistTimer);
    persistTimer = undefined;
  }
}
