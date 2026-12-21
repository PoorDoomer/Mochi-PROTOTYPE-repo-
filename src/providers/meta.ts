import type { Addon, Media } from "../core/types";
import { artworkFromMeta, type MediaArtwork } from "../core/artwork";
import { api } from "./index";
import { supportsResource } from "./stremio";
import { needsStreamIdMapping } from "./streamIds";

export type MetaTarget = { id: string; type: string };

/** The Stremio meta identifier for a remote film, series or anime edition. */
export function metaTargetFor(media: Media): MetaTarget | null {
  if (
    media.localFile ||
    !["anime", "movie", "series"].includes(media.kind) ||
    needsStreamIdMapping(media)
  )
    return null;
  const id = media.sourceId || media.id.replace(/^imdb:/, "");
  if (!id || id.length > 500 || id === "." || id === "..") return null;
  const type = media.sourceType || (media.kind === "movie" ? "movie" : "series");
  return { id, type };
}

/**
 * Resolve transparent logo and backdrop artwork from installed meta addons
 * (Cinemeta and any Stremio-compatible addon). Errors stay silent: artwork is
 * an enhancement and must never block opening a title.
 */
export async function fetchAddonMetaArtwork(
  addons: Addon[],
  media: Media,
  signal?: AbortSignal,
): Promise<MediaArtwork> {
  const target = metaTargetFor(media);
  if (!target) return {};
  const candidates = addons
    .filter((addon) =>
      supportsResource(addon, "meta", target.type, target.id),
    )
    .slice(0, 4);
  for (const addon of candidates) {
    if (signal?.aborted) return {};
    try {
      const data = await api<{ meta?: unknown }>("/addons/resource", {
        method: "POST",
        signal,
        body: JSON.stringify({
          endpoint: addon.endpoint,
          resource: "meta",
          type: target.type,
          id: target.id,
        }),
      });
      const artwork = artworkFromMeta(data);
      if (artwork.logo || artwork.background) return artwork;
    } catch {
      if (signal?.aborted) return {};
    }
  }
  return {};
}
