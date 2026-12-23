/**
 * URL normalization for the unified Discover/Search hub.
 *
 * `type` is accepted as a first-class alias of the legacy `kind` parameter and
 * legacy format values (`kind=manhwa|manhua|webtoon`) are normalized to
 * `kind=manga&format=...`. A no-op input returns the original search string so
 * existing shareable URLs keep their exact parameter order.
 */
export const DISCOVERY_FORMATS = ["manhwa", "manhua", "webtoon"] as const;
export type DiscoveryFormat = (typeof DISCOVERY_FORMATS)[number];

export function normalizeDiscoveryFormat(value: unknown): DiscoveryFormat | "" {
  return (DISCOVERY_FORMATS as readonly string[]).includes(String(value || ""))
    ? (value as DiscoveryFormat)
    : "";
}

export function canonicalDiscoverySearch(search: string): string {
  const source = search.startsWith("?") ? search.slice(1) : search;
  const input = new URLSearchParams(source);
  const hasType = input.has("type");
  const rawKind = input.get("kind") || "";
  const legacyFormat = normalizeDiscoveryFormat(rawKind);
  const typeValue = input.get("type") || "";
  const kind = legacyFormat ? "manga" : input.get("kind") || typeValue;
  const rawFormat = legacyFormat ? legacyFormat : input.get("format") || "";
  const format = normalizeDiscoveryFormat(rawFormat);
  if (!hasType && !legacyFormat && format === rawFormat) return search;

  const output = new URLSearchParams();
  if (kind) output.set("kind", kind);
  if (kind === "manga" && format) output.set("format", format);
  for (const [key, value] of input) {
    if (["type", "kind", "format"].includes(key)) continue;
    output.append(key, value);
  }
  return output.size ? "?" + output.toString() : "";
}
