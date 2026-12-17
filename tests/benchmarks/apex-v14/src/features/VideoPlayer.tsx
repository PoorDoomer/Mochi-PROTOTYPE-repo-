import { useEffect, useRef, useState } from "react";
import {
  Play,
  Pause,
  Volume2,
  VolumeX,
  Maximize,
  PictureInPicture2,
  RotateCcw,
  RotateCw,
  ExternalLink,
  Activity,
  RefreshCw,
} from "lucide-react";
import { useApp } from "../core/Store";
import { PlaybackSession, emptyPlayback } from "./PlaybackSession";
import type { PlaybackQuality, PlaybackMetrics } from "../core/playback";
export interface NativeBridge {
  platform: string;
  playExternal: (options: {
    player: "mpv" | "vlc";
    url?: string;
    data?: Uint8Array;
    extension?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  streamTorrent?: (hash: string) => Promise<{
    base: string;
    token: string;
    files: { index: number; name: string; size: number }[];
  }>;
  stopTorrent?: () => Promise<void>;
  openTorrent: (hash: string) => Promise<void>;
}
declare global {
  interface Window {
    mochiDesktop?: NativeBridge;
  }
}
const clock = (s: number) =>
  Number.isFinite(s)
    ? Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2, "0")
    : "0:00";
export function VideoPlayer({
  source,
  subtitle,
  resume,
  resumeSeconds,
  resumeDuration,
  onPosition,
  onProgress,
  onError,
  videoRef,
}: {
  source: string;
  subtitle: string;
  resume: number;
  resumeSeconds?: number;
  resumeDuration?: number;
  onPosition?: (seconds: number, duration: number) => void;
  onProgress: (ratio: number) => void;
  onError: (error: string) => void;
  videoRef: React.RefObject<HTMLVideoElement | null>;
}) {
  const app = useApp();
  const box = useRef<HTMLDivElement>(null);
  const session = useRef<PlaybackSession | null>(null);
  const destroyed = useRef<Promise<void>>(Promise.resolve());
  const [playback, setPlayback] = useState(emptyPlayback);
  const [muted, setMuted] = useState(false),
    [volume, setVolume] = useState(app.prefs.videoVolume);
  const [speed, setSpeed] = useState(app.prefs.videoSpeed),
    [player, setPlayer] = useState(app.prefs.player);
  const [retryVersion, setRetryVersion] = useState(0);
  const [externalError, setExternalError] = useState("");
  const [diagnostics, setDiagnostics] = useState(false),
    [metrics, setMetrics] = useState<PlaybackMetrics | null>(null);
  const [controlsVisible, setControlsVisible] = useState(true);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const cueTimes = useRef(
    new WeakMap<TextTrackCue, { start: number; end: number }>(),
  );
  const quality = app.prefs.videoQuality || "auto";
  const playing = playback.phase === "playing",
    time = playback.time,
    duration = playback.duration;
  const buffering = ["loading", "buffering", "recovering", "seeking"].includes(
    playback.phase,
  );
  const audio = playback.audio,
    audioId = playback.audioId;
  function adjustCues() {
    const v = videoRef.current;
    if (!v) return;
    for (const t of Array.from(v.textTracks)) {
      if (!t.cues) continue;
      for (const c of Array.from(t.cues)) {
        let original = cueTimes.current.get(c);
        if (!original) {
          original = { start: c.startTime, end: c.endTime };
          cueTimes.current.set(c, original);
        }
        c.startTime = Math.max(0, original.start + app.prefs.subtitleOffset);
        c.endTime = Math.max(
          c.startTime + 0.01,
          original.end + app.prefs.subtitleOffset,
        );
      }
    }
  }
  useEffect(() => adjustCues(), [app.prefs.subtitleOffset, subtitle]);
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    setPlayback(emptyPlayback());
    setExternalError("");
    let instance: PlaybackSession | null = null;
    let cancelled = false;
    void destroyed.current
      .catch(() => {})
      .then(() => {
        if (cancelled) return;
        instance = new PlaybackSession(video, source, {
          quality,
          resumeSeconds,
          resumeDuration,
          resumeRatio: resume,
          onState: (state) => {
            setPlayback(state);
            if (state.phase === "playing") setExternalError("");
          },
          onPosition: (seconds, total) => {
            onPosition?.(seconds, total);
            onProgress(seconds / total);
          },
          onError,
        });
        session.current = instance;
        void instance.start();
      });
    return () => {
      cancelled = true;
      if (session.current === instance) session.current = null;
      if (instance) destroyed.current = instance.dispose();
    };
  }, [source, retryVersion]);
  useEffect(() => session.current?.applyQuality(quality), [quality]);
  useEffect(() => {
    if (!diagnostics) return;
    const update = () =>
      setMetrics(
        session.current?.metrics.snapshot(session.current.video) || null,
      );
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [diagnostics, source]);
  const showControls = () => {
    setControlsVisible(true);
    clearTimeout(hideTimer.current);
    if (playing)
      hideTimer.current = setTimeout(() => {
        const active = document.activeElement;
        if (
          active instanceof HTMLElement &&
          active.matches(":focus-visible") &&
          active.closest(
            ".player-controls,.player-preferences,.player-track-settings",
          )
        )
          return;
        setControlsVisible(false);
      }, 2800);
  };
  useEffect(() => {
    showControls();
    return () => clearTimeout(hideTimer.current);
  }, [playing]);
  const toggle = () => {
    const current = session.current;
    if (current)
      current.video.paused
        ? current.play().catch((error) => {
            if (session.current !== current || error?.name === "AbortError")
              return;
            setExternalError(
              "Press Play to allow playback, or choose another stream.",
            );
          })
        : current.pause();
  };
  const seek = (seconds: number) => {
    if (session.current)
      session.current.seek(session.current.video.currentTime + seconds);
  };
  async function external() {
    setExternalError("");
    const bridge = window.mochiDesktop;
    if (!bridge) {
      setExternalError(
        "Install Mochi Desktop to launch mpv or VLC. You can also copy this stream URL into your preferred player.",
      );
      return;
    }
    if (player !== "mpv" && player !== "vlc") return;
    videoRef.current?.pause();
    const result = source.startsWith("blob:")
      ? await bridge.playExternal({
          player,
          data: new Uint8Array(await (await fetch(source)).arrayBuffer()),
          extension: "mp4",
        })
      : await bridge.playExternal({ player, url: source });
    if (!result.ok)
      setExternalError(
        result.error || "Install the selected player and try again.",
      );
  }
  const full = async () => {
    showControls();
    const v = videoRef.current as
      (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (document.fullscreenEnabled && box.current?.requestFullscreen)
        await box.current.requestFullscreen();
      else if (v?.webkitEnterFullscreen) v.webkitEnterFullscreen();
      else setExternalError("Fullscreen is unavailable in this browser.");
    } catch {
      setExternalError(
        "Fullscreen could not open. Playback is still available.",
      );
    }
  };
  const pip = () => {
    const v = videoRef.current as
      | (HTMLVideoElement & {
          webkitSetPresentationMode?: (mode: string) => void;
        })
      | null;
    if (document.pictureInPictureElement)
      void document
        .exitPictureInPicture()
        .catch(() => setExternalError("Picture in picture could not close."));
    else if (document.pictureInPictureEnabled && v?.requestPictureInPicture)
      void v
        .requestPictureInPicture()
        .catch(() =>
          setExternalError("Picture in picture is unavailable for this media."),
        );
    else if (v?.webkitSetPresentationMode)
      v.webkitSetPresentationMode("picture-in-picture");
  };
  return (
    <div
      className={
        "mochi-player " +
        (controlsVisible ? "controls-visible" : "controls-hidden")
      }
      onPointerMove={showControls}
      onFocusCapture={showControls}
      ref={box}
      tabIndex={0}
      role="group"
      aria-label="Mochi video player"
      onKeyDown={(e) => {
        if (
          (e.target as HTMLElement).matches("input,select,button") ||
          e.altKey ||
          e.ctrlKey ||
          e.metaKey
        )
          return;
        showControls();
        if ([" ", "k", "ArrowLeft", "ArrowRight", "m", "f"].includes(e.key))
          e.preventDefault();
        if (e.key === " " || e.key === "k") toggle();
        if (e.key === "ArrowLeft") seek(-10);
        if (e.key === "ArrowRight") seek(10);
        if (e.key === "f") full();
        if (e.key === "m" && videoRef.current)
          videoRef.current.muted = !videoRef.current.muted;
      }}
    >
      <div className="player-stage">
        <video
          ref={videoRef}
          playsInline
          preload="metadata"
          controls={player === "native"}
          className="video-reader"
          onClick={player === "mochi" ? toggle : undefined}
          onLoadedMetadata={(e) => {
            e.currentTarget.volume = app.prefs.videoVolume;
            e.currentTarget.playbackRate = app.prefs.videoSpeed;
            e.currentTarget.preservesPitch = true;
          }}
          onVolumeChange={(e) => {
            setMuted(e.currentTarget.muted);
            setVolume(e.currentTarget.volume);
            app.setPrefs({ videoVolume: e.currentTarget.volume });
          }}
          onEnded={() => onProgress(1)}
        >
          {subtitle && (
            <track
              key={subtitle}
              default
              kind="subtitles"
              label="Addon subtitles"
              srcLang="en"
              src={subtitle}
              onLoad={adjustCues}
            />
          )}
        </video>
        {buffering && (
          <div className="player-loading" role="status">
            <span className="mochi-orbit" aria-hidden="true">
              ✿
            </span>
            {playback.phase === "recovering"
              ? playback.message
              : playback.phase === "seeking"
                ? "Finding your frame…"
                : playback.phase === "buffering"
                  ? "Buffering…"
                  : "Preparing playback…"}
          </div>
        )}
      </div>
      {player === "mochi" && (
        <div className="player-controls">
          <input
            className="player-seek"
            aria-label="Video position"
            type="range"
            min="0"
            max={Number.isFinite(duration) && duration > 0 ? duration : 1}
            step="0.1"
            value={Math.min(
              time || 0,
              Number.isFinite(duration) && duration > 0 ? duration : 1,
            )}
            disabled={!Number.isFinite(duration) || duration <= 0}
            onChange={(e) => {
              session.current?.seek(Number(e.target.value));
            }}
          />
          <div className="player-control-row">
            <button
              aria-label={playing ? "Pause video" : "Play video"}
              onClick={toggle}
            >
              {playing ? <Pause size={19} /> : <Play size={19} />}
            </button>
            <button aria-label="Rewind 10 seconds" onClick={() => seek(-10)}>
              <RotateCcw size={18} />
            </button>
            <button aria-label="Forward 10 seconds" onClick={() => seek(10)}>
              <RotateCw size={18} />
            </button>
            <span className="player-time">
              {clock(time)} / {clock(duration)}
            </span>
            <button
              aria-label={muted ? "Unmute video" : "Mute video"}
              onClick={() => {
                if (videoRef.current)
                  videoRef.current.muted = !videoRef.current.muted;
              }}
            >
              {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
            </button>
            <input
              aria-label="Video volume"
              className="player-volume"
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={volume}
              onChange={(e) => {
                if (videoRef.current)
                  videoRef.current.volume = Number(e.target.value);
              }}
            />
            <select
              aria-label="Playback speed"
              value={speed}
              onChange={(e) => {
                const speed = Number(e.target.value);
                setSpeed(speed);
                app.setPrefs({ videoSpeed: speed });
                if (videoRef.current) videoRef.current.playbackRate = speed;
              }}
            >
              {[0.5, 0.75, 1, 1.25, 1.5, 2].map((s) => (
                <option value={s} key={s}>
                  {s}×
                </option>
              ))}
            </select>
            <button
              aria-label="Picture in picture"
              onClick={pip}
              disabled={
                !(
                  document.pictureInPictureEnabled ||
                  (videoRef.current &&
                    "webkitSetPresentationMode" in videoRef.current)
                )
              }
              title="Picture in picture depends on browser support"
            >
              <PictureInPicture2 size={18} />
            </button>
            <button aria-label="Fullscreen video" onClick={full}>
              <Maximize size={18} />
            </button>
          </div>
        </div>
      )}
      <details
        className="player-track-settings"
        open={audio.length > 1 || !!subtitle}
      >
        <summary>Audio &amp; subtitles</summary>
        <label>
          Subtitle timing (seconds)
          <input
            aria-label="Subtitle timing offset"
            type="number"
            min="-60"
            max="60"
            step="0.1"
            value={app.prefs.subtitleOffset}
            onChange={(e) =>
              app.setPrefs({
                subtitleOffset: Math.max(
                  -60,
                  Math.min(60, Number(e.target.value)),
                ),
              })
            }
          />
        </label>
        {audio.length > 0 ? (
          <label>
            Audio
            <select
              aria-label="Audio track"
              value={audioId}
              onChange={(e) => {
                session.current?.selectAudio(Number(e.target.value));
              }}
            >
              {audio.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <span>
            Audio selection appears when the stream and browser expose alternate
            tracks.
          </span>
        )}
      </details>
      <div className="player-preferences">
        <label>
          Quality limit
          <select
            aria-label="Video quality limit"
            value={quality}
            disabled={
              playback.phase === "error" ||
              !["hls.js", "Shaka DASH"].includes(playback.engine)
            }
            onChange={(e) =>
              app.setPrefs({ videoQuality: e.target.value as PlaybackQuality })
            }
          >
            <option value="auto">Auto · fit this device</option>
            <option value="data-saver">Save data · up to 360p</option>
            <option value="stable">Smoothness · larger buffer</option>
            <option value="720p">Up to 720p</option>
            <option value="1080p">Up to 1080p</option>
          </select>
        </label>
        <label>
          Watch with{" "}
          <select
            aria-label="Video player"
            value={player}
            onChange={(e) => {
              const p = e.target.value as typeof player;
              setPlayer(p);
              app.setPrefs({ player: p });
            }}
          >
            <option value="mochi">Mochi Player</option>
            <option value="native">Browser controls</option>
            <option value="mpv">mpv · desktop</option>
            <option value="vlc">VLC · desktop</option>
          </select>
        </label>
        {(player === "mpv" || player === "vlc") && (
          <button
            className="button small"
            onClick={() => external().catch((e) => setExternalError(e.message))}
          >
            <ExternalLink size={14} />
            Open {player}
          </button>
        )}
        <button
          className="button small"
          aria-label="Playback diagnostics"
          aria-expanded={diagnostics}
          onClick={() => setDiagnostics(!diagnostics)}
        >
          <Activity size={14} /> Playback health
        </button>
        <span>Space: play · ← / →: seek · M: mute · F: fullscreen</span>
      </div>
      {playback.phase === "error" && (
        <div className="player-error" role="alert">
          <p>{playback.message}</p>
          <button
            className="button"
            onClick={() => {
              setExternalError("");
              setRetryVersion((v) => v + 1);
            }}
          >
            <RefreshCw size={14} /> Retry playback
          </button>
        </div>
      )}
      {diagnostics && (
        <section
          className="player-diagnostics"
          aria-label="Playback diagnostics panel"
        >
          <h3>Playback health · {playback.engine}</h3>
          <dl>
            <dt>State</dt>
            <dd>{playback.phase}</dd>
            <dt>Picture</dt>
            <dd>{playback.resolution || "Waiting for media"}</dd>
            <dt>Buffer ahead</dt>
            <dd>{playback.buffered.toFixed(1)} seconds</dd>
            <dt>Estimated bandwidth</dt>
            <dd>
              {playback.bandwidth
                ? (playback.bandwidth / 1e6).toFixed(2) + " Mbps"
                : "Managed by the browser"}
            </dd>
            <dt>First presented frame</dt>
            <dd>
              {metrics?.startupMs === null || !metrics
                ? "Not measured yet"
                : Math.round(metrics.startupMs) + " ms"}
            </dd>
            <dt>Last seek</dt>
            <dd>
              {metrics?.lastSeekMs == null
                ? "Not measured yet"
                : Math.round(metrics.lastSeekMs) + " ms"}
            </dd>
            <dt>Rebuffers</dt>
            <dd>
              {metrics?.rebufferCount || 0} ·{" "}
              {((metrics?.rebufferMs || 0) / 1000).toFixed(2)} seconds
            </dd>
            <dt>Dropped frames</dt>
            <dd>
              {metrics?.droppedFrames == null
                ? "Unavailable"
                : metrics.droppedFrames + " / " + metrics.totalFrames}
            </dd>
          </dl>
          <p>
            Local measurements. Startup, seeking, pauses and hidden tabs are
            excluded from rebuffer counts. Frame drops can also occur during
            seeks. Decoder hardware and total memory are not exposed here.
          </p>
          <button
            className="button small"
            onClick={() => {
              const report = session.current?.metrics.snapshot(
                session.current.video,
              );
              if (!report) return;
              const url = URL.createObjectURL(
                new Blob([JSON.stringify(report, null, 2)], {
                  type: "application/json",
                }),
              );
              const a = document.createElement("a");
              a.href = url;
              a.download = "mochi-playback-health.json";
              a.click();
              setTimeout(() => URL.revokeObjectURL(url), 1000);
            }}
          >
            Export private diagnostics
          </button>
          <p className="small-note">
            The report contains no source URLs, service keys, media titles or
            filenames.
          </p>
        </section>
      )}
      {externalError && (
        <p role="alert" className="error-box">
          {externalError}
        </p>
      )}
    </div>
  );
}
