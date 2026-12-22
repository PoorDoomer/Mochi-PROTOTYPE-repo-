/** Framework-free release intelligence for Mochi's stream picker and binge engine. */

export interface StreamLike {
  name?: string;
  title?: string;
  description?: string;
  url?: string;
  externalUrl?: string;
  infoHash?: string;
  fileIdx?: number;
  behaviorHints?: { filename?: string };
  languages?: string[];
}

export interface ReleaseInfo {
  raw: string;
  resolution: number;
  resolutionLabel: string;
  hdr: "dv" | "hdr10+" | "hdr10" | "hlg" | "";
  codec: "h264" | "hevc" | "av1" | "vp9" | "";
  codecLabel: string;
  tenBit: boolean;
  hi10p: boolean;
  audio: string;
  audioCodec: "aac" | "ac3" | "eac3" | "dts" | "truehd" | "flac" | "opus" | "mp3" | "";
  channels: number;
  atmos: boolean;
  dualAudio: boolean;
  multiAudio: boolean;
  languages: string[];
  releaseGroup: string;
  source: "remux" | "bluray" | "web-dl" | "webrip" | "hdtv" | "dvd" | "cam" | "";
  sizeBytes: number;
  sizeLabel: string;
  peers: number;
  cached: boolean;
  direct: boolean;
  torrent: boolean;
  external: boolean;
  filename: string;
  tier: "direct" | "torrent" | "external";
  badges: string[];
}

const VIDEO_EXT = /\.(?:mkv|mp4|m4v|webm|mov|avi|ts)$/i;

function parseSize(raw: string) {
  const match = /\b(\d+(?:[.,]\d+)?)\s*(TB|TiB|GB|GiB|MB|MiB|KB|KiB)\b/i.exec(
    raw,
  );
  if (!match) return { bytes: 0, label: "" };
  const value = Number(match[1].replace(",", "."));
  const unit = match[2].toUpperCase();
  const power: Record<string, number> = {
    KB: 1,
    KIB: 1,
    MB: 2,
    MIB: 2,
    GB: 3,
    GIB: 3,
    TB: 4,
    TIB: 4,
  };
  const bytes = Math.round(value * 1024 ** (power[unit] || 0));
  return {
    bytes: Number.isFinite(bytes) ? bytes : 0,
    label: `${match[1]} ${match[2].replace(/iB$/i, "B").toUpperCase()}`,
  };
}

function parseResolution(raw: string) {
  const explicit = /\b(4320|2160|1440|1080|720|576|540|480|360|240)p\b/i.exec(
    raw,
  );
  if (explicit) return Number(explicit[1]);
  if (/\b8k\b/i.test(raw)) return 4320;
  if (/\b(?:4k|uhd)\b/i.test(raw)) return 2160;
  return 0;
}

function parseHdr(raw: string): ReleaseInfo["hdr"] {
  if (/\b(?:dolby\s*vision|dovi|\bdv\b)\b/i.test(raw)) return "dv";
  if (/\bhdr10\s*\+|\bhdr10plus\b/i.test(raw)) return "hdr10+";
  if (/\bhdr10\b/i.test(raw)) return "hdr10";
  if (/\bhlg\b/i.test(raw)) return "hlg";
  if (/\bhdr\b/i.test(raw)) return "hdr10";
  return "";
}

function parseCodec(raw: string): {
  codec: ReleaseInfo["codec"];
  label: string;
} {
  if (/\b(?:hevc|h\.?265|x265)\b/i.test(raw)) return { codec: "hevc", label: "HEVC" };
  if (/\bav1\b/i.test(raw)) return { codec: "av1", label: "AV1" };
  if (/\bvp9\b/i.test(raw)) return { codec: "vp9", label: "VP9" };
  if (/\b(?:h\.?264|x264|avc)\b/i.test(raw)) return { codec: "h264", label: "H.264" };
  return { codec: "", label: "" };
}

function parseAudio(raw: string): {
  audio: string;
  audioCodec: ReleaseInfo["audioCodec"];
  channels: number;
  atmos: boolean;
} {
  const atmos = /\batmos\b/i.test(raw);
  let audio = "";
  let audioCodec: ReleaseInfo["audioCodec"] = "";
  if (/\btruehd\b/i.test(raw)) {
    audio = "TRUEHD";
    audioCodec = "truehd";
  } else if (/\bdts(?:[\s-]?hd)?(?:[\s.-]?ma)?\b/i.test(raw)) {
    audio = /\bma\b|\bhd\b/i.test(raw) ? "DTS-HD" : "DTS";
    audioCodec = "dts";
  } else if (/\bdd\+|\bddp(?:[\d.]+)?\b|\beac3\b/i.test(raw)) {
    audio = "DDP";
    audioCodec = "eac3";
  } else if (/\bac3\b|\bdd(?:[\d.]+)?\b/i.test(raw)) {
    audio = "AC3";
    audioCodec = "ac3";
  } else if (/\baac\b/i.test(raw)) {
    audio = "AAC";
    audioCodec = "aac";
  } else if (/\bflac\b/i.test(raw)) {
    audio = "FLAC";
    audioCodec = "flac";
  } else if (/\bopus\b/i.test(raw)) {
    audio = "OPUS";
    audioCodec = "opus";
  } else if (/\bmp3\b/i.test(raw)) {
    audio = "MP3";
    audioCodec = "mp3";
  }
  let channels = 0;
  const layout = /(?:^|[^0-9])([1-7])\.([01])(?![0-9])/.exec(raw);
  if (layout) channels = Number(layout[1]) + (Number(layout[2]) > 0 ? 1 : 0);
  else {
    const explicit = /\b([1-8])\s*(?:ch|channels?)\b/i.exec(raw);
    if (explicit) channels = Number(explicit[1]);
  }
  return { audio, audioCodec, channels, atmos };
}

const LANGUAGE_ALIASES: [RegExp, string][] = [
  [/\b(?:japanese|jpn|jap)\b/i, "jpn"],
  [/\b(?:english|eng)\b/i, "eng"],
  [/\b(?:french|fra|fre|vff|vfi|vfq)\b/i, "fra"],
  [/\b(?:spanish|spa|esp)\b/i, "spa"],
  [/\b(?:german|ger|deu)\b/i, "deu"],
  [/\b(?:italian|ita)\b/i, "ita"],
  [/\b(?:arabic|ara)\b/i, "ara"],
  [/\b(?:portuguese|por)\b/i, "por"],
  [/\b(?:korean|kor)\b/i, "kor"],
  [/\b(?:chinese|chi|zho|mandarin|cantonese)\b/i, "zho"],
  [/\b(?:hindi|hin)\b/i, "hin"],
  [/\b(?:russian|rus)\b/i, "rus"],
  [/\b(?:turkish|tur)\b/i, "tur"],
  [/\b(?:polish|pol)\b/i, "pol"],
  [/\b(?:dutch|nld|dut)\b/i, "nld"],
];

function parseLanguages(raw: string, provided?: string[]): string[] {
  const result = new Set<string>();
  if (Array.isArray(provided))
    for (const value of provided)
      if (typeof value === "string" && value.trim())
        result.add(value.trim().toLowerCase().slice(0, 12));
  for (const [pattern, code] of LANGUAGE_ALIASES)
    if (pattern.test(raw)) result.add(code);
  return [...result].slice(0, 8);
}

function pickFilename(stream: StreamLike, raw: string): string {
  const hint = stream.behaviorHints?.filename?.trim();
  if (hint) return hint;
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  return lines.find((line) => VIDEO_EXT.test(line)) || "";
}

function parseReleaseGroup(filename: string, raw: string): string {
  if (filename) {
    const bracketed = /^\[([^\]]{2,50})\]/.exec(filename);
    if (bracketed) return bracketed[1].trim();
    const suffix = /-([A-Za-z0-9][A-Za-z0-9._-]{1,40})\.(?:[a-z0-9]{2,4})$/i.exec(
      filename,
    );
    if (suffix) {
      const candidate = suffix[1].split(/[._]/)[0];
      if (candidate && !/^(?:x264|x265|hevc|av1|web|bluray)$/i.test(candidate))
        return candidate;
    }
  }
  const lineBracket = /\[([^\]]{2,50})\]\s*(?:\(|$)/.exec(raw);
  if (lineBracket) return lineBracket[1].trim();
  const known =
    /\b(SubsPlease|Erai-raws|HorribleSubs|Judas|NyaaSi|YIFY|RARBG|GalaxyRG|PSA|MeGusta|QxR|Tigole|FGT|Flux|NTb|EDGE2020|Pahe|EMBER|ASW|Zoro)\b/i.exec(
      raw,
    );
  return known?.[1] || "";
}

function parseSource(raw: string): ReleaseInfo["source"] {
  if (/\bremux\b/i.test(raw)) return "remux";
  if (/\bblu-?ray\b|\bbdrip\b|\bbdremux\b/i.test(raw)) return "bluray";
  if (/\bweb-?dl\b|\bwebdl\b/i.test(raw)) return "web-dl";
  if (/\bweb-?rip\b|\bweb\b/i.test(raw)) return "webrip";
  if (/\bhdtv\b/i.test(raw)) return "hdtv";
  if (/\bdvd(?:rip)?\b/i.test(raw)) return "dvd";
  if (/\b(?:hdcam|cam|hdts|telesync|ts)\b/i.test(raw)) return "cam";
  return "";
}

function buildBadges(release: Omit<ReleaseInfo, "badges">): string[] {
  const badges: string[] = [];
  if (release.resolution) {
    badges.push(
      release.resolution === 2160
        ? "4K"
        : release.resolution === 4320
          ? "8K"
          : `${release.resolution}p`,
    );
  }
  if (release.hdr) badges.push(release.hdr === "dv" ? "Dolby Vision" : release.hdr.toUpperCase());
  if (release.codecLabel)
    badges.push(
      release.codecLabel +
        (release.hi10p ? " Hi10P" : release.tenBit ? " 10-bit" : ""),
    );
  if (release.audio)
    badges.push(
      release.audio +
        (release.channels ? ` ${release.channels}ch` : "") +
        (release.atmos ? " Atmos" : ""),
    );
  if (release.dualAudio) badges.push("Dual Audio");
  else if (release.multiAudio) badges.push("Multi Audio");
  if (release.source) badges.push(release.source.toUpperCase());
  if (release.releaseGroup) badges.push(release.releaseGroup);
  if (release.sizeLabel) badges.push(release.sizeLabel);
  if (release.cached) badges.push("Cached");
  badges.push(
    release.tier === "direct"
      ? "Direct"
      : release.tier === "torrent"
        ? "Torrent"
        : "External",
  );
  return [...new Set(badges.filter(Boolean))];
}

export function parseRelease(stream: StreamLike): ReleaseInfo {
  const filename = pickFilename(stream, [stream.name, stream.title, stream.description].filter(Boolean).join("\n"));
  const raw = [
    stream.name,
    stream.title,
    stream.description,
    filename,
    stream.behaviorHints?.filename,
  ]
    .filter(Boolean)
    .join("\n");
  const resolution = parseResolution(raw);
  const codec = parseCodec(raw);
  const hdr = parseHdr(raw);
  const hi10p = /\bhi10p\b/i.test(raw);
  const tenBit = hi10p || hdr !== "" || /\b10\s*-?bits?\b/i.test(raw);
  const audioInfo = parseAudio(raw);
  const size = parseSize(raw);
  const peerMatch =
    /👤\s*(\d{1,7})/.exec(raw) ||
    /\b(\d{1,7})\s*(?:seeders?|peers?)\b/i.exec(raw) ||
    /\b(?:seeders?|peers?)\s*[:=]?\s*(\d{1,7})\b/i.exec(raw);
  const peers = peerMatch ? Number(peerMatch[1]) : 0;
  const direct = typeof stream.url === "string" && /^https:\/\//i.test(stream.url);
  const torrent = typeof stream.infoHash === "string" && /^[a-f0-9]{40}$/i.test(stream.infoHash);
  const external = typeof stream.externalUrl === "string" && /^https:\/\//i.test(stream.externalUrl);
  const tier: ReleaseInfo["tier"] = direct ? "direct" : torrent ? "torrent" : "external";
  const release: Omit<ReleaseInfo, "badges"> = {
    raw,
    resolution,
    resolutionLabel: resolution
      ? resolution === 2160
        ? "4K"
        : resolution === 4320
          ? "8K"
          : `${resolution}p`
      : "",
    hdr,
    codec: codec.codec,
    codecLabel: codec.label,
    tenBit,
    hi10p,
    audio: audioInfo.audio,
    audioCodec: audioInfo.audioCodec,
    channels: audioInfo.channels,
    atmos: audioInfo.atmos,
    dualAudio: /\bdual[\s-]?audio\b/i.test(raw),
    multiAudio: /\bmulti[\s-]?audio\b/i.test(raw),
    languages: parseLanguages(raw, stream.languages),
    releaseGroup: parseReleaseGroup(filename, raw),
    source: parseSource(raw),
    sizeBytes: size.bytes,
    sizeLabel: size.label,
    peers,
    cached: /\b(?:cached|debrid|instant)\b|⚡/i.test(raw),
    direct,
    torrent,
    external,
    filename,
    tier,
  };
  return { ...release, badges: buildBadges(release) };
}

/** Stable per-series release identity used to auto-match Episode N+1. */
export function releaseFingerprint(source: StreamLike | ReleaseInfo): string {
  const release =
    "badges" in source && "releaseGroup" in source
      ? (source as ReleaseInfo)
      : parseRelease(source as StreamLike);
  return [
    release.releaseGroup.toLowerCase(),
    release.resolution,
    release.codec,
    release.hdr,
    release.audioCodec,
    release.dualAudio ? "dual" : release.multiAudio ? "multi" : "single",
  ].join("|");
}

/** 0..100 score for how closely a candidate matches a preferred release fingerprint. */
export function releaseMatchScore(
  candidate: StreamLike | ReleaseInfo,
  preferred: StreamLike | ReleaseInfo | string,
): number {
  const release =
    "badges" in candidate && "releaseGroup" in candidate
      ? (candidate as ReleaseInfo)
      : parseRelease(candidate as StreamLike);
  const wanted =
    typeof preferred === "string"
      ? preferred
      : releaseFingerprint(preferred);
  if (!wanted) return 0;
  if (releaseFingerprint(release) === wanted) return 100;
  const [group, resolution, codec, hdr, audio, audioMode] = wanted.split("|");
  let score = 0;
  if (group && release.releaseGroup.toLowerCase() === group) score += 35;
  if (resolution && String(release.resolution) === resolution) score += 25;
  if (codec && release.codec === codec) score += 15;
  if (hdr && release.hdr === hdr) score += 8;
  if (audio && release.audioCodec === audio) score += 9;
  const candidateMode = release.dualAudio
    ? "dual"
    : release.multiAudio
      ? "multi"
      : "single";
  if (audioMode && candidateMode === audioMode) score += 8;
  return Math.min(100, score);
}

/**
 * Pick the single best release from a list: direct links beat torrents, higher
 * match to the preferred release breaks ties, and playable codecs rank first.
 */
export function pickBestRelease<T extends StreamLike>(
  items: T[],
  options: {
    preferredFingerprint?: string;
    codecSupported?: (item: T) => boolean;
    quality?: "auto" | "data-saver" | "stable" | "720p" | "1080p";
  } = {},
): T | undefined {
  if (!items.length) return undefined;
  const target =
    options.quality === "data-saver"
      ? 480
      : options.quality === "720p" || options.quality === "stable"
        ? 720
        : 1080;
  const scored = items.map((item, index) => {
    const release: ReleaseInfo =
      "releaseGroup" in item && "badges" in item
        ? (item as unknown as ReleaseInfo)
        : parseRelease(item);
    const distance = release.resolution
      ? Math.abs(release.resolution - target) * (release.resolution > target ? 2 : 1)
      : 1000;
    const supported = options.codecSupported
      ? options.codecSupported(item)
      : true;
    const score =
      (release.direct ? 0 : release.torrent ? 10000 : 20000) +
      distance -
      Math.min(100, release.peers) +
      (supported ? 0 : 4000) -
      (options.preferredFingerprint
        ? releaseMatchScore(release, options.preferredFingerprint) * 0.5
        : 0);
    return { item, score, index };
  });
  scored.sort((a, b) => a.score - b.score || a.index - b.index);
  return scored[0]?.item;
}
