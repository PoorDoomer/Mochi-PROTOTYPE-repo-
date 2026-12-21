import type { Media } from "./types";

/** Optional transparent title logo and wide backdrop artwork from metadata. */
export type MediaArtwork = {
  logo?: string;
  background?: string;
};

export type ArtworkMedia = Pick<Media, "title" | "cover"> &
  Partial<Pick<Media, "logo" | "background">>;

const MAX_ARTWORK_URL = 4000;
const UNSAFE_URL_CHARACTERS = /[\u0000-\u001f\u007f\s]/;
const preloaded = new Set<string>();

/**
 * Metadata artwork is rendered in `<img>` tags and native loaders. Accept only
 * HTTPS URLs without credentials or same-origin root paths (like `/assets/…`).
 */
export function safeArtworkUrl(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const raw = value.trim();
  if (
    !raw ||
    raw.length > MAX_ARTWORK_URL ||
    UNSAFE_URL_CHARACTERS.test(raw) ||
    raw.startsWith("//") ||
    raw.includes("\\")
  )
    return undefined;
  if (raw.startsWith("/")) return raw;
  if (!/^https:\/\//i.test(raw)) return undefined;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password)
      return undefined;
    return url.href;
  } catch {
    return undefined;
  }
}

/** Read `logo` and `background` from a Stremio meta response or meta object. */
export function artworkFromMeta(raw: unknown): MediaArtwork {
  let value = raw;
  if (value && typeof value === "object" && "meta" in value) {
    const nested = (value as { meta?: unknown }).meta;
    if (nested === null) return {};
    if (nested && typeof nested === "object") value = nested;
  }
  if (!value || typeof value !== "object") return {};
  const record = value as Record<string, unknown>;
  const logo = safeArtworkUrl(record.logo);
  const background = safeArtworkUrl(record.background);
  return {
    ...(logo ? { logo } : {}),
    ...(background ? { background } : {}),
  };
}

export function mediaArtwork(
  media?: Partial<ArtworkMedia> | null,
): MediaArtwork {
  if (!media) return {};
  const logo = safeArtworkUrl(media.logo);
  const background = safeArtworkUrl(media.background);
  return {
    ...(logo ? { logo } : {}),
    ...(background ? { background } : {}),
  };
}

/** Wide backdrop for loading screens; falls back to the cover artwork. */
export function mediaBackdrop(
  media?: Partial<ArtworkMedia> | null,
): string | undefined {
  if (!media) return undefined;
  return safeArtworkUrl(media.background) || safeArtworkUrl(media.cover);
}

/** Merge newly resolved metadata without discarding existing valid artwork. */
export function withArtwork<T extends Media>(media: T, art: MediaArtwork): T {
  const logo = safeArtworkUrl(art.logo) || safeArtworkUrl(media.logo);
  const background =
    safeArtworkUrl(art.background) || safeArtworkUrl(media.background);
  if (logo === media.logo && background === media.background) return media;
  return {
    ...media,
    ...(logo ? { logo } : {}),
    ...(background ? { background } : {}),
  };
}

/**
 * Warm logo/backdrop/cover images so a loading screen shows artwork instantly
 * instead of popping in after the request finishes.
 */
export function preloadMediaArtwork(media?: Partial<ArtworkMedia> | null) {
  if (!media || typeof Image === "undefined") return;
  const urls = [
    mediaArtwork(media).logo,
    mediaArtwork(media).background,
    safeArtworkUrl(media.cover),
  ];
  if (preloaded.size > 512) preloaded.clear();
  for (const url of urls) {
    if (!url || preloaded.has(url)) continue;
    preloaded.add(url);
    const image = new Image();
    image.decoding = "async";
    if ("fetchPriority" in image)
      (image as HTMLImageElement & { fetchPriority?: string }).fetchPriority =
        "high";
    image.src = url;
  }
}
