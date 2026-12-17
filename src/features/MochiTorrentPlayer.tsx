import { useEffect, useRef, useState } from "react";
import { api } from "../providers";
import { Mascot } from "../components/Mascot";
import type { BrowserTorrent } from "./BrowserTorrentPlayer";
import { useApp } from "../core/Store";

type MediaSession = {
  id: string;
  token: string;
  state: "metadata" | "choose-file" | "probing" | "ready" | "error";
  message: string;
  source?: string;
  hlsSource?: string;
  files: { index: number; name: string; size: number }[];
  audio: { index: number; name: string; language: string }[];
  audioIndex?: number;
};
export function MochiTorrentPlayer({
  torrent,
  onReady,
  onClose,
}: {
  torrent: BrowserTorrent;
  onReady: (source: string) => void;
  onClose: () => void;
}) {
  const app = useApp(),
    quality = app.prefs.videoQuality || "auto",
    forceHls = ["data-saver", "720p", "1080p"].includes(quality);
  const qualityRef = useRef(quality);
  qualityRef.current = quality;
  const [session, setSession] = useState<MediaSession | null>(null),
    [error, setError] = useState(""),
    [retry, setRetry] = useState(0),
    [busy, setBusy] = useState(false);
  const current = useRef<MediaSession | null>(null),
    onReadyRef = useRef(onReady);
  const generation = useRef(0),
    preferHls = useRef(false),
    acceptSession = useRef<((session: MediaSession) => void) | undefined>(
      undefined,
    );
  onReadyRef.current = onReady;
  const operation = (
    operation: string,
    extra: Record<string, unknown> = {},
    signal?: AbortSignal,
  ) =>
    api<MediaSession>("/playback-service/session", {
      method: "POST",
      signal,
      body: JSON.stringify({
        operation,
        id: current.current?.id,
        token: current.current?.token,
        ...extra,
      }),
    });
  useEffect(() => {
    let stopped = false,
      timer: ReturnType<typeof setTimeout> | undefined;
    const hex = (bytes: number) =>
      Array.from(crypto.getRandomValues(new Uint8Array(bytes)))
        .map((byte) => byte.toString(16).padStart(2, "0"))
        .join("");
    const lease = { id: hex(24), token: hex(32) };
    let released = false;
    const controller = new AbortController();
    setSession(null);
    setError("");
    current.current = null;
    generation.current++;
    preferHls.current = false;
    onReadyRef.current("");
    const release = () => {
      if (released) return;
      released = true;
      void api("/playback-service/session", {
        method: "POST",
        keepalive: true,
        body: JSON.stringify({
          operation: "delete",
          id: lease.id,
          token: lease.token,
        }),
      }).catch(() => {});
    };
    const pagehide = () => {
      stopped = true;
      clearTimeout(timer);
      controller.abort();
      release();
    };
    const pageshow = () => {
      if (released) setRetry((value) => value + 1);
    };
    window.addEventListener("pagehide", pagehide);
    window.addEventListener("pageshow", pageshow);
    const accept = (next: MediaSession) => {
      if (stopped) return;
      current.current = next;
      clearTimeout(timer);
      setSession(next);
      if (next.state === "error") {
        setError(
          next.message ||
            "This torrent could not be prepared. Choose another stream or retry.",
        );
        return;
      }
      if (next.state === "ready" && next.source) {
        const source = new URL(
          preferHls.current ? next.hlsSource || next.source : next.source,
        );
        if (source.pathname.endsWith(".m3u8")) {
          if (qualityRef.current === "data-saver")
            source.searchParams.set("maxHeight", "360");
          else source.searchParams.delete("maxHeight");
        }
        onReadyRef.current(source.href);
      }
      timer = setTimeout(
        () => {
          const expected = generation.current;
          void operation(
            "status",
            { wait: true, state: current.current?.state },
            controller.signal,
          )
            .then((next) => {
              if (stopped) return;
              if (generation.current === expected) accept(next);
              else if (current.current) accept(current.current);
            })
            .catch((e) => {
              if (!stopped && generation.current === expected)
                setError(e.message);
              else if (!stopped && current.current) accept(current.current);
            });
        },
        next.state === "ready" || next.state === "choose-file" ? 60000 : 0,
      );
    };
    acceptSession.current = accept;
    // The predetermined lease lets cleanup cancel creation even before its response arrives.
    const video = document.createElement("video"),
      supportedCodecs = Object.entries({
        "mp4-h264-aac": 'video/mp4; codecs="avc1.4d401f, mp4a.40.2"',
        "mp4-hevc-aac": 'video/mp4; codecs="hvc1.1.6.L93.B0, mp4a.40.2"',
        "mp4-av1-aac": 'video/mp4; codecs="av01.0.08M.08, mp4a.40.2"',
        "webm-vp9-opus": 'video/webm; codecs="vp9, opus"',
        "webm-vp8-opus": 'video/webm; codecs="vp8, opus"',
      })
        .filter(([, mime]) => !!video.canPlayType(mime))
        .map(([codec]) => codec);
    void api<MediaSession>("/playback-service/session", {
      method: "POST",
      body: JSON.stringify({
        operation: "create",
        infoHash: torrent.infoHash,
        fileIdx: torrent.fileIdx,
        filename: torrent.filename,
        supportedCodecs,
        forceHls,
        ...lease,
      }),
    })
      .then((next) => {
        if (stopped) release();
        else accept(next);
      })
      .catch((e) => {
        if (!stopped) setError(e.message);
      });
    return () => {
      stopped = true;
      generation.current++;
      current.current = null;
      if (acceptSession.current === accept) acceptSession.current = undefined;
      clearTimeout(timer);
      controller.abort();
      window.removeEventListener("pagehide", pagehide);
      window.removeEventListener("pageshow", pageshow);
      release();
    };
  }, [torrent.infoHash, torrent.fileIdx, torrent.filename, retry]);
  const change = async (action: string, value: Record<string, unknown>) => {
    const expected = ++generation.current,
      owner = current.current;
    setBusy(true);
    setError("");
    try {
      const next = await operation(action, value);
      if (generation.current === expected && current.current?.id === owner?.id)
        acceptSession.current?.(next);
    } catch (e) {
      if (generation.current === expected) setError((e as Error).message);
    } finally {
      if (generation.current === expected) setBusy(false);
    }
  };
  useEffect(() => {
    if (current.current?.state === "ready") {
      if (forceHls) preferHls.current = true;
      acceptSession.current?.(current.current);
    }
  }, [forceHls, quality, session?.state]);
  return (
    <section className="mochi-service-player" aria-label="Mochi media service">
      <div className="browser-torrent-heading">
        <div>
          <strong>Mochi media · your cinema</strong>
          <p>{torrent.name}</p>
        </div>
        <button className="button" onClick={onClose}>
          Change stream
        </button>
      </div>
      {!error &&
        (!session ||
          session.state === "metadata" ||
          session.state === "probing") && (
          <div className="source-loading" role="status">
            <div className="mascot-loading" aria-hidden="true">
              <Mascot />
              <span className="mascot-loading-spark">✦</span>
            </div>
            <p>
              {session?.state === "probing"
                ? "Checking codecs and preparing playback…"
                : "Finding torrent metadata and peers…"}
            </p>
            <p className="small-note">
              Only requested video data is retrieved. You can change streams at
              any time.
            </p>
          </div>
        )}
      {session?.state === "choose-file" && (
        <div className="stream-list">
          <p>
            Select the intended video. Mochi will keep the original torrent file
            index.
          </p>
          {session.files.map((file) => (
            <button
              className="button"
              key={file.index}
              disabled={busy}
              onClick={() => void change("select", { fileIdx: file.index })}
            >
              {file.name}
            </button>
          ))}
        </div>
      )}
      {session?.state === "ready" && (
        <div className="row">
          {session.audio.length > 1 && (
            <label className="field-label">
              Source audio
              <select
                aria-label="Mochi service audio"
                disabled={busy}
                value={session.audioIndex}
                onChange={(event) =>
                  void change("audio", {
                    audioIndex: Number(event.target.value),
                  })
                }
              >
                {session.audio.map((track) => (
                  <option key={track.index} value={track.index}>
                    {track.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {session.source !== session.hlsSource && (
            <button
              className="button"
              onClick={() => {
                preferHls.current = true;
                acceptSession.current?.(session);
              }}
            >
              Use compatibility stream
            </button>
          )}
          <p className="small-note">
            Browser-supported MP4/WebM plays directly. Compatibility HLS is
            currently available up to 720p.
          </p>
        </div>
      )}
      {error && (
        <div className="error-box" role="alert">
          <p>{error}</p>
          <button
            className="button"
            onClick={() => setRetry((value) => value + 1)}
          >
            Retry Mochi service
          </button>
        </div>
      )}
    </section>
  );
}
