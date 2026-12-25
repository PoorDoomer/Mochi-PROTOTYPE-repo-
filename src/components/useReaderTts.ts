import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "../core/Store";
import { translator } from "../core/i18n";
import {
  DEFAULT_TTS_SETTINGS,
  loadTtsSettings,
  pickTtsVoice,
  saveTtsSettings,
  splitTtsChunks,
  ttsAvailable,
  ttsVoices,
  type TtsSettings,
  type TtsVoiceLike,
} from "../core/reader/tts";

export type ReaderTtsState = "idle" | "playing" | "paused" | "error";

export interface SpeakOptions {
  /** BCP-47 language used to choose a matching voice. */
  lang?: string;
  /** Called after the final chunk finishes (before auto-advance). */
  onDone?: () => void;
  /** Offset of the current chunk in the source text, for highlighting. */
  onBoundary?: (charIndex: number) => void;
  /** Called when a new chunk starts, with its offset in the source text. */
  onChunk?: (offset: number) => void;
}

export interface ReaderTts {
  supported: boolean;
  voices: TtsVoiceLike[];
  settings: TtsSettings;
  state: ReaderTtsState;
  error: string;
  /** Start speaking text from the beginning, or toggle play/pause. */
  toggle: (text: string, options?: SpeakOptions) => void;
  speak: (text: string, options?: SpeakOptions) => void;
  pause: () => void;
  resume: () => void;
  stop: () => void;
  update: (patch: Partial<TtsSettings>) => void;
  refreshVoices: () => void;
}

/**
 * Shared speechSynthesis controller: voice selection, rate, chunked utterances,
 * optional page/chapter auto-advance, and graceful unsupported fallback.
 */
export function useReaderTts(options: {
  lang?: string;
  autoAdvance?: () => void;
  onStateChange?: (state: ReaderTtsState) => void;
} = {}): ReaderTts {
  const app = useApp();
  const t = useMemo(
    () => translator(app.prefs.language),
    [app.prefs.language],
  );
  const appLanguageRef = useRef(app.prefs.language);
  appLanguageRef.current = app.prefs.language;
  const supported = ttsAvailable();
  const [settings, setSettings] = useState<TtsSettings>(() => loadTtsSettings());
  const [voices, setVoices] = useState<TtsVoiceLike[]>(() =>
    supported
      ? ttsVoices(window.speechSynthesis, appLanguageRef.current)
      : [],
  );
  const [state, setState] = useState<ReaderTtsState>("idle");
  const [error, setError] = useState("");
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const langRef = useRef(options.lang);
  langRef.current = options.lang;
  const langOverrideRef = useRef<string | undefined>(undefined);
  const autoAdvanceRef = useRef(options.autoAdvance);
  autoAdvanceRef.current = options.autoAdvance;
  const stateChangeRef = useRef(options.onStateChange);
  stateChangeRef.current = options.onStateChange;
  const sessionRef = useRef(0);
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const chunksRef = useRef<
    { text: string; offset: number; onDone?: () => void; onBoundary?: (n: number) => void; onChunk?: (n: number) => void }[]
  >([]);
  const indexRef = useRef(0);
  const cancelledRef = useRef(false);
  const setTtsState = useCallback((next: ReaderTtsState) => {
    setState(next);
    stateChangeRef.current?.(next);
  }, []);

  const refreshVoices = useCallback(() => {
    if (!supported) return;
    try {
      setVoices(ttsVoices(window.speechSynthesis, appLanguageRef.current));
    } catch {
      setVoices([]);
    }
  }, [supported]);

  useEffect(() => {
    if (!supported) {
      setState("idle");
      return;
    }
    const synth = window.speechSynthesis;
    refreshVoices();
    const onVoices = () => refreshVoices();
    try {
      synth.addEventListener?.("voiceschanged", onVoices);
    } catch {}
    return () => {
      sessionRef.current++;
      cancelledRef.current = true;
      utteranceRef.current = null;
      try {
        synth.cancel();
      } catch {}
      try {
        synth.removeEventListener?.("voiceschanged", onVoices);
      } catch {}
    };
  }, [supported, refreshVoices]);

  const stop = useCallback(() => {
    sessionRef.current++;
    cancelledRef.current = true;
    utteranceRef.current = null;
    chunksRef.current = [];
    indexRef.current = 0;
    try {
      if (supported) window.speechSynthesis.cancel();
    } catch {}
    setError("");
    setTtsState("idle");
  }, [supported, setTtsState]);

  const speakChunk = useCallback(
    (session: number) => {
      if (session !== sessionRef.current || !supported) return;
      const chunk = chunksRef.current[indexRef.current];
      if (!chunk) return;
      const synth = window.speechSynthesis;
      try {
        synth.cancel();
      } catch {}
      const utterance = new SpeechSynthesisUtterance(chunk.text);
      const current = settingsRef.current;
      const lang = langOverrideRef.current || langRef.current || "en";
      const voice = pickTtsVoice(voices, current.voiceURI, lang);
      if (voice) {
        try {
          const match = (
            synth.getVoices?.() || []
          ).find(
            (item) =>
              item.voiceURI === voice.voiceURI || item.name === voice.name,
          );
          if (match) utterance.voice = match;
        } catch {}
        utterance.lang = voice.lang || lang;
      } else {
        utterance.lang = lang;
      }
      utterance.rate = current.rate;
      utterance.pitch = current.pitch;
      utterance.onboundary = (event) => {
        if (session !== sessionRef.current) return;
        chunk.onBoundary?.(chunk.offset + (event.charIndex || 0));
      };
      utterance.onend = () => {
        if (session !== sessionRef.current || utteranceRef.current !== utterance)
          return;
        utteranceRef.current = null;
        const finish = indexRef.current >= chunksRef.current.length - 1;
        if (!finish) {
          indexRef.current++;
          const next = chunksRef.current[indexRef.current];
          next?.onChunk?.(next.offset);
          speakChunk(session);
          return;
        }
        const last = chunksRef.current[indexRef.current];
        chunksRef.current = [];
        indexRef.current = 0;
        setTtsState("idle");
        last?.onDone?.();
        if (settingsRef.current.autoAdvance && !cancelledRef.current)
          autoAdvanceRef.current?.();
      };
      utterance.onerror = (event) => {
        if (session !== sessionRef.current || utteranceRef.current !== utterance)
          return;
        const reason = String((event as SpeechSynthesisErrorEvent).error || "");
        if (reason === "interrupted" || reason === "canceled") return;
        utteranceRef.current = null;
        chunksRef.current = [];
        indexRef.current = 0;
        setError(
          t("Voice unavailable. Check your device’s speech settings."),
        );
        setTtsState("error");
      };
      utteranceRef.current = utterance;
      try {
        synth.speak(utterance);
      } catch {
        utteranceRef.current = null;
        setError(
          t("Voice unavailable. Check your device’s speech settings."),
        );
        setTtsState("error");
      }
    },
    [supported, voices, setTtsState, t],
  );

  const speak = useCallback(
    (text: string, options: SpeakOptions = {}) => {
      if (!supported) {
        setError(t("Read aloud isn’t supported in this browser."));
        setTtsState("error");
        return;
      }
      const chunks = splitTtsChunks(text);
      if (!chunks.length) {
        stop();
        return;
      }
      sessionRef.current++;
      const session = sessionRef.current;
      cancelledRef.current = false;
      setError("");
      langOverrideRef.current = options.lang;
      // Offsets inside chunking are approximate once whitespace is collapsed;
      // track boundaries relative to the normalized text for highlighting.
      const normalized = String(text || "")
        .replace(/\s+/g, " ")
        .trim();
      let cursor = 0;
      const queue = chunks.map((chunk, index) => {
        let offset = cursor;
        const found = normalized.indexOf(chunk, cursor);
        if (found >= 0) {
          offset = found;
          cursor = found + chunk.length;
        } else {
          cursor += chunk.length;
        }
        const last = index === chunks.length - 1;
        return {
          text: chunk,
          offset,
          onBoundary: options.onBoundary,
          onChunk: options.onChunk,
          onDone: last ? options.onDone : undefined,
        };
      });
      chunksRef.current = queue;
      indexRef.current = 0;
      setTtsState("playing");
      queue[0]?.onChunk?.(queue[0].offset);
      speakChunk(session);
    },
    [supported, stop, setTtsState, speakChunk, t],
  );

  const toggle = useCallback(
    (text: string, options: SpeakOptions = {}) => {
      if (!supported) {
        setError(t("Read aloud isn’t supported in this browser."));
        setTtsState("error");
        return;
      }
      if (state === "playing") {
        try {
          window.speechSynthesis.pause();
        } catch {}
        setTtsState("paused");
        return;
      }
      if (state === "paused") {
        try {
          window.speechSynthesis.resume();
        } catch {}
        setTtsState("playing");
        return;
      }
      speak(text, options);
    },
    [state, supported, speak, setTtsState, t],
  );

  const pause = useCallback(() => {
    if (!supported || state !== "playing") return;
    try {
      window.speechSynthesis.pause();
    } catch {}
    setTtsState("paused");
  }, [supported, state, setTtsState]);

  const resume = useCallback(() => {
    if (!supported || state !== "paused") return;
    try {
      window.speechSynthesis.resume();
    } catch {}
    setTtsState("playing");
  }, [supported, state, setTtsState]);

  const update = useCallback((patch: Partial<TtsSettings>) => {
    setSettings((previous) => {
      const next = saveTtsSettings({
        ...previous,
        ...patch,
      });
      return next;
    });
  }, []);

  return {
    supported,
    voices,
    settings: settings || DEFAULT_TTS_SETTINGS,
    state,
    error,
    toggle,
    speak,
    pause,
    resume,
    stop,
    update,
    refreshVoices,
  };
}
