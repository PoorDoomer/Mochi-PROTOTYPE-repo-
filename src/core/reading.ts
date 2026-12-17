import { useEffect, useRef } from "react";
import { useApp } from "./Store";
import type { Media } from "./types";
export function useReadingSession(media?: Media) {
  const app = useApp(),
    write = useRef(app.setWorkspace);
  write.current = app.setWorkspace;
  useEffect(() => {
    if (!media) return;
    const id = crypto.randomUUID(),
      startedAt = new Date().toISOString();
    let last = performance.now(),
      seconds = 0,
      visible = !document.hidden;
    const flush = () => {
      const now = performance.now();
      if (visible) seconds += (now - last) / 1000;
      last = now;
      if (seconds < 1) return;
      write.current((w) => ({
        ...w,
        history: [
          ...w.history.filter((s) => s.id !== id),
          {
            id,
            mediaId: media.id,
            title: media.title,
            kind: media.kind,
            seconds: Math.floor(seconds),
            startedAt,
          },
        ].slice(-2000),
      }));
    };
    const visibility = () => {
      flush();
      visible = !document.hidden;
    };
    document.addEventListener("visibilitychange", visibility);
    const timer = setInterval(flush, 30000);
    return () => {
      flush();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [media?.id]);
}
