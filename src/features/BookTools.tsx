import { useEffect, useRef, useState } from "react";
import { Search, Headphones, Pause, Play, Square } from "lucide-react";
import { pageForOffset } from "../core/textPages";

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
  const [speech, setSpeech] = useState<"idle" | "playing" | "paused" | "error">(
    "idle",
  );
  const utterance = useRef<SpeechSynthesisUtterance | null>(null);
  function stop() {
    if (utterance.current) {
      utterance.current = null;
      window.speechSynthesis.cancel();
    }
    setSpeech("idle");
  }
  useEffect(() => stop, [page, text]);
  function listen() {
    const synth = window.speechSynthesis;
    if (speech === "paused") {
      synth.resume();
      setSpeech("playing");
      return;
    }
    if (speech === "playing") {
      synth.pause();
      setSpeech("paused");
      return;
    }
    const u = new SpeechSynthesisUtterance(
      text.slice(starts[page], starts[page + 1]),
    );
    utterance.current = u;
    u.onend = () => {
      if (utterance.current === u) stop();
    };
    u.onerror = () => {
      if (utterance.current === u) {
        utterance.current = null;
        setSpeech("error");
      }
    };
    setSpeech("playing");
    synth.speak(u);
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
  const active = speech === "playing" || speech === "paused";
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
      {"speechSynthesis" in window &&
        typeof SpeechSynthesisUtterance !== "undefined" && (
          <>
            <button className="button" onClick={listen}>
              {active ? (
                speech === "paused" ? (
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
            {speech === "error" && (
              <span role="alert">
                Voice unavailable. Check your device’s speech settings.
              </span>
            )}
          </>
        )}
    </div>
  );
}
