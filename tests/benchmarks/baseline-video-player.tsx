// Frozen pre-Apex component (52c187be0092005a469aaaa96938b4f77ecf84d4).
// Benchmark-only: esbuild replaces the Store import; production never imports this.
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
} from "lucide-react";
import { useApp } from "../core/Store";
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
interface NativeAudioTrack {
  label: string;
  language: string;
  enabled: boolean;
}
interface NativeAudioTracks extends EventTarget {
  readonly length: number;
  [index: number]: NativeAudioTrack;
}
type AudioVideo = HTMLVideoElement & { audioTracks?: NativeAudioTracks };
export function VideoPlayer({
  source,
  subtitle,
  resume,
  resumeSeconds,
  onPosition,
  onProgress,
  onError,
  videoRef,
}: {
  source: string;
  subtitle: string;
  resume: number;
  resumeSeconds?: number;
  onPosition?: (seconds: number, duration: number) => void;
  onProgress: (ratio: number) => void;
  onError: (error: string) => void;
  videoRef: React.RefObject<HTMLVideoElement | null>;
}) {
  const app = useApp(),
    box = useRef<HTMLDivElement>(null),
    lastSave = useRef(-1);
  const [playing, setPlaying] = useState(false),
    [time, setTime] = useState(0),
    [duration, setDuration] = useState(0),
    [buffering, setBuffering] = useState(true),
    [muted, setMuted] = useState(false),
    [speed, setSpeed] = useState(app.prefs.videoSpeed),
    [player, setPlayer] = useState(app.prefs.player),
    [externalError, setExternalError] = useState("");
  const hlsRef = useRef<import("hls.js").default | null>(null),
    cueTimes = useRef(
      new WeakMap<TextTrackCue, { start: number; end: number }>(),
    );
  const [audio, setAudio] = useState<{ id: number; name: string }[]>([]),
    [audioId, setAudioId] = useState(-1);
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
  const hlsSource = /\.m3u8(?:\?|$)/i.test(source);
  useEffect(() => {
    let disposed = false;
    let hls: import("hls.js").default | undefined;
    let removeNative = () => {};
    const attachNative = (video: AudioVideo) => {
      const read = () => {
        const tracks = video.audioTracks;
        if (tracks) {
          setAudio(
            Array.from({ length: tracks.length }, (_, i) => ({
              id: i,
              name: tracks[i].label || tracks[i].language || "Track " + (i + 1),
            })),
          );
          setAudioId(
            Array.from({ length: tracks.length }, (_, i) => i).find(
              (i) => tracks[i].enabled,
            ) ?? -1,
          );
        }
      };
      video.addEventListener("loadedmetadata", read);
      video.audioTracks?.addEventListener("addtrack", read);
      video.audioTracks?.addEventListener("change", read);
      removeNative = () => {
        video.removeEventListener("loadedmetadata", read);
        video.audioTracks?.removeEventListener("addtrack", read);
        video.audioTracks?.removeEventListener("change", read);
      };
      video.src = source;
    };
    async function attach() {
      const video = videoRef.current;
      if (!video || !hlsSource) return;
      if (
        video.canPlayType("application/vnd.apple.mpegurl") &&
        "audioTracks" in video
      ) {
        attachNative(video as AudioVideo);
        return;
      }
      try {
        const Hls = (await import("hls.js")).default;
        if (disposed) return;
        if (
          !Hls.isSupported() &&
          video.canPlayType("application/vnd.apple.mpegurl")
        ) {
          attachNative(video as AudioVideo);
          return;
        }
        if (!Hls.isSupported())
          throw new Error(
            "HLS is unavailable in this browser. Choose a native player.",
          );
        hls = new Hls({
          maxBufferLength: 30,
          maxMaxBufferLength: 60,
          backBufferLength: 30,
          enableWorker: true,
          lowLatencyMode: true,
        });
        hlsRef.current = hls;
        hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, () => {
          setAudio(
            hls!.audioTracks.map((t, i) => ({
              id: i,
              name: t.name || t.lang || "Track " + (i + 1),
            })),
          );
          setAudioId(hls!.audioTrack);
        });
        hls.attachMedia(video);
        hls.loadSource(source);
        hls.on(Hls.Events.ERROR, (_event, data) => {
          if (data.fatal && !disposed)
            onError("The stream could not load. Try another source or player.");
        });
      } catch (e) {
        if (!disposed) onError((e as Error).message);
      }
    }
    attach();
    return () => {
      disposed = true;
      removeNative();
      hls?.destroy();
      hlsRef.current = null;
      const v = videoRef.current;
      if (v) {
        if (v.duration > 0) {
          onProgress(v.currentTime / v.duration);
          onPosition?.(v.currentTime, v.duration);
        }
        v.pause();
        v.removeAttribute("src");
        v.load();
      }
    };
  }, [source]);
  const toggle = () => {
    const v = videoRef.current;
    if (v) v.paused ? v.play().catch((e) => onError(e.message)) : v.pause();
  };
  const seek = (seconds: number) => {
    const v = videoRef.current;
    if (v && Number.isFinite(v.duration))
      v.currentTime = Math.max(
        0,
        Math.min(v.duration, v.currentTime + seconds),
      );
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
  const full = () => {
    const action = document.fullscreenElement
      ? document.exitFullscreen()
      : box.current?.requestFullscreen();
    action?.catch(() => onError("Fullscreen is unavailable here."));
  };
  return (
    <div
      className="mochi-player"
      ref={box}
      tabIndex={0}
      aria-label="Mochi video player"
      onKeyDown={(e) => {
        if ((e.target as HTMLElement).matches("input,select,button")) return;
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
          src={hlsSource ? undefined : source}
          className="video-reader"
          onClick={player === "mochi" ? toggle : undefined}
          onLoadedMetadata={(e) => {
            const v = e.currentTarget;
            setDuration(v.duration);
            v.volume = app.prefs.videoVolume;
            v.playbackRate = app.prefs.videoSpeed;
            if (resumeSeconds !== undefined && Number.isFinite(v.duration))
              v.currentTime = Math.max(
                0,
                Math.min(v.duration - 0.01, resumeSeconds),
              );
            else if (resume > 0 && resume < 1 && Number.isFinite(v.duration))
              v.currentTime = resume * v.duration;
            setBuffering(false);
          }}
          onWaiting={() => setBuffering(true)}
          onCanPlay={() => setBuffering(false)}
          onPlaying={() => {
            setPlaying(true);
            setBuffering(false);
          }}
          onPause={() => {
            setPlaying(false);
            const v = videoRef.current;
            if (v && v.duration > 0) {
              onProgress(v.currentTime / v.duration);
              onPosition?.(v.currentTime, v.duration);
            }
          }}
          onVolumeChange={(e) => {
            setMuted(e.currentTarget.muted);
            app.setPrefs({ videoVolume: e.currentTarget.volume });
          }}
          onEnded={() => onProgress(1)}
          onTimeUpdate={(e) => {
            const v = e.currentTarget;
            setTime(v.currentTime);
            const seconds = Math.floor(v.currentTime);
            if (v.duration > 0 && Math.abs(seconds - lastSave.current) >= 5) {
              lastSave.current = seconds;
              onProgress(v.currentTime / v.duration);
              onPosition?.(v.currentTime, v.duration);
            }
          }}
          onError={() =>
            onError(
              "This codec or stream is unavailable in your browser. Try mpv, VLC or another source.",
            )
          }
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
            <span className="mochi-orbit">✿</span>Preparing your next escape…
          </div>
        )}
      </div>
      <div className="player-track-settings">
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
                const n = Number(e.target.value);
                if (hlsRef.current) hlsRef.current.audioTrack = n;
                else {
                  const tracks = (videoRef.current as AudioVideo | null)
                    ?.audioTracks;
                  if (tracks)
                    for (let i = 0; i < tracks.length; i++)
                      tracks[i].enabled = i === n;
                }
                setAudioId(n);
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
            Audio selection appears for streams with multiple HLS tracks.
          </span>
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
            value={time}
            onChange={(e) => {
              if (videoRef.current)
                videoRef.current.currentTime = Number(e.target.value);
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
              defaultValue="1"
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
              onClick={() =>
                videoRef.current
                  ?.requestPictureInPicture?.()
                  .catch(() =>
                    onError("Picture in picture is unavailable here."),
                  )
              }
            >
              <PictureInPicture2 size={18} />
            </button>
            <button aria-label="Fullscreen video" onClick={full}>
              <Maximize size={18} />
            </button>
          </div>
        </div>
      )}
      <div className="player-preferences">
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
        <span>Space: play · ← / →: seek · M: mute · F: fullscreen</span>
      </div>
      {externalError && (
        <p role="alert" className="error-box">
          {externalError}
        </p>
      )}
    </div>
  );
}
