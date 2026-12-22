import { useEffect, useRef, useState } from "react";
import type { CSSProperties, RefObject } from "react";
import type { SubtitleStyle } from "../core/player/subtitle-style";

/**
 * GPU-friendly custom subtitle overlay. Reads the active hidden TextTrack cues
 * and renders them as DOM text so Mochi owns font size, colors, outline and
 * placement consistently across Chromium, Firefox and WebKit.
 */
export function SubtitleOverlay({
  videoRef,
  style,
  activeKey,
}: {
  videoRef: RefObject<HTMLVideoElement | null>;
  style: SubtitleStyle;
  activeKey: string;
}) {
  const [text, setText] = useState("");
  const lastText = useRef("");
  useEffect(() => {
    let raf = 0;
    const read = () => {
      const video = videoRef.current;
      if (!video) {
        if (lastText.current) {
          lastText.current = "";
          setText("");
        }
        return;
      }
      let combined = "";
      for (const track of Array.from(video.textTracks)) {
        if (track.mode !== "hidden") continue;
        const cues = track.activeCues;
        if (!cues) continue;
        for (let index = 0; index < cues.length; index++) {
          const cue = cues[index] as VTTCue;
          const value = String(cue.text || "")
            .replace(/<[^>]+>/g, "")
            .replace(/\s+/g, " ")
            .trim();
          if (value) combined += (combined ? "\n" : "") + value;
        }
      }
      if (combined !== lastText.current) {
        lastText.current = combined;
        setText(combined);
      }
    };
    const video = videoRef.current;
    const events = ["timeupdate", "seeked", "loadedmetadata", "pause", "play"];
    events.forEach((event) => video?.addEventListener(event, read));
    const trackEvents = () => read();
    video?.textTracks?.addEventListener?.("change", trackEvents);
    video?.textTracks?.addEventListener?.("addtrack", trackEvents);
    read();
    const loop = () => {
      read();
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      events.forEach((event) => video?.removeEventListener(event, read));
      video?.textTracks?.removeEventListener?.("change", trackEvents);
      video?.textTracks?.removeEventListener?.("addtrack", trackEvents);
    };
  }, [videoRef, activeKey]);

  if (!text) return null;
  const styleVars = {
    "--sub-size": String(style.size),
    "--sub-color": style.color,
    "--sub-outline": style.outline,
    "--sub-bg": style.background,
    bottom: `${style.position}%`,
  } as CSSProperties;
  return (
    <div
      className="player-subtitle-overlay"
      aria-live="off"
      aria-atomic="true"
      style={styleVars}
    >
      {text}
    </div>
  );
}
