import { useEffect, useRef, useState } from "react";
import { Search, Headphones, Pause, Play, Square } from "lucide-react";
import { pageForOffset } from "../core/textPages";
import { TTS_RATES } from "../core/reader/tts";
import { useReaderTts } from "../components/useReaderTts";

export function BookTools({
  text,
  starts,
  page,
  jump,
}: {
  text: string;
  starts: number[];
  page: number;
  jump: (page: number) => void;
}) {
  const [term, setTerm] = useState(""),
    [hits, setHits] = useState<number[]>([]),
    [index, setIndex] = useState(-1);
  const pageRef = useRef(page);
  pageRef.current = page;
  const startsRef = useRef(starts);
  startsRef.current = starts;
  const textRef = useRef(text);
  textRef.current = text;
  const autoNextRef = useRef<number | null>(null);
  const pageText = (target: number) =>
    text.slice(starts[target] ?? 0, starts[target + 1]);
  const tts = useReaderTts({
    autoAdvance: () => {
      const next = pageRef.current + 1;
      if (next < startsRef.current.length) {
        autoNextRef.current = next;
        jump(next);
      }
    },
  });
  const ttsStateRef = useRef(tts.state);
  ttsStateRef.current = tts.state;
  const speakRef = useRef(tts.speak);
  speakRef.current = tts.speak;
  const stopRef = useRef(tts.stop);
  stopRef.current = tts.stop;
  function stop() {
    autoNextRef.current = null;
    stopRef.current();
  }
  // Page/text changes stop manual playback, but auto-advance continues
  // seamlessly into the next page once React renders it.
  useEffect(() => {
    if (autoNextRef.current === page) {
      autoNextRef.current = null;
      const excerpt = pageText(page).trim();
      if (excerpt) speakRef.current(excerpt);
      return;
    }
    if (ttsStateRef.current === "playing" || ttsStateRef.current === "paused")
      stopRef.current();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, text]);
  function listen() {
    const excerpt = pageText(page).trim();
    if (!excerpt) return;
    tts.toggle(excerpt);
  }
  function search() {
    const q = term.trim();
    if (!q) return;
    // Find literal offsets in the original text. Case folding the whole book can change its length.
    const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "giu");
    const pages: number[] = [];
    let hit: RegExpExecArray | null;
    while ((hit = re.exec(text)) !== null) {
      const p = pageForOffset(starts, hit.index!);
      if (pages.at(-1) !== p) pages.push(p);
      re.lastIndex = starts[p + 1] ?? text.length;
    }
    setHits(pages);
    setIndex(0);
    if (pages.length) jump(pages[0]);
  }
  const active = tts.state === "playing" || tts.state === "paused";
  return (
    <div className="book-tools">
      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          search();
        }}
      >
        <input
          type="search"
          maxLength={120}
          placeholder="Find in this book"
          aria-label="Find in this book"
          value={term}
          onChange={(e) => {
            setTerm(e.target.value);
            setIndex(-1);
          }}
        />
        <button
          className="button"
          aria-label="Find passage"
          disabled={!term.trim()}
        >
          <Search size={18} />
        </button>
      </form>
      {index >= 0 && (
        <span role="status">
          {hits.length
            ? `Page ${hits[index] + 1} · ${index + 1} of ${hits.length} matching pages`
            : "No matching pages"}
        </span>
      )}
      {index >= 0 && hits.length > 1 && (
        <button
          className="button"
          onClick={() => {
            const next = (index + 1) % hits.length;
            setIndex(next);
            jump(hits[next]);
          }}
        >
          Next match
        </button>
      )}
      {tts.supported ? (
        <div className="tts-controls" role="group" aria-label="Read aloud controls">
          <button className="button" onClick={listen}>
            {active ? (
              tts.state === "paused" ? (
                <>
                  <Play size={16} />
                  Resume
                </>
              ) : (
                <>
                  <Pause size={16} />
                  Pause
                </>
              )
            ) : (
              <>
                <Headphones size={16} />
                Read page aloud
              </>
            )}
          </button>
          {active && (
            <button
              className="button"
              aria-label="Stop reading aloud"
              onClick={stop}
            >
              <Square size={16} />
            </button>
          )}
          <label className="tts-field">
            <span>Voice</span>
            <select
              aria-label="Reading voice"
              value={tts.settings.voiceURI}
              onChange={(e) => tts.update({ voiceURI: e.target.value })}
            >
              <option value="">Device default</option>
              {tts.voices.map((voice) => (
                <option key={voice.voiceURI} value={voice.voiceURI}>
                  {voice.name}
                  {voice.lang ? " · " + voice.lang : ""}
                </option>
              ))}
            </select>
          </label>
          <label className="tts-field">
            <span>Speed</span>
            <select
              aria-label="Reading speed"
              value={tts.settings.rate}
              onChange={(e) => tts.update({ rate: Number(e.target.value) })}
            >
              {TTS_RATES.map((rate) => (
                <option key={rate} value={rate}>
                  {rate}×
                </option>
              ))}
            </select>
          </label>
          <label className="tts-auto">
            <input
              type="checkbox"
              aria-label="Auto-advance pages"
              checked={tts.settings.autoAdvance}
              onChange={(e) => tts.update({ autoAdvance: e.target.checked })}
            />
            <span>Auto-advance pages</span>
          </label>
        </div>
      ) : (
        <span className="tts-unsupported" role="status">
          Read aloud isn’t supported in this browser.
        </span>
      )}
      {tts.error && (
        <span role="alert" className="tts-error">
          {tts.error}
        </span>
      )}
    </div>
  );
}
