import { useEffect, useRef, useState } from "react";
export interface DesktopMediaInfo {
  url: string;
  duration: number;
  offset: number;
  audio: { id: number; name: string; language: string; codec?: string }[];
  audioId: number;
  videoCodec: string;
  converted: boolean;
  mime: string;
  target?: number;
  chapters?: { start: number; end: number; title: string }[];
  subtitles?: {
    id: number;
    codec: string;
    language: string;
    title: string;
    forced: boolean;
    default: boolean;
  }[];
}
export interface TorrentStats {
  peers?: number;
  seeders?: number;
  pieces?: number;
  residentBytes?: number;
  cacheCapacity?: number;
  receivedBytes?: number;
  downBps?: number;
  upBps?: number;
  pieceCount?: number;
  pieceLength?: number;
  headTailReady?: boolean;
  bitmap?: number[];
}
/** Source ownership stays here; late IPC completions cannot replace a new title. */
export function useDesktopMedia(
  source: string,
  resumeSeconds = 0,
  preferredLanguage = "",
) {
  const enabled =
    !!window.mochiDesktop?.prepareMedia &&
    new URL(source, location.href).origin === location.origin &&
    new URL(source, location.href).pathname === "/api/native-torrent/stream";
  const [info, setInfo] = useState<DesktopMediaInfo | null>(null);
  const [loading, setLoading] = useState(enabled);
  const [elapsed, setElapsed] = useState(0);
  const [stats, setStats] = useState<TorrentStats | null>(null);
  const [error, setError] = useState("");
  const request = useRef(0);
  const ready = useRef(!enabled);
  const selected = useRef<number | undefined>(undefined);
  const target = useRef(resumeSeconds);
  const pending = useRef<{ seconds: number; audioId?: number } | null>(null);
  async function prepare(seconds: number, audioId = selected.current) {
    if (
      pending.current?.seconds === seconds &&
      pending.current?.audioId === audioId
    )
      return;
    pending.current = { seconds, audioId };
    const version = ++request.current;
    const started = performance.now();
    target.current = seconds;
    ready.current = false;
    setLoading(true);
    setError("");
    try {
      const next = await window.mochiDesktop!.prepareMedia!({
        url: source,
        seconds,
        audioId,
        preferredLanguage,
      });
      if (version !== request.current) return;
      selected.current = next.audioId >= 0 ? next.audioId : undefined;
      setInfo({ ...next, target: Math.max(0, seconds - next.offset) });
      ready.current = true;
    } catch (e) {
      if (version === request.current)
        setError(e instanceof Error ? e.message : "Could not prepare audio.");
    } finally {
      if (version === request.current) {
        pending.current = null;
        setElapsed(Math.round(performance.now() - started));
        setLoading(false);
      }
    }
  }
  useEffect(() => {
    if (!enabled || !window.mochiDesktop?.torrentStats) {
      setStats(null);
      return;
    }
    let alive = true;
    const read = () => {
      void window.mochiDesktop
        ?.torrentStats?.()
        .then((value) => {
          if (alive) setStats(value);
        })
        .catch(() => {});
    };
    read();
    const timer = window.setInterval(read, 1500);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [enabled, source]);
  useEffect(() => {
    setInfo(null);
    selected.current = undefined;
    if (enabled) void prepare(resumeSeconds);
    else {
      ready.current = true;
      setLoading(false);
      setError("");
    }
    return () => {
      request.current++;
      pending.current = null;
      ready.current = false;
      if (enabled) void window.mochiDesktop?.stopMedia?.();
    };
  }, [source]);
  return {
    enabled,
    info,
    loading,
    error,
    elapsed,
    stats,
    ready,
    source: enabled ? (!loading && !error ? info?.url || "" : "") : source,
    requestedTime: target.current,
    prepare,
    retry: () => prepare(target.current),
  };
}
