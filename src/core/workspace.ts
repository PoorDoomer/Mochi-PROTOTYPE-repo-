import type { Entry, Media } from "./types";
import { emptyWorkspace, type Workspace } from "../../shared/workspace.ts";
export * from "../../shared/workspace.ts";
export function readWorkspace(): Workspace {
  try {
    const w = JSON.parse(localStorage.getItem("mochi.workspace") || "null");
    if (!w || typeof w !== "object") return emptyWorkspace();
    const defaults = emptyWorkspace();
    for (const k of [
      "collections",
      "savedSearches",
      "annotations",
      "history",
      "mangaAddons",
      "presets",
    ] as const)
      if (!Array.isArray(w[k])) w[k] = defaults[k];
    return {
      ...defaults,
      ...w,
      goal:
        w.goal &&
        typeof w.goal.enabled === "boolean" &&
        Number.isFinite(w.goal.minutes)
          ? w.goal
          : defaults.goal,
      deleted: w.deleted && typeof w.deleted === "object" ? w.deleted : {},
      editionLinks:
        w.editionLinks && typeof w.editionLinks === "object"
          ? w.editionLinks
          : {},
    };
  } catch {
    return emptyWorkspace();
  }
}
export function findEditionsPath(media: Pick<Media, "title" | "kind">) {
  return (
    "/search?q=" +
    encodeURIComponent(media.title) +
    (media.kind ? "&kind=" + encodeURIComponent(media.kind) : "")
  );
}
export function resumePath(media: Media, entry?: Entry) {
  if (
    entry?.reader &&
    (!media.mangaSource ||
      (entry.reader.source === media.mangaSource &&
        entry.reader.mangaId === media.sourceId))
  )
    return (
      "/read/manga/" +
      entry.reader.source +
      "/" +
      encodeURIComponent(entry.reader.mangaId) +
      "/" +
      encodeURIComponent(entry.reader.chapterId)
    );
  if (media.id === "mochi:delivery") return "/read/manga/mochi/delivery/letter";
  if (media.kind === "manga" && !media.localFile)
    return media.mangaSource && media.sourceId
      ? "/manga/title/" +
          media.mangaSource +
          "/" +
          encodeURIComponent(media.sourceId)
      : "/manga/search/" + encodeURIComponent(media.title);
  if (
    ["book", "paper"].includes(media.kind) &&
    !media.textUrl &&
    !media.localFile &&
    !entry?.offline
  )
    return findEditionsPath(media);
  const url = "/read/" + encodeURIComponent(media.id);
  const key = entry?.position?.mediaKey;
  const episode =
    key?.startsWith(media.id + "|") && key.slice(media.id.length + 1);
  return episode &&
    episode !== "work" &&
    ["anime", "series"].includes(media.kind)
    ? url + "?episode=" + encodeURIComponent(episode)
    : url;
}
export const titleKey = (m: Pick<Media, "title" | "kind">) =>
  m.kind +
  ":" +
  m.title
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");
export function workId(m: Media, links: Record<string, string> = {}) {
  return (
    (Object.hasOwn(links, m.id) ? links[m.id] : "") ||
    m.canonicalId ||
    (m.identifiers?.doi
      ? "doi:" + m.identifiers.doi.toLowerCase()
      : m.identifiers?.isbn
        ? "isbn:" + m.identifiers.isbn.replace(/[^0-9X]/g, "")
        : m.id)
  );
}
export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob),
    a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export const exportJson = (data: unknown, name: string) =>
  downloadBlob(
    new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
    name,
  );
