import type { Media } from "../src/core/types";

export const normalizedTitle = (value: string) =>
  value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");
export function exactEdition(
  a: Pick<Media, "title" | "alternateTitles">,
  b: Pick<Media, "title" | "alternateTitles">,
) {
  const names = new Set(
    [a.title, ...(a.alternateTitles || [])]
      .map(normalizedTitle)
      .filter(Boolean),
  );
  return [b.title, ...(b.alternateTitles || [])].some((t) =>
    names.has(normalizedTitle(t)),
  );
}
// Source IDs and scanlation groups are edition identity, never conversation
// identity. Unknown identities stay explicit; aliases can be linked by users.
const authorKey = (value: string) =>
  normalizedTitle(
    value
      .replace(/^by\s+/i, "")
      .split(/;| & /)
      .map((name) => {
        const parts = name.split(",").map((p) => p.trim());
        return parts.length === 2 ? parts[1] + " " + parts[0] : name;
      })
      .join(" "),
  );
export function discussionWork(m: Media, links: Record<string, string> = {}) {
  if (Object.hasOwn(links, m.id)) return links[m.id];
  if (m.kind === "manga") return "title:manga:" + normalizedTitle(m.title);
  if (m.identifiers?.doi || m.id.startsWith("doi:"))
    return "doi:" + (m.identifiers?.doi || m.id.slice(4)).toLowerCase();
  if (m.identifiers?.arxiv || m.id.startsWith("arxiv:"))
    return (
      "arxiv:" + (m.identifiers?.arxiv || m.id.slice(6)).replace(/v\d+$/, "")
    );
  if (["movie", "anime", "series"].includes(m.kind))
    return (
      m.canonicalId ||
      (m.identifiers?.imdb ? "imdb:" + m.identifiers.imdb : m.id)
    );
  if (m.localFile) return m.canonicalId || m.id;
  if (m.kind === "book" && m.title && m.creator)
    return (
      "title:book:" + normalizedTitle(m.title) + ":" + authorKey(m.creator)
    );
  return m.canonicalId || m.id;
}
function number(value: string | number) {
  const s = String(value).trim();
  if (!/^\d+(?:\.\d+)?$/.test(s)) return "";
  // Identity is decimal text, not floating-point arithmetic. Number() can
  // silently merge distinct long integers or fractional chapter labels.
  const [integer, fraction = ""] = s.split(".");
  const whole = integer.replace(/^0+(?=\d)/, ""),
    decimal = fraction.replace(/0+$/, "");
  return whole + (decimal ? "." + decimal : "");
}
export function chapterScope(value: string, volume?: string) {
  const n = number(value),
    v = volume ? number(volume) : "";
  return n ? "chapter:" + (v ? "v" + v + ":" : "") + n : "";
}
export function episodeScope(
  season: string | number,
  episode: string | number,
) {
  const s = number(season),
    e = number(episode);
  return s && e ? "episode:s" + s + ":e" + e : "";
}
export function scopeLabel(scope: string) {
  if (scope === "work") return "Whole work";
  if (/^chapter:v/.test(scope))
    return scope.replace(/^chapter:v/, "Volume ").replace(":", " · Chapter ");
  if (scope.startsWith("chapter:")) return "Chapter " + scope.slice(8);
  if (scope.startsWith("episode:"))
    return scope.replace(/^episode:s/, "Season ").replace(":e", " · Episode ");
  return "This section";
}
