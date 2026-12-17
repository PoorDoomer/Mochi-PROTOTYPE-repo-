import type { Addon, Media } from "../core/types";

/**
 * Stream identifiers for Stremio stream addons.
 *
 * A catalogue entry can carry an identifier no stream addon accepts (the
 * bundled anime entries use `mal:anime:<id>`). Torrentio declares
 * `idPrefixes: ["tt", "kitsu"]` with the series form `<id>:<season>:<episode>`,
 * so a bundled anime only becomes streamable after its MAL id is mapped to an
 * IMDb id. Everything here is pure so it can be unit tested without network.
 */

const VIDEO_KINDS: Media["kind"][] = ["anime", "movie", "series"];

/** Ids a Stremio stream addon can address directly. */
const STREAMABLE_ID = /^(?:tt\d+|kitsu:\d+)(?::\d+:\d+)?$/;
/** An id that still needs a season:episode suffix. */
const SERIES_BASE_ID = /^(?:tt\d+|kitsu:\d+)$/;

/** The Stremio series identifier for one episode: `<id>:<season>:<episode>`. */
export function episodeStreamId(
  baseId: string,
  season: number,
  episode: number,
): string {
  if (typeof baseId !== "string" || !SERIES_BASE_ID.test(baseId))
    throw new Error("This identifier cannot address a series episode.");
  if (
    !Number.isSafeInteger(season) ||
    !Number.isSafeInteger(episode) ||
    season < 0 ||
    episode < 0
  )
    throw new Error("Invalid season or episode number.");
  return baseId + ":" + season + ":" + episode;
}

/** True when a catalogue id matches what a stream addon declares. */
export function isStreamableId(id: string) {
  return typeof id === "string" && STREAMABLE_ID.test(id);
}

/** A catalogue id the stream addons cannot address needs a mapping first. */
export function needsStreamIdMapping(media: Media) {
  if (media.localFile || !VIDEO_KINDS.includes(media.kind)) return false;
  const id = media.sourceId || media.id.replace(/^imdb:/, "");
  return !isStreamableId(id);
}

/** The MyAnimeList numeric id of a `mal:anime:<id>` catalogue entry, if any. */
export function malAnimeId(value: string) {
  const match = /^mal:anime:([1-9]\d{0,8})$/.exec(value);
  return match ? match[1] : "";
}

/** Prefixes the enabled addons declare for one resource/type pair. */
export function declaredIdPrefixes(
  addons: Pick<Addon, "enabled" | "types" | "resources">[],
  resource: string,
  type: string,
) {
  const prefixes = new Set<string>();
  for (const addon of addons) {
    if (!addon.enabled || !addon.types.includes(type)) continue;
    for (const r of addon.resources) {
      if (typeof r === "string" || r.name !== resource) continue;
      if (r.types && !r.types.includes(type)) continue;
      for (const prefix of r.idPrefixes || []) prefixes.add(prefix);
    }
  }
  return [...prefixes].sort();
}

/** Explain why no addon was asked for a stream instead of reporting "no streams". */
export function unsupportedIdMessage(id: string, prefixes: string[]) {
  return prefixes.length
    ? `No enabled source accepts the identifier ${id}. Enabled sources accept identifiers starting with ${prefixes.join(", ")}.`
    : `No enabled stream source supports ${id}. Enable a matching source in Sources & addons.`;
}
