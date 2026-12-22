/**
 * Subtitle engine: encoding detection, SRT/VTT/ASS/SSA parsing, cue indexing,
 * offset rebasing and dual-subtitle composition. Zero dependencies.
 */

export interface SubtitleCue {
  start: number;
  end: number;
  text: string;
}

export interface CueIndex {
  cues: SubtitleCue[];
  activeAt(time: number): SubtitleCue[];
}

const MAX_CUES = 100_000;
const HTML_TAGS = /<\/?(?:i|b|u|s|em|strong|font|c|v|ruby|rt|rp)[^>]*>/gi;
const ASS_OVERRIDE = /\{[^}]*\}/g;

function cleanCueText(value: string) {
  return value
    .replace(HTML_TAGS, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/\\N/g, "\n")
    .replace(/\\h/g, " ")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .join("\n")
    .trim();
}

/** Parse `HH:MM:SS,mmm`, `MM:SS.mmm` or ASS `H:MM:SS.cc`. */
export function parseTimecode(value: string): number | null {
  const raw = value.trim().replace(",", ".");
  const match = /^(?:(\d+):)?(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?$/.exec(raw);
  if (!match) return null;
  const hours = Number(match[1] || 0);
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  const fraction = match[4] ? Number(match[4].padEnd(3, "0")) / 1000 : 0;
  if (minutes > 59 || seconds > 59) return null;
  const total = hours * 3600 + minutes * 60 + seconds + fraction;
  return Number.isFinite(total) ? total : null;
}

export function formatTimecode(seconds: number, comma = true): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const secs = Math.floor(safe % 60);
  const ms = Math.floor((safe - Math.floor(safe)) * 1000);
  const stamp = `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}${comma ? "," : "."}${String(ms).padStart(3, "0")}`;
  return stamp;
}

/** Best-effort legacy encoding sniffing for subtitle files. */
export function detectSubtitleEncoding(bytes: Uint8Array): string {
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf)
    return "utf-8";
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) return "utf-16le";
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) return "utf-16be";
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return "utf-8";
  } catch {}
  const candidates = [
    "shift_jis",
    "gb18030",
    "euc-kr",
    "windows-1256",
    "windows-1251",
    "windows-1252",
  ];
  const scoreText = (text: string) => {
    let score = 0;
    let script = 0;
    for (const char of text) {
      const code = char.codePointAt(0) || 0;
      if (code === 0xfffd) score -= 8;
      else if (code < 0x20 && char !== "\n" && char !== "\r" && char !== "\t")
        score -= 2;
      else if (code >= 0x0600 && code <= 0x06ff) {
        score += 4;
        script++;
      } else if (code >= 0x3040 && code <= 0x30ff) {
        score += 4;
        script++;
      } else if (code >= 0x4e00 && code <= 0x9fff) {
        score += 2;
        script++;
      } else if (code >= 0xac00 && code <= 0xd7af) {
        score += 4;
        script++;
      } else if (code >= 0x0400 && code <= 0x04ff) {
        score += 3;
        script++;
      } else if (code >= 0x20) score += 1;
    }
    return { score, script };
  };
  let best: { encoding: string; score: number; script: number } | null = null;
  for (const encoding of candidates) {
    let text: string;
    try {
      text = new TextDecoder(encoding, { fatal: true }).decode(bytes);
    } catch {
      continue;
    }
    const { score, script } = scoreText(text);
    if (
      !best ||
      score > best.score ||
      (score === best.score && script > best.script)
    )
      best = { encoding, score, script };
  }
  return best?.encoding || "windows-1252";
}

export function decodeSubtitleBytes(
  bytes: Uint8Array,
  declared = "",
): { text: string; encoding: string } {
  const encoding = declared.trim() || detectSubtitleEncoding(bytes);
  let decoder: TextDecoder;
  try {
    decoder = new TextDecoder(encoding, { fatal: false });
  } catch {
    decoder = new TextDecoder("utf-8", { fatal: false });
  }
  let text = decoder.decode(bytes);
  text = text.replace(/^\uFEFF/, "");
  return { text, encoding };
}

function parseSrt(text: string): SubtitleCue[] {
  const cues: SubtitleCue[] = [];
  const blocks = text.replace(/\r\n?/g, "\n").split(/\n{2,}/);
  for (const block of blocks) {
    if (cues.length >= MAX_CUES) break;
    const lines = block.split("\n").map((line) => line.replace(/\s+$/g, ""));
    const timingIndex = lines.findIndex((line) => line.includes("-->"));
    if (timingIndex < 0) continue;
    const timing = /^\s*([\d:.,]+)\s*-->\s*([\d:.,]+)/.exec(lines[timingIndex]);
    if (!timing) continue;
    const start = parseTimecode(timing[1]);
    const end = parseTimecode(timing[2]);
    if (start === null || end === null || end <= start) continue;
    const body = cleanCueText(lines.slice(timingIndex + 1).join("\n"));
    if (body) cues.push({ start, end, text: body });
  }
  return cues.sort((a, b) => a.start - b.start);
}

function parseVtt(text: string): SubtitleCue[] {
  const cues: SubtitleCue[] = [];
  const normalized = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const blocks = normalized.split(/\n{2,}/);
  for (const block of blocks) {
    if (cues.length >= MAX_CUES) break;
    const lines = block.split("\n");
    if (lines[0]?.trim().startsWith("WEBVTT")) {
      const timingIndex = lines.findIndex((line) => line.includes("-->"));
      if (timingIndex < 0) continue;
      const timing = /^\s*([\d:.]+)\s*-->\s*([\d:.]+)/.exec(lines[timingIndex]);
      if (!timing) continue;
      const start = parseTimecode(timing[1]);
      const end = parseTimecode(timing[2]);
      if (start === null || end === null || end <= start) continue;
      const body = cleanCueText(lines.slice(timingIndex + 1).join("\n"));
      if (body) cues.push({ start, end, text: body });
      continue;
    }
    if (/^(NOTE|STYLE|REGION)\b/.test(lines[0]?.trim() || "")) continue;
    const timingIndex = lines.findIndex((line) => line.includes("-->"));
    if (timingIndex < 0) continue;
    const timing = /^\s*([\d:.]+)\s*-->\s*([\d:.]+)/.exec(lines[timingIndex]);
    if (!timing) continue;
    const start = parseTimecode(timing[1]);
    const end = parseTimecode(timing[2]);
    if (start === null || end === null || end <= start) continue;
    const body = cleanCueText(lines.slice(timingIndex + 1).join("\n"));
    if (body) cues.push({ start, end, text: body });
  }
  return cues.sort((a, b) => a.start - b.start);
}

function parseAss(text: string): SubtitleCue[] {
  const cues: SubtitleCue[] = [];
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  let inEvents = false;
  let columns: string[] = [];
  for (const line of lines) {
    if (cues.length >= MAX_CUES) break;
    const trimmed = line.trim();
    if (/^\[/.test(trimmed)) {
      inEvents = /^\[Events\]$/i.test(trimmed);
      continue;
    }
    if (!inEvents) continue;
    if (/^Format:/i.test(trimmed)) {
      columns = trimmed
        .slice(trimmed.indexOf(":") + 1)
        .split(",")
        .map((column) => column.trim().toLowerCase());
      continue;
    }
    if (!/^Dialogue:/i.test(trimmed)) continue;
    const body = trimmed.slice(trimmed.indexOf(":") + 1).trimStart();
    const fields = body.split(",");
    const expected = columns.length || 10;
    if (fields.length < expected) continue;
    const tail = fields.slice(expected - 1).join(",");
    fields.length = expected - 1;
    fields.push(tail);
    const startIndex = columns.indexOf("start");
    const endIndex = columns.indexOf("end");
    const textIndex = columns.indexOf("text");
    const start = parseTimecode(fields[startIndex >= 0 ? startIndex : 1]);
    const end = parseTimecode(fields[endIndex >= 0 ? endIndex : 2]);
    const rawText = fields[textIndex >= 0 ? textIndex : 9] || "";
    if (start === null || end === null || end <= start) continue;
    const cleaned = cleanCueText(rawText.replace(ASS_OVERRIDE, ""));
    if (cleaned) cues.push({ start, end, text: cleaned });
  }
  return cues.sort((a, b) => a.start - b.start);
}

export function parseSubtitles(
  input: string | Uint8Array,
  options: { format?: "srt" | "vtt" | "ass" | "ssa"; encoding?: string } = {},
): SubtitleCue[] {
  const text =
    typeof input === "string"
      ? input.replace(/^\uFEFF/, "")
      : decodeSubtitleBytes(input, options.encoding).text;
  const normalized = text.replace(/\r\n?/g, "\n");
  const format =
    options.format ||
    (/^\s*WEBVTT/.test(normalized)
      ? "vtt"
      : /\[Script Info\]|^Dialogue:/im.test(normalized)
        ? "ass"
        : "srt");
  if (format === "vtt") return parseVtt(normalized);
  if (format === "ass" || format === "ssa") return parseAss(normalized);
  return parseSrt(normalized);
}

export function createCueIndex(input: SubtitleCue[]): CueIndex {
  const cues = input
    .map((cue) => ({ ...cue }))
    .sort((a, b) => a.start - b.start || a.end - b.end);
  const prefixMaxEnd = new Array<number>(cues.length);
  let maxEnd = -Infinity;
  for (let i = 0; i < cues.length; i++) {
    maxEnd = Math.max(maxEnd, cues[i].end);
    prefixMaxEnd[i] = maxEnd;
  }
  return {
    cues,
    activeAt(time: number) {
      let low = 0;
      let high = cues.length - 1;
      let startAt = -1;
      while (low <= high) {
        const mid = (low + high) >>> 1;
        if (cues[mid].start <= time) {
          startAt = mid;
          low = mid + 1;
        } else high = mid - 1;
      }
      if (startAt < 0) return [];
      const active: SubtitleCue[] = [];
      for (let i = startAt; i >= 0; i--) {
        if (prefixMaxEnd[i] <= time) break;
        if (cues[i].end > time) active.push(cues[i]);
      }
      return active.reverse();
    },
  };
}

export function shiftCues(cues: SubtitleCue[], offsetSeconds: number): SubtitleCue[] {
  const offset = Number.isFinite(offsetSeconds) ? offsetSeconds : 0;
  return cues
    .map((cue) => ({
      ...cue,
      start: Math.max(0, cue.start + offset),
      end: Math.max(0, cue.end + offset),
    }))
    .filter((cue) => cue.end > cue.start);
}

export function rebaseCues(cues: SubtitleCue[], baseOffsetSeconds: number): SubtitleCue[] {
  return shiftCues(cues, -baseOffsetSeconds);
}

export function toVtt(cues: SubtitleCue[]): string {
  const body = cues
    .map(
      (cue) =>
        `${formatTimecode(cue.start, false)} --> ${formatTimecode(cue.end, false)}\n${cue.text}`,
    )
    .join("\n\n");
  return `WEBVTT\n\n${body}${body ? "\n" : ""}`;
}

function cueText(index: CueIndex, time: number): string {
  return index
    .activeAt(time)
    .map((cue) => cue.text)
    .join("\n");
}

export function activeText(
  cues: SubtitleCue[] | CueIndex,
  time: number,
): string {
  if (!Array.isArray(cues))
    return cueText(cues, time);
  return cues
    .filter((cue) => cue.start <= time && cue.end > time)
    .map((cue) => cue.text)
    .join("\n");
}

export function dualSubtitleText(
  primary: SubtitleCue[] | CueIndex,
  secondary: SubtitleCue[] | CueIndex,
  time: number,
): string {
  return [activeText(primary, time), activeText(secondary, time)]
    .filter(Boolean)
    .join("\n");
}

/** Convert an addon subtitle (SRT/VTT bytes) into a safe WebVTT blob string. */
export function subtitleToVtt(
  input: string | Uint8Array,
  encoding?: string,
): string {
  const cues = parseSubtitles(input, { encoding });
  return toVtt(cues);
}
