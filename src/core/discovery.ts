import type { Entry, Media } from "./types";
import {
  discussionWork,
  normalizedTitle,
} from "../../shared/media-identity.ts";

export const inApp = (m: Media) =>
  !!(
    m.localFile ||
    m.textUrl ||
    (m.mangaSource && m.sourceId) ||
    m.addonId === "org.mochi.open-cinema"
  );
const topics = (m: Media) =>
  [
    ...new Set(
      m.tags
        .filter(
          (t) =>
            typeof t === "string" &&
            t.length <= 72 &&
            !/^(read in mochi|books|open film|public domain in the usa)$/i.test(
              t,
            ),
        )
        .map((t) => t.toLowerCase()),
    ),
  ].slice(0, 10);
const author = (m: Media) =>
  m.creator &&
  m.creator !== m.source &&
  !/^(manga source|mangadex community|unknown author)$/i.test(m.creator)
    ? normalizedTitle(m.creator)
    : "";
function variation(id: string, seed: string) {
  let v = 2166136261;
  for (const c of seed + ":" + id) v = Math.imul(v ^ c.charCodeAt(0), 16777619);
  return (v >>> 0) / 4294967296;
}
export type PickReason = { media: Media; reason: string };
// Scores are local to one shelf. No upstream receives history or favorites.
// Sort once, then interleave formats in the mixed feed without moving any
// already published rows when a network catalog arrives.
export function recommendations(
  pool: Media[],
  library: Entry[],
  seed: string,
  query = "",
): PickReason[] {
  const weights = new Map<string, number>();
  const seen = new Set<string>();
  const add = (key: string, n: number) =>
    weights.set(key, (weights.get(key) || 0) + n);
  for (const { media: m, shelf, favorite, progress } of library) {
    seen.add(discussionWork(m));
    const w =
      (favorite ? 4 : 0) +
      (shelf === "Completed"
        ? 3
        : shelf === "In progress" || progress > 0
          ? 2
          : 1);
    add("kind:" + m.kind, w);
    const a = author(m);
    if (a) add("creator:" + a, w);
    for (const t of topics(m)) add(t, w);
  }
  const term = normalizedTitle(query);
  const ranked = new Map<
    string,
    { media: Media; reason: string; score: number }
  >();
  for (const m of pool) {
    if (!m?.id || !m.title) continue;
    const key = discussionWork(m);
    const interest = (k: string) =>
      Math.min(1, Math.log1p(weights.get(k) || 0) / 2);
    const names = [m.title, ...(m.alternateTitles || [])].map(normalizedTitle);
    const exact = term && names.includes(term);
    const relevance = !term
      ? 0
      : exact
        ? 100
        : names.some((t) => t.startsWith(term))
          ? 50
          : names.some((t) => t.includes(term))
            ? 30
            : 0;
    const a = interest("creator:" + author(m));
    const top = topics(m)
      .map((t) => ({ t, n: interest(t) }))
      .sort((a, b) => b.n - a.n)[0];
    const kind = interest("kind:" + m.kind);
    const score =
      relevance +
      5 * a +
      4 * (top?.n || 0) +
      1.6 * kind +
      Number(inApp(m)) * 2.5 +
      Number(!!m.cover) * 0.55 +
      variation(key, seed) * 1.65 -
      (seen.has(key) && !term ? 12 : 0);
    const reason = exact
      ? "Exact match"
      : a
        ? "More from " + m.creator
        : top?.n
          ? "You like " + top.t
          : m.addonId === "org.mochi.open-cinema"
            ? "Open film"
            : m.mangaSource === "mochi" || m.textUrl?.startsWith("/assets/")
              ? "Included in Mochi"
              : kind
                ? "From a favorite format"
                : "Discover something new";
    const prev = ranked.get(key);
    if (!prev || score > prev.score)
      ranked.set(key, { media: m, reason, score });
  }
  const sorted = [...ranked.values()].sort((a, b) => b.score - a.score);
  if (term) return sorted;
  const buckets = new Map<string, PickReason[]>();
  for (const r of sorted) {
    const bin = buckets.get(r.media.kind);
    if (bin) bin.push(r);
    else buckets.set(r.media.kind, [r]);
  }
  const mix: PickReason[] = [];
  for (let i = 0; mix.length < sorted.length; i++)
    for (const bin of buckets.values()) if (bin[i]) mix.push(bin[i]);
  return mix;
}

// Stable prefix for progressive results. Keep current metadata and remove
// withdrawn picks, then append unseen works in their new ranking order.
export function appendRecommendations(
  previous: PickReason[],
  ranked: PickReason[],
) {
  const waiting = new Map(
    ranked.map((pick) => [discussionWork(pick.media), pick]),
  );
  const result: PickReason[] = [];
  for (const { media } of previous) {
    const key = discussionWork(media);
    const current = waiting.get(key);
    if (current) {
      result.push(current);
      waiting.delete(key);
    }
  }
  return result.concat([...waiting.values()]);
}
