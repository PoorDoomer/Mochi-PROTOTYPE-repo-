import type { Addon, Media } from "../core/types";
import { safeArtworkUrl } from "../core/artwork";

export const TORRENTIO_ID = "com.stremio.torrentio.addon";
export const TORRENTIO_CONFIGURE = "https://torrentio.strem.fun/configure";

export function streamTarget(media: Media) {
  return {
    id: media.sourceId || media.id.replace(/^imdb:/, ""),
    type: media.sourceType || (media.kind === "movie" ? "movie" : "series"),
  };
}

/** Honor Stremio's resource-level type and ID-prefix declarations. */
export function supportsResource(
  addon: Addon,
  resource: string,
  type: string,
  id: string,
) {
  return (
    addon.enabled &&
    addon.types.includes(type) &&
    addon.resources.some((r) =>
      typeof r === "string"
        ? r === resource
        : r.name === resource &&
          (!r.types || r.types.includes(type)) &&
          (!r.idPrefixes ||
            r.idPrefixes.some((prefix) => id.startsWith(prefix))),
    )
  );
}

/** fileIdx is the index in the original torrent, not the filtered video list. */
export function selectTorrentFile<T extends { index: number; name?: string }>(
  files: T[],
  fileIdx: unknown,
  filename?: unknown,
): T | undefined {
  if (!files.length)
    throw new Error("This torrent has no playable video files.");
  if (fileIdx === undefined || fileIdx === null) {
    if (files.length === 1) return files[0];
    const matches =
      typeof filename === "string" && filename
        ? files.filter((f) => f.name === filename)
        : [];
    return matches.length === 1 ? matches[0] : undefined;
  }
  if (
    typeof fileIdx !== "number" ||
    !Number.isSafeInteger(fileIdx) ||
    fileIdx < 0
  )
    throw new Error("The addon returned an invalid torrent file index.");
  const selected = files.find((file) => file.index === fileIdx);
  if (!selected)
    throw new Error(
      "The selected episode is not a browser-playable file in this torrent. Choose another stream or use a torrent client.",
    );
  return selected;
}

// Normalize third-party metadata once before it enters history or the library.
export function catalogItems(
  raw: unknown,
  addon: Pick<Addon, "id" | "name">,
  type: string,
): Media[] {
  if (!Array.isArray(raw))
    throw Error("This source returned an invalid catalog.");
  const result: Media[] = [];
  const ids = new Set<string>();
  const text = (value: unknown, max = 500) =>
    typeof value === "string" ? value.trim().slice(0, max) : "";
  const web = (value: unknown) => {
    const link = text(value, 4000);
    if (!link.startsWith("https://")) return;
    try {
      const u = new URL(link);
      if (!u.username && !u.password) return u.href;
    } catch {}
  };
  for (const m of raw.slice(0, 1000)) {
    if (
      typeof m?.id !== "string" ||
      !m.id.trim() ||
      m.id.length > 500 ||
      ids.has(m.id)
    )
      continue;
    ids.add(m.id);
    const id = /^tt\d+$/.test(m.id) ? "imdb:" + m.id : addon.id + ":" + m.id;
    if (id.length > 500) continue;
    const sourceType = text(m.type, 64) || type;
    const kind: Media["kind"] = [
      "movie",
      "series",
      "anime",
      "book",
      "manga",
      "paper",
    ].includes(sourceType)
      ? (sourceType as Media["kind"])
      : "movie";
    const genres: unknown[] = Array.isArray(m.genres) ? m.genres : [];
    const poster = text(m.poster, 4000);
    const logo = safeArtworkUrl(m.logo);
    const background = safeArtworkUrl(m.background);
    result.push({
      id,
      title: text(m.name) || m.id,
      kind,
      addonId: addon.id,
      sourceId: m.id,
      sourceType,
      creator: addon.name,
      cover: /^\/assets\/[\w.-]+$/.test(poster) ? poster : web(poster) || "",
      ...(logo ? { logo } : {}),
      ...(background ? { background } : {}),
      year:
        Number(
          String(
            typeof m.releaseInfo === "number"
              ? m.releaseInfo
              : text(m.releaseInfo),
          ).slice(0, 4),
        ) || 0,
      description:
        text(m.description, 20000) || "Metadata provided by " + addon.name,
      tags: [
        ...new Set(
          genres
            .slice(0, 30)
            .map((v) => text(v, 100))
            .filter(Boolean),
        ),
      ],
      source: addon.name,
      total: kind === "movie" ? 100 : 1,
      unit: kind === "movie" ? "%" : "episodes",
      url: web(m.website),
    });
  }
  return result;
}
