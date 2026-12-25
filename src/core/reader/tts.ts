/**
 * Pure read-aloud helpers: persisted voice/rate/auto-advance settings, voice
 * selection and sentence-aware chunking so browsers do not cut off long
 * utterances. Browser wiring lives in `components/useReaderTts.ts`.
 */
import { translator } from "../i18n.ts";

export interface TtsSettings {
  voiceURI: string;
  rate: number;
  pitch: number;
  autoAdvance: boolean;
}

export interface TtsVoiceLike {
  voiceURI?: string;
  name?: string;
  lang?: string;
  localService?: boolean;
}

export const TTS_STORAGE_KEY = "mochi.tts.settings";
export const MIN_TTS_RATE = 0.5;
export const MAX_TTS_RATE = 2.5;
export const TTS_RATES = [0.75, 1, 1.25, 1.5, 1.75, 2] as const;
export const DEFAULT_TTS_SETTINGS: TtsSettings = {
  voiceURI: "",
  rate: 1,
  pitch: 1,
  autoAdvance: false,
};

function clampRate(value: unknown): number {
  const number = Number(value);
  if (!Number.isFinite(number)) return DEFAULT_TTS_SETTINGS.rate;
  return Math.max(
    MIN_TTS_RATE,
    Math.min(MAX_TTS_RATE, Math.round(number * 100) / 100),
  );
}

function clampPitch(value: unknown): number {
  const number = Number(value);
  if (!Number.isFinite(number)) return DEFAULT_TTS_SETTINGS.pitch;
  return Math.max(0, Math.min(2, Math.round(number * 100) / 100));
}

export function normalizeTtsSettings(raw: unknown): TtsSettings {
  const data =
    raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return {
    voiceURI:
      typeof data.voiceURI === "string" ? data.voiceURI.slice(0, 300) : "",
    rate: clampRate(data.rate),
    pitch: clampPitch(data.pitch),
    autoAdvance: data.autoAdvance === true,
  };
}

type StorageLike = Pick<Storage, "getItem"> &
  Partial<Pick<Storage, "setItem">>;

export function loadTtsSettings(storage?: StorageLike | null): TtsSettings {
  const target =
    storage ?? (typeof localStorage !== "undefined" ? localStorage : null);
  if (!target) return { ...DEFAULT_TTS_SETTINGS };
  try {
    return normalizeTtsSettings(
      JSON.parse(target.getItem(TTS_STORAGE_KEY) || "null"),
    );
  } catch {
    return { ...DEFAULT_TTS_SETTINGS };
  }
}

export function saveTtsSettings(
  settings: Partial<TtsSettings>,
  storage?: StorageLike | null,
): TtsSettings {
  const next = normalizeTtsSettings(settings);
  const target =
    storage ?? (typeof localStorage !== "undefined" ? localStorage : null);
  try {
    target?.setItem?.(TTS_STORAGE_KEY, JSON.stringify(next));
  } catch {}
  return next;
}

/** Graceful capability probe for speech synthesis (web/WebView). */
export function ttsAvailable(
  scope: { speechSynthesis?: unknown; SpeechSynthesisUtterance?: unknown } | null | undefined = typeof window !== "undefined"
    ? (window as unknown as {
        speechSynthesis?: unknown;
        SpeechSynthesisUtterance?: unknown;
      })
    : undefined,
): boolean {
  return Boolean(
    scope &&
      scope.speechSynthesis &&
      typeof (scope.speechSynthesis as { speak?: unknown }).speak ===
        "function" &&
      (typeof scope.SpeechSynthesisUtterance !== "undefined" ||
        typeof SpeechSynthesisUtterance !== "undefined"),
  );
}

export function ttsVoices(
  synth: { getVoices?: () => TtsVoiceLike[] } | null | undefined,
  language?: string,
): TtsVoiceLike[] {
  const t = translator(language ?? "en");
  try {
    const list = synth?.getVoices?.() || [];
    return Array.from(list)
      .filter((voice) => voice && (voice.voiceURI || voice.name))
      .map((voice) => ({
        voiceURI: String(voice.voiceURI || voice.name || ""),
        name: String(voice.name || voice.voiceURI || t("Voice")),
        lang: String(voice.lang || ""),
        localService: Boolean(voice.localService),
      }))
      .sort((a, b) => {
        const aLocal = a.localService ? 0 : 1;
        const bLocal = b.localService ? 0 : 1;
        return aLocal - bLocal || a.name.localeCompare(b.name);
      });
  } catch {
    return [];
  }
}

/** Pick the saved voice when still present, else the best language match. */
export function pickTtsVoice<T extends TtsVoiceLike>(
  voices: T[],
  voiceURI: string | undefined,
  lang?: string,
): T | undefined {
  if (!voices.length) return undefined;
  if (voiceURI) {
    const saved = voices.find(
      (voice) => voice.voiceURI === voiceURI || voice.name === voiceURI,
    );
    if (saved) return saved;
  }
  const desired = String(lang || "en").toLowerCase();
  const exact = voices.find(
    (voice) => String(voice.lang || "").toLowerCase() === desired,
  );
  if (exact) return exact;
  const prefix = desired.split("-")[0];
  const sameLanguage = voices.find((voice) =>
    String(voice.lang || "").toLowerCase().startsWith(prefix),
  );
  if (sameLanguage) return sameLanguage;
  const local = voices.find((voice) => voice.localService);
  return local || voices[0];
}

/**
 * Split long text into utterance-sized chunks at sentence, then word, then
 * hard boundaries. Browsers occasionally stop speaking after ~15 seconds, so
 * bounded chunks also make pause/resume and highlighting reliable.
 */
export function splitTtsChunks(text: string, maxLength = 220): string[] {
  const cleaned = String(text || "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return [];
  const limit = Math.max(40, Math.floor(maxLength || 220));
  if (cleaned.length <= limit) return [cleaned];
  const chunks: string[] = [];
  let remaining = cleaned;
  while (remaining.length > limit) {
    const window = remaining.slice(0, limit + 1);
    let cut = -1;
    // Prefer sentence boundaries, then clause punctuation, then whitespace.
    const sentence = /[.!?…]["')\]]?\s+/g;
    let match: RegExpExecArray | null;
    while ((match = sentence.exec(window)) !== null) {
      if (match.index + match[0].length <= limit)
        cut = Math.max(cut, match.index + match[0].length);
    }
    if (cut < limit * 0.35) {
      const clause = /[,;:]\s+/g;
      cut = -1;
      while ((match = clause.exec(window)) !== null) {
        if (match.index + match[0].length <= limit)
          cut = Math.max(cut, match.index + match[0].length);
      }
    }
    if (cut < limit * 0.35) {
      const space = window.lastIndexOf(" ");
      cut = space > 0 ? space + 1 : limit;
    }
    const piece = remaining.slice(0, cut).trim();
    if (piece) chunks.push(piece);
    remaining = remaining.slice(cut).trimStart();
  }
  if (remaining.trim()) chunks.push(remaining.trim());
  return chunks;
}

/** Map a chunk start offset back to the original text length consumed. */
export function nextTtsRate(current: number, delta: number): number {
  return clampRate((Number(current) || 1) + delta);
}
