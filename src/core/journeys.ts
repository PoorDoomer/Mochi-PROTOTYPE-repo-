import { requiresNativePlayback } from "./nativeStreaming.ts";
import type { Media, Entry } from "./types";
import { resumePath } from "./workspace.ts";

export function actionLabel(media: Media, entry?: Entry) {
  if (requiresNativePlayback(media)) return "View details";
  const path = resumePath(media, entry);
  if (path.startsWith("/search")) return "Find editions";
  if (path.startsWith("/manga/search")) return "Find chapters";
  if (path.startsWith("/manga/title")) return "View chapters";
  if (entry?.reader || entry?.position) return "Continue";
  if (media.kind === "movie") return media.localFile ? "Play" : "Find streams";
  if (["series", "anime"].includes(media.kind))
    return media.localFile ? "Play" : "Episodes";
  return "Read now";
}
export function pageAnchor(index: number, count: number, step: number) {
  const clamped = Math.max(0, Math.min(count - 1, index));
  return clamped - (clamped % step);
}
