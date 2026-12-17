import type { Preferences } from "./types";
type Source = { id: string; name: string };
export interface Stream {
  name?: string;
  title?: string;
  description?: string;
  url?: string;
  externalUrl?: string;
  infoHash?: string;
  fileIdx?: number;
  behaviorHints?: { filename?: string };
  mochiAddonId: string;
  mochiAddonName: string;
}
function link(value: unknown) {
  if (
    typeof value !== "string" ||
    !value.startsWith("https://") ||
    value.length > 16384
  )
    return;
  try {
    const u = new URL(value);
    if (!u.username && !u.password) return value;
  } catch {}
}
function label(value: unknown) {
  return typeof value === "string" ? value.slice(0, 1200) : undefined;
}
function normalize(value: unknown, source: Source): Stream[] {
  if (!value || typeof value !== "object") return [];
  const v = value as Stream;
  const url = link(v.url),
    externalUrl = link(v.externalUrl),
    infoHash =
      typeof v.infoHash === "string" && /^[a-f0-9]{40}$/i.test(v.infoHash)
        ? v.infoHash
        : undefined;
  if (!url && !externalUrl && !infoHash) return [];
  if (
    !url &&
    !externalUrl &&
    v.fileIdx != null &&
    (!Number.isSafeInteger(v.fileIdx) || v.fileIdx < 0)
  )
    return [];
  return [
    {
      name: label(v.name),
      title: label(v.title),
      description: label(v.description),
      url,
      externalUrl,
      infoHash,
      fileIdx: v.fileIdx,
      behaviorHints: { filename: label(v.behaviorHints?.filename) },
      mochiAddonId: source.id,
      mochiAddonName: source.name,
    },
  ];
}
export function streamDetails(s: Partial<Stream>) {
  const description = [
    s.name,
    s.title,
    s.description,
    s.behaviorHints?.filename,
  ].join(" ");
  const resolution =
    Number(description.match(/\b(2160|1440|1080|720|576|480|360)p?\b/i)?.[1]) ||
    (/\b4k\b/i.test(description) ? 2160 : 0);
  const codec = description
    .match(/\b(?:[hx]\.?26[45]|hevc|av1|vp9)\b/i)?.[0]
    ?.toUpperCase();
  const audio = description
    .match(
      /\b(?:ddp?|eac3|ac3|atmos|dts|aac|truehd|multi audio|dual audio)\b/i,
    )?.[0]
    ?.toUpperCase();
  const size = description.match(/\b\d+(?:[.,]\d+)?\s*[GMT]i?B\b/i)?.[0];
  const peers = Number(description.match(/👤\s*(\d+)/)?.[1]) || 0;
  return { resolution, codec, audio, size, peers };
}
// A quality preference orders source choices without changing the underlying ABR.
export function rankStreams<T extends Partial<Stream>>(
  items: T[],
  quality: Preferences["videoQuality"],
) {
  const target =
    quality === "data-saver"
      ? 480
      : quality === "720p" || quality === "stable"
        ? 720
        : 1080;
  return items
    .map((s) => {
      const { resolution, peers } = streamDetails(s);
      const distance = resolution
        ? Math.abs(resolution - target) * (resolution > target ? 2 : 1)
        : 1000;
      return {
        s,
        score:
          (s.url ? 0 : s.infoHash ? 10000 : 20000) +
          distance -
          Math.min(100, peers),
      };
    })
    .sort((a, b) => a.score - b.score)
    .map(({ s }) => s);
}
export type Subtitle = { url: string; lang?: string; label?: string };
export function subtitleChoices(
  raw: unknown,
  source: string,
  seen: Set<string>,
): Subtitle[] {
  if (!Array.isArray(raw)) throw new Error("Invalid subtitle response.");
  const choices: Subtitle[] = [];
  for (const item of raw.slice(0, 300)) {
    const url = link(item?.url);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    const lang = label(item.lang)?.slice(0, 48);
    const title = label(item.label)?.slice(0, 100);
    choices.push({ url, lang, label: title ? title + " · " + source : source });
  }
  return choices;
}

export async function streamSearch<T extends Source>(
  sources: T[],
  fetchStreams: (source: T) => Promise<{ streams: unknown[] }>,
  signal: AbortSignal,
  publish: (result: {
    source: T;
    streams: Stream[];
    error?: string;
    remaining: number;
    elapsed: number;
  }) => void,
) {
  let remaining = sources.length,
    cursor = 0;
  async function worker() {
    while (!signal.aborted && cursor < sources.length) {
      const source = sources[cursor++],
        start = performance.now();
      let streams: Stream[] = [],
        error: string | undefined;
      try {
        const result = await fetchStreams(source);
        if (!Array.isArray(result.streams))
          throw new Error("Invalid stream response.");
        streams = result.streams
          .slice(0, 300)
          .flatMap((value) => normalize(value, source));
        if (result.streams.length && !streams.length)
          error = "No usable video links in this response.";
      } catch (e) {
        error =
          e instanceof Error && e.message
            ? e.message
            : "Source unavailable. Try again later.";
      }
      if (!signal.aborted)
        publish({
          source,
          streams,
          error,
          remaining: --remaining,
          elapsed: Math.round(performance.now() - start),
        });
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(6, sources.length) }, worker),
  );
}
