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
// This device's MSE decoders. HEVC on Windows is hardware-backed, so a GPU
// without Main10 support accepts hvc1.1 (Main) but refuses hvc1.2 (Main10).
function supportedCodecs() {
  if (
    typeof MediaSource === "undefined" ||
    typeof MediaSource.isTypeSupported !== "function"
  )
    return null;
  const probe = (mime: string) => {
    try {
      return MediaSource.isTypeSupported(mime);
    } catch {
      return false;
    }
  };
  return {
    h264: probe('video/mp4; codecs="avc1.640028,mp4a.40.2"'),
    hevc: probe('video/mp4; codecs="hvc1.1.6.L150.B0"'),
    hevc10: probe('video/mp4; codecs="hvc1.2.4.L150.90,mp4a.40.2"'),
    av1: probe('video/mp4; codecs="av01.0.08M.08,mp4a.40.2"'),
    vp9: probe('video/webm; codecs="vp9,opus"'),
  };
}
/** The source's labels are a ranking hint only; the player still checks the
 * container's real codec string against MediaSource before playback. */
export function streamCodecSupported(s: Partial<Stream>) {
  const support = supportedCodecs();
  if (!support) return true;
  const description = [
    s.name,
    s.title,
    s.description,
    s.behaviorHints?.filename,
  ].join(" ");
  const { codec } = streamDetails(s);
  if (codec === "AV1") return support.av1;
  if (codec === "VP9") return support.vp9;
  if (codec === "HEVC" || codec === "H265" || codec === "H.265" ||
    codec === "X265" || codec === "X.265") {
    const tenBit =
      /\b(?:10\s*-?bits?|hi10p?|hdr(?:10)?\+?|hlg|dolby\s*vision|do?vi|dv)\b/i.test(
        description,
      );
    return tenBit ? support.hevc10 : support.hevc;
  }
  if (codec === "H264" || codec === "H.264" || codec === "X264" || codec === "X.264")
    return support.h264;
  return true;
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
          Math.min(100, peers) +
          (streamCodecSupported(s) ? 0 : 4000),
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

// Source health: the client twin of server/providers.mjs sourceHealthVerdict.
// It classifies the POST /api/source-health response on this device so the
// Library tools source-health list can label a source as healthy, degraded or
// dead with a reason. tests/source-health.test.mjs asserts both agree on the
// recorded cases in tests/fixtures/source-health-recorded.json.
export type SourceHealthState = "healthy" | "degraded" | "dead";
export interface SourceHealthVerdict {
  state: SourceHealthState;
  reason: string;
  retryable: boolean;
  message: string;
}
const HEALTH_TIMEOUT = /timeout|timed out|aborted|deadline exceeded/i;
const HEALTH_CONFIGURATION =
  /enter a valid https url|use a public https|private network|without a query|configuration page|configuration link|invalid encoding|repeated settings|invalid settings|official torrentio manifest link|declared hosts/i;
const HEALTH_MALFORMED =
  /invalid [\w\u2019'-]+ (?:response|title|chapter|page|addon|manifest|pagination)|invalid pagination cursor|unsupported .*schema|not valid json|unexpected token|unexpected end of json|malformed|not a valid stremio addon manifest|invalid resource declarations|invalid catalog|invalid stream data|instead of an epub/i;
const HEALTH_RATE = /returned 429|status 429|http 429|rate limit|too many requests/i;
const HEALTH_SERVER =
  /returned 5\d\d|status 5\d\d|http 5\d\d|service unavailable|bad gateway|internal server error/i;
const HEALTH_REFUSED =
  /refus|denied|forbidden|unauthori[sz]ed|returned 40[0-9]|status 40[0-9]|http 40[0-9]/i;
export function sanitizeHealthMessage(value: unknown) {
  return String(value ?? "")
    .replace(/https?:\/\/[^\s"'<>]+/g, (found) => {
      try {
        const url = new URL(found);
        return url.origin + url.pathname;
      } catch {
        return "[url]";
      }
    })
    .slice(0, 300);
}
export function classifySourceHealth(result: unknown): SourceHealthVerdict {
  const sample = (result && typeof result === "object" ? result : {}) as {
    status?: unknown;
    message?: unknown;
    error?: unknown;
    httpStatus?: unknown;
    timedOut?: unknown;
    malformed?: unknown;
    configError?: unknown;
    offline?: unknown;
    unavailable?: unknown;
  };
  const raw =
    typeof sample.error === "string"
      ? sample.error
      : typeof sample.message === "string"
        ? sample.message
        : "";
  const message = sanitizeHealthMessage(raw);
  const httpStatus =
    typeof sample.httpStatus === "number" && Number.isInteger(sample.httpStatus)
      ? sample.httpStatus
      : null;
  const verdict = (
    state: SourceHealthState,
    reason: string,
    retryable: boolean,
  ): SourceHealthVerdict => ({ state, reason, retryable, message });
  if (sample.timedOut || HEALTH_TIMEOUT.test(message))
    return verdict("degraded", "timeout", true);
  if (sample.malformed || HEALTH_MALFORMED.test(message))
    return verdict("dead", "malformed", false);
  if (sample.configError || HEALTH_CONFIGURATION.test(message))
    return verdict("dead", "configuration", false);
  if (httpStatus === 429 || HEALTH_RATE.test(message))
    return verdict("degraded", "rate-limited", true);
  if ((httpStatus !== null && httpStatus >= 500) || HEALTH_SERVER.test(message))
    return verdict("degraded", "server-error", true);
  if (httpStatus !== null && httpStatus >= 400)
    return verdict("dead", "refused", false);
  if (HEALTH_REFUSED.test(message))
    return verdict("dead", "refused", false);
  if (message || sample.offline || sample.unavailable)
    return verdict("degraded", "unavailable", true);
  if (sample.status === "unavailable")
    return verdict("degraded", "unavailable", true);
  return verdict("healthy", "ok", false);
}


export type StreamOutcome = "ok" | "empty" | "timeout" | "error";
const TIMEOUT = /timed out|timeout|aborted|deadline/i;

/** Say what happened to one source, so an empty list explains itself. */
export function streamOutcomeLabel(
  outcome: StreamOutcome,
  source: string,
  id: string,
) {
  if (outcome === "timeout") return `${source} timed out for ${id}.`;
  if (outcome === "empty") return `${source} returned zero streams for ${id}.`;
  if (outcome === "error") return `${source} could not be read for ${id}.`;
  return `${source} returned streams for ${id}.`;
}

export async function streamSearch<T extends Source>(
  sources: T[],
  fetchStreams: (source: T) => Promise<{ streams: unknown[] }>,
  signal: AbortSignal,
  publish: (result: {
    source: T;
    streams: Stream[];
    error?: string;
    outcome: StreamOutcome;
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
        error: string | undefined,
        outcome: StreamOutcome = "ok";
      try {
        const result = await fetchStreams(source);
        if (!Array.isArray(result.streams))
          throw new Error("Invalid stream response.");
        streams = result.streams
          .slice(0, 300)
          .flatMap((value) => normalize(value, source));
        if (result.streams.length && !streams.length) {
          outcome = "error";
          error = "No usable video links in this response.";
        } else if (!result.streams.length) {
          outcome = "empty";
        }
      } catch (e) {
        const message =
          e instanceof Error && e.message
            ? e.message
            : "Source unavailable. Try again later.";
        outcome = TIMEOUT.test(message) ? "timeout" : "error";
        error = message;
      }
      if (!signal.aborted)
        publish({
          source,
          streams,
          error,
          outcome,
          remaining: --remaining,
          elapsed: Math.round(performance.now() - start),
        });
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(6, sources.length) }, worker),
  );
}
