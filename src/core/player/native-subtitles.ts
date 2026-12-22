/**
 * Maps subtitle tracks discovered by the desktop native media pipeline to
 * capability-scoped WebVTT URLs. The playback ticket stays on the existing
 * origin/path; only the index query parameter changes, so embedded MKV
 * subtitles can be selected in the browser track list without leaking the
 * native job to web content.
 */
export interface NativeSubtitleInfo {
  id: number;
  codec: string;
  language: string;
  title: string;
  forced: boolean;
  default: boolean;
}

export interface NativeSubtitleTrack {
  id: number;
  url: string;
  label: string;
  lang: string;
  codec: string;
  forced: boolean;
  default: boolean;
}

const IMAGE_ONLY_SUBTITLE_CODEC = /^(?:hdmv_pgs_subtitle|dvd_subtitle|dvb_subtitle|dvb_teletext|xsub|hdmv_text_subtitle)$/i;

/** ffmpeg can transcode text-based streams to WebVTT, but not bitmap subtitles. */
export function isTextSubtitleCodec(codec: unknown) {
  const value = typeof codec === "string" ? codec.trim().toLowerCase() : "";
  if (!value) return true;
  return !IMAGE_ONLY_SUBTITLE_CODEC.test(value);
}

export function nativeSubtitleLabel(track: Pick<NativeSubtitleInfo, "title" | "language" | "forced" | "default">, id: number) {
  const title = typeof track.title === "string" ? track.title.trim().slice(0, 120) : "";
  const language = typeof track.language === "string" ? track.language.trim().slice(0, 35) : "";
  const base = title || language || `Subtitle ${id}`;
  const flags = [track.forced ? "Forced" : "", track.default ? "Default" : ""].filter(Boolean);
  return flags.length ? `${base} (${flags.join(", ")})` : base;
}

export function buildNativeSubtitleTracks(
  playUrl: string | undefined,
  subtitles: NativeSubtitleInfo[] | undefined,
  origin = typeof location !== "undefined" ? location.origin : "http://localhost",
): NativeSubtitleTrack[] {
  if (!playUrl || !Array.isArray(subtitles) || !subtitles.length) return [];
  let base: URL;
  try {
    base = new URL(playUrl, origin);
  } catch {
    return [];
  }
  if (base.pathname !== "/api/native-media/play") return [];
  const seen = new Set<number>();
  const tracks: NativeSubtitleTrack[] = [];
  for (const subtitle of subtitles.slice(0, 100)) {
    const id = Number(subtitle.id);
    if (!Number.isSafeInteger(id) || id < 0 || seen.has(id)) continue;
    if (!isTextSubtitleCodec(subtitle.codec)) continue;
    seen.add(id);
    const url = new URL(base);
    url.pathname = "/api/native-media/subtitle";
    url.searchParams.set("index", String(id));
    const language = typeof subtitle.language === "string" ? subtitle.language.slice(0, 35) : "";
    tracks.push({
      id,
      url: url.toString(),
      label: nativeSubtitleLabel(subtitle, id),
      lang: language,
      codec: typeof subtitle.codec === "string" ? subtitle.codec.slice(0, 40) : "",
      forced: !!subtitle.forced,
      default: !!subtitle.default,
    });
  }
  return tracks;
}
