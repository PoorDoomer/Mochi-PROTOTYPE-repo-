import { useEffect, useRef } from "react";
import { useApp } from "./Store";
import { setNativeKeepScreenOn } from "./nativeImmersive";
import type { Media } from "./types";

/**
 * Keep the screen awake while a reader is mounted. Uses the web Screen Wake
 * Lock API where available and the Android native plugin elsewhere (including
 * WebView builds without the wake lock API). Re-acquires after tab switches.
 */
export function useKeepScreenOn(active = true) {
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    let sentinel: {
      release?: () => Promise<void> | void;
      addEventListener?: (name: string, listener: () => void) => void;
    } | null = null;
    const request = async () => {
      if (cancelled) return;
      if (typeof document !== "undefined" && document.hidden) return;
      try {
        const wakeLock = (
          navigator as Navigator & {
            wakeLock?: {
              request?: (type: "screen") => Promise<typeof sentinel>;
            };
          }
        ).wakeLock;
        if (!wakeLock?.request) return;
        const next = await wakeLock.request("screen");
        if (cancelled) {
          try {
            void next?.release?.();
          } catch {}
          return;
        }
        sentinel = next;
        next?.addEventListener?.("release", () => {
          if (sentinel === next) sentinel = null;
        });
      } catch {
        // Unsupported, denied, or insecure context: native handles Android and
        // the OS screen timeout remains the graceful fallback elsewhere.
      }
    };
    void setNativeKeepScreenOn(true);
    void request();
    const onVisibility = () => {
      if (!document.hidden && !sentinel) void request();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisibility);
      try {
        void sentinel?.release?.();
      } catch {}
      sentinel = null;
      void setNativeKeepScreenOn(false);
    };
  }, [active]);
}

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
