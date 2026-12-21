import { copyPlaybackReport, playbackFailureCode } from "../core/playbackReport";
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
  Headphones,
  Captions,
  Settings2,
} from "lucide-react";
import { languageName } from "./trackLabels";
import { PlayerOptions } from "./PlayerOptions";
import { useDesktopMedia } from "./useDesktopMedia";
import { MediaLoadingScreen } from "../components/MediaLoadingScreen";
import type { ArtworkMedia } from "../core/artwork";
import { useApp } from "../core/Store";
import { PlaybackSession, emptyPlayback } from "./PlaybackSession";
import type { PlaybackQuality, PlaybackMetrics } from "../core/playback";
import {
  encodeBase64Chunk,
  newSubtitleSyncRequestId,
  subscribeSubtitleSyncProgress,
  type SubtitleSyncProgress,
  type SubtitleSyncResult,
} from "../core/desktopBridge";
export type { NativeBridge } from "../core/desktopBridge";
const activateSubtitle = (element: HTMLTrackElement | null) => {
  if (element) element.track.mode = "showing";
};
const clock = (seconds: number) => {
  if (!Number.isFinite(seconds)) return "0:00";
  const s = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(s / 3600);
  return (
    (hours
      ? hours + ":" + String(Math.floor(s / 60) % 60).padStart(2, "0")
      : String(Math.floor(s / 60))) +
    ":" +
    String(s % 60).padStart(2, "0")
  );
};
export function VideoPlayer({
  media,
  source: originalSource,
  subtitle,
  subtitleTracks = [],
  selectedSubtitle = "",
  onSubtitle,
  subtitleScan = "idle",
  retrySubtitleScan,
  subtitleLoading = false,
  subtitleError = "",
  resume,
  resumeSeconds,
  resumeDuration,
  onPosition,
  onProgress,
  onError,
  videoRef,
  timeline,
  adaptiveService = false,
}: {
  media?: Partial<ArtworkMedia> | null;
  source: string;
  subtitle: string;
  subtitleTracks?: { url: string; lang?: string; label?: string }[];
  selectedSubtitle?: string;
  onSubtitle?: (url: string) => void;
  subtitleScan?: "idle" | "looking" | "failed";
  retrySubtitleScan?: () => void;
  subtitleLoading?: boolean;
  subtitleError?: string;
  resume: number;
  resumeSeconds?: number;
  resumeDuration?: number;
  onPosition?: (seconds: number, duration: number) => void;
  onProgress: (ratio: number) => void;
  onError: (error: string) => void;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  timeline?: "vod" | "live";
  adaptiveService?: boolean;
}) {
  const app = useApp();
  const native = useDesktopMedia(
    originalSource,
    resumeSeconds,
    app.prefs.videoAudioLanguage,
  );
  const source = native.source;
  const nativeRef = useRef(native);
  nativeRef.current = native;
  const [panel, setPanel] = useState<"audio" | "subtitles" | "settings" | null>(
    null,
  );
  const panelRef = useRef<HTMLElement>(null);
  const panelTrigger = useRef<HTMLButtonElement | null>(null);
  const [seekPreview, setSeekPreview] = useState<number | null>(null);
  const scrubbing = useRef(false);
  const previewRef = useRef<number | null>(null);
  const [embeddedSubtitle, setEmbeddedSubtitle] = useState(-1);
  const [embeddedTracks, setEmbeddedTracks] = useState<
    { id: number; name: string }[]
  >([]);
  const [syncedSubtitle, setSyncedSubtitle] = useState<{
    sourceKey: string;
    url: string;
    result: SubtitleSyncResult;
  } | null>(null);
  const [syncState, setSyncState] = useState<"idle" | "syncing">("idle");
  const [syncProgress, setSyncProgress] = useState<SubtitleSyncProgress | null>(
    null,
  );
  const [syncError, setSyncError] = useState("");
  const syncRequest = useRef<{
    id: string;
    uploadId?: string;
    cancelled: boolean;
  } | null>(null);
  const syncedActive =
    !!syncedSubtitle && syncedSubtitle.sourceKey === subtitle;
  const activeSubtitle = syncedActive ? syncedSubtitle.url : subtitle;
  function cancelSyncWork() {
    const current = syncRequest.current;
    if (!current) return;
    current.cancelled = true;
    syncRequest.current = null;
    void window.mochiDesktop?.cancelSubtitleSync?.(current.id);
    if (current.uploadId)
      void window.mochiDesktop?.cancelSubtitleMedia?.(current.uploadId);
  }
  function cancelSubtitleSync() {
    cancelSyncWork();
    setSyncState("idle");
    setSyncProgress(null);
    setSyncError("");
  }
  async function syncSubtitle() {
    const bridge = window.mochiDesktop;
    if (
      !bridge?.syncSubtitles ||
      !subtitle ||
      !originalSource ||
      syncState === "syncing"
    )
      return;
    cancelSyncWork();
    const requestId = newSubtitleSyncRequestId();
    const state: { id: string; uploadId?: string; cancelled: boolean } = {
      id: requestId,
      cancelled: false,
    };
    syncRequest.current = state;
    setSyncError("");
    setSyncProgress(null);
    setSyncState("syncing");
    const unsubscribe = subscribeSubtitleSyncProgress((update) => {
      if (
        update.requestId === requestId &&
        syncRequest.current?.id === requestId
      )
        setSyncProgress(update);
    });
    try {
      const response = await fetch(subtitle);
      if (!response.ok)
        throw Error("The subtitle could not be prepared for syncing.");
      const subtitleText = await response.text();
      if (state.cancelled) return;
      let options: {
        requestId: string;
        subtitleText: string;
        source?: string;
        uploadId?: string;
      } = { requestId, subtitleText };
      if (originalSource.startsWith("blob:")) {
        if (
          !bridge.beginSubtitleMedia ||
          !bridge.writeSubtitleMedia ||
          !bridge.endSubtitleMedia
        )
          throw Error("Subtitle sync is unavailable in this build.");
        const { uploadId } = await bridge.beginSubtitleMedia();
        state.uploadId = uploadId;
        const media = await fetch(originalSource);
        if (!media.ok || !media.body)
          throw Error("The local video could not be read for syncing.");
        const total = Number(media.headers.get("content-length")) || 0;
        let written = 0;
        const reader = media.body.getReader();
        const parts: Uint8Array[] = [];
        let buffered = 0;
        const flush = async () => {
          if (!buffered) return;
          const merged = new Uint8Array(buffered);
          let offset = 0;
          for (const part of parts) {
            merged.set(part, offset);
            offset += part.byteLength;
          }
          parts.length = 0;
          buffered = 0;
          await bridge.writeSubtitleMedia!(uploadId, encodeBase64Chunk(merged));
          written += merged.byteLength;
          if (total > 0) {
            setSyncProgress({
              requestId,
              stage: "preparing",
              progress: Math.min(0.4, (written / total) * 0.4),
              detail: "Preparing local video",
            });
          }
        };
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          if (state.cancelled) {
            await reader.cancel().catch(() => {});
            break;
          }
          parts.push(value);
          buffered += value.byteLength;
          if (buffered >= 4 * 1024 * 1024) await flush();
        }
        if (state.cancelled) return;
        await flush();
        if (state.cancelled) return;
        await bridge.endSubtitleMedia(uploadId);
        options = { requestId, subtitleText, uploadId };
      } else {
        options = {
          requestId,
          subtitleText,
          source: originalSource,
        };
      }
      const result = await bridge.syncSubtitles(options);
      if (state.cancelled || syncRequest.current?.id !== requestId) return;
      if (!result?.text?.trim())
        throw Error("OpenSubtitles Sync returned an empty subtitle.");
      const url = URL.createObjectURL(
        new Blob([result.text], { type: "text/vtt" }),
      );
      state.uploadId = undefined;
      setSyncedSubtitle({ sourceKey: subtitle, url, result });
      app.setPrefs({ subtitleOffset: 0 });
      setSyncProgress(null);
      setSyncState("idle");
      setSyncError("");
    } catch (error) {
      if (!state.cancelled && syncRequest.current?.id === requestId) {
        setSyncError(
          (error as Error).message || "Subtitle sync failed. Try again.",
        );
        setSyncProgress(null);
        setSyncState("idle");
      }
    } finally {
      unsubscribe();
      if (syncRequest.current === state) syncRequest.current = null;
      if (state.uploadId)
        void bridge.cancelSubtitleMedia?.(state.uploadId).catch(() => {});
    }
  }
  function revertSubtitleSync() {
    setSyncedSubtitle(null);
    setSyncError("");
  }
  useEffect(
    () => () => {
      if (syncedSubtitle?.url) URL.revokeObjectURL(syncedSubtitle.url);
    },
    [syncedSubtitle?.url],
  );
  useEffect(() => {
    setSyncError("");
    setSyncProgress(null);
    setSyncState("idle");
    setSyncedSubtitle(null);
    return () => cancelSyncWork();
  }, [subtitle]);
  function closePanel() {
    setPanel(null);
    panelTrigger.current?.focus({ preventScroll: true });
  }
  function openPanel(next: typeof panel, trigger: HTMLButtonElement) {
    panelTrigger.current = trigger;
    setPanel(panel === next ? null : next);
    setControlsVisible(true);
  }
  useEffect(() => {
    if (!panel) return;
    clearTimeout(hideTimer.current);
    panelRef.current
      ?.querySelector<HTMLButtonElement>("button")
      ?.focus({ preventScroll: true });
    // Close on click rather than pointerdown: on narrow screens the panel is
    // in normal flow, so removing it on pointerdown shifts the controls before
    // the same tap completes and makes the first control tap miss its target.
    const outside = (event: MouseEvent) => {
      const target = event.target as Node;
      // A control that swaps itself out on click is already detached when the
      // document listener runs; it was still inside the panel.
      if (!target.isConnected) return;
      if (
        !panelRef.current?.contains(target) &&
        !(target instanceof Element && target.closest("[data-player-panel]"))
      )
        setPanel(null);
    };
    document.addEventListener("click", outside);
    return () => document.removeEventListener("click", outside);
  }, [panel]);
  const box = useRef<HTMLDivElement>(null);
  const session = useRef<PlaybackSession | null>(null);
  const destroyed = useRef<Promise<void>>(Promise.resolve());
  const continuePlaying = useRef(false);
  const lastPosition = useRef<{ seconds: number; duration?: number } | null>(
    resumeSeconds !== undefined
      ? { seconds: resumeSeconds, duration: resumeDuration }
      : null,
  );
  const [rawPlayback, setPlayback] = useState(emptyPlayback);
  const [playbackSource, setPlaybackSource] = useState("");
  const playback = playbackSource === source ? rawPlayback : emptyPlayback();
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
  const qualityRef = useRef(quality);
  qualityRef.current = quality;
  const playing = playback.intendedPlaying,
    time = native.enabled
      ? native.loading || playback.phase === "loading"
        ? native.requestedTime
        : (native.info?.offset || 0) + playback.time
      : playback.time,
    duration = native.enabled ? native.info?.duration || 0 : playback.duration;
  const buffering =
    ["loading", "buffering", "recovering", "seeking"].includes(
      playback.phase,
    ) || native.loading;
  const initialWaiting = native.loading || playback.phase === "loading";
  const loadingLabel = native.loading
    ? "Preparing audio & playback…"
    : playback.phase === "recovering"
      ? playback.message
      : playback.phase === "seeking"
        ? "Finding your frame…"
        : playback.phase === "buffering"
          ? "Buffering…"
          : "Preparing playback…";
  const audio = native.enabled ? native.info?.audio || [] : playback.audio,
    audioId = native.enabled ? (native.info?.audioId ?? -1) : playback.audioId;
  const selectedAudio = audio.find((track) => track.id === audioId);
  const selectedTrack = subtitleTracks.find(
    (track) => track.url === selectedSubtitle,
  );
  const audioLabel = selectedAudio
    ? languageName(selectedAudio.language) || selectedAudio.name
    : "";
  const subtitleLabel = subtitleLoading
    ? "Loading…"
    : subtitleError
      ? "Retry"
      : syncedActive
        ? (selectedTrack
            ? languageName(selectedTrack.lang || "") || selectedTrack.label
            : "Synced") + " · Synced"
        : selectedTrack
          ? languageName(selectedTrack.lang || "") || selectedTrack.label
          : embeddedTracks.find((t) => t.id === embeddedSubtitle)?.name;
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
        const offset = app.prefs.subtitleOffset - (native.info?.offset || 0);
        const end = original.end + offset;
        // Past cues stay outside the clip timeline, so rewinding can restore
        // their original times without deleting them or stacking them at zero.
        c.startTime =
          end <= 0
            ? (native.info?.duration || 86400) + 1
            : Math.max(0, original.start + offset);
        c.endTime = Math.max(c.startTime + 0.01, end);
      }
    }
  }
  useEffect(() => {
    activateSubtitle(videoRef.current?.querySelector("track") || null);
    adjustCues();
  }, [app.prefs.subtitleOffset, activeSubtitle, native.info?.offset, source]);
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    setPlaybackSource(source);
    setPlayback(emptyPlayback());
    setExternalError("");
    if (!source) return;
    const nativeInfo = native.enabled ? native.info : null;
    let instance: PlaybackSession | null = null;
    let cancelled = false;
    void destroyed.current
      .catch(() => {})
      .then(() => {
        if (cancelled) return;
        instance = new PlaybackSession(video, source, {
          quality: qualityRef.current,
          timeline,
          forwardOnly: !!nativeInfo,
          fragmentMime: nativeInfo?.mime,
          reportedDuration: nativeInfo
            ? nativeInfo.duration - nativeInfo.offset
            : undefined,
          resumeSeconds: nativeInfo
            ? nativeInfo.target
            : (lastPosition.current?.seconds ?? resumeSeconds),
          resumeDuration: nativeInfo
            ? nativeInfo.duration - nativeInfo.offset
            : (lastPosition.current?.duration ?? resumeDuration),
          resumeRatio: resume,
          onState: (state) => {
            setPlayback(state);
            if (state.phase === "playing") setExternalError("");
          },
          onPosition: (seconds, total) => {
            if (nativeInfo) {
              if (
                !nativeRef.current.ready.current ||
                nativeRef.current.source !== source
              )
                return;
              seconds += nativeInfo.offset;
              total = nativeInfo.duration;
            }
            lastPosition.current = { seconds, duration: total };
            onPosition?.(seconds, total);
            onProgress(seconds / total);
          },
          onError,
        });
        session.current = instance;
        const active = instance;
        void active
          .start()
          .then(() => {
            if (
              !cancelled &&
              session.current === active &&
              continuePlaying.current &&
              active.state.phase !== "error"
            )
              return active.play();
          })
          .catch(() => {
            if (!cancelled && session.current === active)
              setExternalError("Press Play to continue.");
          });
      });
    return () => {
      cancelled = true;
      if (session.current === instance) session.current = null;
      if (instance) {
        if (!nativeRef.current.loading)
          continuePlaying.current = instance.intendedPlaying;
        destroyed.current = instance.dispose();
      }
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
    if (playing && !panel && !scrubbing.current)
      hideTimer.current = setTimeout(() => {
        const active = document.activeElement;
        if (
          active instanceof HTMLElement &&
          active.matches(":focus-visible") &&
          active.closest(".player-controls,.player-panel")
        )
          return;
        setControlsVisible(false);
      }, 2800);
  };
  useEffect(() => {
    showControls();
    return () => clearTimeout(hideTimer.current);
  }, [playing, panel]);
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
  function seekTo(target: number) {
    if (!Number.isFinite(target) || !duration) return;
    target = Math.max(0, Math.min(duration - 0.1, target));
    const v = videoRef.current;
    if (native.enabled && native.info) {
      const relative = target - native.info.offset;
      const buffered =
        v &&
        Array.from({ length: v.buffered.length }, (_, i) => i).some(
          (i) =>
            relative >= v.buffered.start(i) && relative < v.buffered.end(i),
        );
      if (!buffered) {
        if (!native.loading) continuePlaying.current = playing;
        void native.prepare(target);
        return;
      }
    }
    session.current?.seek(
      native.enabled ? target - (native.info?.offset || 0) : target,
    );
  }
  const seek = (seconds: number) => seekTo(time + seconds);
  function commitSeek() {
    if (previewRef.current !== null) seekTo(previewRef.current);
    previewRef.current = null;
    scrubbing.current = false;
    setSeekPreview(null);
  }
  function toggleSound() {
    const v = videoRef.current;
    if (!v) return;
    if (!v.volume) {
      v.volume = 0.7;
      v.muted = false;
    } else v.muted = !v.muted;
  }
  function chooseAudio(id: number) {
    if (id === audioId) return;
    if (native.enabled) {
      const language = audio.find((t) => t.id === id)?.language;
      if (language && /^[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{2,8})*$/.test(language))
        app.setPrefs({ videoAudioLanguage: language });
      if (!native.loading) continuePlaying.current = playing;
      void native.prepare(time, id);
    } else session.current?.selectAudio(id);
  }
  function chooseEmbedded(id: number) {
    onSubtitle?.("");
    setEmbeddedSubtitle(id);
    const tracks = videoRef.current?.textTracks;
    if (tracks)
      for (let i = 0; i < tracks.length; i++)
        tracks[i].mode = i === id ? "showing" : "disabled";
  }
  useEffect(() => {
    const tracks = videoRef.current?.textTracks;
    if (!tracks) return;
    const read = () =>
      setEmbeddedTracks(
        Array.from(tracks).flatMap((t, id) =>
          t.label === "Addon subtitles"
            ? []
            : [
                {
                  id,
                  name:
                    t.label || languageName(t.language) || `Track ${id + 1}`,
                },
              ],
        ),
      );
    read();
    tracks.addEventListener("addtrack", read);
    tracks.addEventListener("removetrack", read);
    return () => {
      tracks.removeEventListener("addtrack", read);
      tracks.removeEventListener("removetrack", read);
    };
  }, [source]);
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
    let result;
    if (originalSource.startsWith("blob:")) {
      const response = await fetch(originalSource);
      const budget = 100 * 1024 * 1024;
      if (Number(response.headers.get("content-length")) > budget) {
        await response.body?.cancel();
        throw Error(
          "This imported file is too large to hand to another player. Open the original file directly in " +
            player +
            ".",
        );
      }
      const reader = response.body?.getReader();
      if (!reader) throw Error("The imported file could not be read.");
      const chunks: Uint8Array[] = [];
      let size = 0;
      try {
        for (;;) {
          const chunk = await reader.read();
          if (chunk.done) break;
          size += chunk.value.length;
          if (size > budget)
            throw Error(
              "Open this large original file directly in " + player + ".",
            );
          chunks.push(chunk.value);
        }
      } finally {
        await reader.cancel().catch(() => {});
        reader.releaseLock();
      }
      const data = new Uint8Array(size);
      let offset = 0;
      for (const chunk of chunks) {
        data.set(chunk, offset);
        offset += chunk.length;
      }
      result = await bridge.playExternal({ player, data, extension: "mp4" });
    } else result = await bridge.playExternal({ player, url: originalSource });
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
      data-engine={playback.engine}
      onKeyDown={(e) => {
        if (e.key === "Escape" && panel) {
          e.preventDefault();
          closePanel();
          return;
        }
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
        if (e.key === "m") toggleSound();
      }}
    >
      <div className="player-stage">
        <video
          ref={videoRef}
          playsInline
          preload="metadata"
          controls={player === "native"}
          className="video-reader"
          onClick={player !== "native" ? toggle : undefined}
          onLoadedMetadata={(e) => {
            e.currentTarget.volume = app.prefs.videoVolume;
            e.currentTarget.playbackRate = app.prefs.videoSpeed;
            e.currentTarget.preservesPitch = true;
            adjustCues();
          }}
          onVolumeChange={(e) => {
            setMuted(e.currentTarget.muted);
            setVolume(e.currentTarget.volume);
            app.setPrefs({ videoVolume: e.currentTarget.volume });
          }}
          onEnded={() => {
            if (!native.enabled || time >= duration - 2) onProgress(1);
          }}
        >
          {activeSubtitle && (
            <track
              key={activeSubtitle}
              ref={activateSubtitle}
              default
              kind="subtitles"
              label="Addon subtitles"
              srcLang="en"
              src={activeSubtitle}
              onLoad={adjustCues}
            />
          )}
        </video>
        {buffering && !native.error && (
          initialWaiting ? (
            <MediaLoadingScreen
              media={media}
              label={loadingLabel}
              variant="player"
              className="player-loading"
            />
          ) : (
            <div
              className="player-loading player-loading-compact"
              role="status"
            >
              <span className="media-loading-spinner" aria-hidden="true" />
              <span>{loadingLabel}</span>
            </div>
          )
        )}
      {native.error && (
        <div className="player-error" role="alert">
          <p>{native.error}</p>
          <button className="button" onClick={() => void copyPlaybackReport({
            stage: "media-inspection",
            code: playbackFailureCode(native.error, "media-inspection"),
            elapsed: native.elapsed,
          }).catch(() => app.toast("Could not copy the playback report."))}>Copy playback report</button>
          <button className="button" onClick={() => void native.retry()}>
            <RefreshCw size={14} /> Retry playback
          </button>
          <button
            className="button"
            onClick={(e) => openPanel("settings", e.currentTarget)}
          >
            Choose another player
          </button>
        </div>
      )}
      {!native.error && playback.phase === "error" && (
        <div className="player-error" role="alert">
          <p>{playback.message}</p>
          <button
            className="button"
            onClick={() => {
              setExternalError("");
              if (native.enabled) {
                continuePlaying.current = playing;
                void native.prepare(
                  lastPosition.current?.seconds ?? native.requestedTime,
                );
              } else setRetryVersion((v) => v + 1);
            }}
          >
            <RefreshCw size={14} /> Retry playback
          </button>
        </div>
      )}
      </div>
      <div className="player-controls">
        {player !== "native" && (
          <div className="player-timeline">
            <input
              className="player-seek"
              style={
                {
                  "--played":
                    (Number.isFinite(duration) && duration > 0
                      ? Math.min(
                          100,
                          Math.max(
                            0,
                            (100 * (seekPreview ?? (time || 0))) / duration,
                          ),
                        )
                      : 0) + "%",
                } as React.CSSProperties
              }
              aria-label="Video position"
              aria-valuetext={`${clock(seekPreview ?? time)} of ${clock(duration)}`}
              type="range"
              min="0"
              max={Number.isFinite(duration) && duration > 0 ? duration : 1}
              step="0.1"
              value={Math.min(
                seekPreview ?? (time || 0),
                Number.isFinite(duration) && duration > 0 ? duration : 1,
              )}
              disabled={!Number.isFinite(duration) || duration <= 0}
              onPointerDown={() => {
                scrubbing.current = true;
              }}
              onPointerUp={commitSeek}
              onPointerCancel={() => {
                scrubbing.current = false;
                previewRef.current = null;
                setSeekPreview(null);
              }}
              onKeyDown={(e) => {
                if (
                  [
                    "ArrowLeft",
                    "ArrowRight",
                    "Home",
                    "End",
                    "PageUp",
                    "PageDown",
                  ].includes(e.key)
                )
                  scrubbing.current = true;
              }}
              onKeyUp={commitSeek}
              onBlur={commitSeek}
              onChange={(e) => {
                const target = Number(e.target.value);
                previewRef.current = target;
                setSeekPreview(target);
                if (!scrubbing.current) commitSeek();
              }}
            />
            {seekPreview !== null && (
              <output className="player-seek-preview">
                {clock(seekPreview)}
              </output>
            )}
          </div>
        )}
        <div className="player-control-row">
          {player !== "native" && (
            <>
              <button
                aria-label={playing ? "Pause video" : "Play video"}
                title={playing ? "Pause (K)" : "Play (K)"}
                disabled={!source}
                onClick={toggle}
              >
                {playing ? <Pause size={20} /> : <Play size={20} />}
              </button>
              <button
                className="player-skip"
                aria-label="Rewind 10 seconds"
                title="Back 10 seconds"
                onClick={() => seek(-10)}
              >
                <RotateCcw size={20} />
                <small>10</small>
              </button>
              <button
                className="player-skip"
                aria-label="Forward 10 seconds"
                title="Forward 10 seconds"
                onClick={() => seek(10)}
              >
                <RotateCw size={20} />
                <small>10</small>
              </button>
              <span className="player-time">
                {clock(seekPreview ?? time)} <span>/ {clock(duration)}</span>
              </span>
              <div className="player-volume-group">
                <button
                  aria-label={
                    muted || volume === 0 ? "Unmute video" : "Mute video"
                  }
                  title={muted || volume === 0 ? "Unmute (M)" : "Mute (M)"}
                  onClick={toggleSound}
                >
                  {muted || volume === 0 ? (
                    <VolumeX size={20} />
                  ) : (
                    <Volume2 size={20} />
                  )}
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
                    if (videoRef.current) {
                      videoRef.current.volume = Number(e.target.value);
                      videoRef.current.muted = false;
                    }
                  }}
                />
              </div>
            </>
          )}
          <div className="player-tools">
            <button
              data-player-panel
              aria-label="Audio"
              title="Audio languages"
              aria-expanded={panel === "audio"}
              aria-controls="player-options"
              onClick={(e) => openPanel("audio", e.currentTarget)}
            >
              <Headphones size={20} />
              <span>
                Audio{audio.length > 1 ? " · " + audio.length : ""}
                {audioLabel && <small>{audioLabel}</small>}
              </span>
            </button>
            <button
              data-player-panel
              aria-label="Subtitles"
              title="Subtitles"
              aria-expanded={panel === "subtitles"}
              aria-controls="player-options"
              className={
                selectedSubtitle || embeddedSubtitle >= 0 ? "is-active" : ""
              }
              onClick={(e) => openPanel("subtitles", e.currentTarget)}
            >
              <Captions size={20} />
              <span>
                Subtitles<small>{subtitleLabel || "Off"}</small>
              </span>
            </button>
            <button
              data-player-panel
              aria-label="Player settings"
              title="Player settings"
              aria-expanded={panel === "settings"}
              aria-controls="player-options"
              onClick={(e) => openPanel("settings", e.currentTarget)}
            >
              <Settings2 size={20} />
              <span>
                Settings<small>{speed}× speed</small>
              </span>
            </button>
            <button
              className="player-pip"
              aria-label="Picture in picture"
              title="Picture in picture"
              onClick={pip}
              disabled={
                !(
                  document.pictureInPictureEnabled ||
                  (videoRef.current &&
                    "webkitSetPresentationMode" in videoRef.current)
                )
              }
            >
              <PictureInPicture2 size={20} />
            </button>
            <button
              aria-label="Fullscreen video"
              title="Fullscreen (F)"
              onClick={full}
            >
              <Maximize size={20} />
            </button>
          </div>
        </div>
      </div>
      {panel && (
        <PlayerOptions
          panel={panel}
          panelRef={panelRef}
          closePanel={closePanel}
          setPanel={setPanel}
          audio={audio}
          audioId={audioId}
          native={native}
          chooseAudio={chooseAudio}
          chooseEmbedded={chooseEmbedded}
          embeddedSubtitle={embeddedSubtitle}
          embeddedTracks={embeddedTracks}
          subtitleTracks={subtitleTracks}
          selectedSubtitle={selectedSubtitle}
          onSubtitle={onSubtitle}
          subtitleScan={subtitleScan}
          retrySubtitleScan={retrySubtitleScan}
          subtitleLoading={subtitleLoading}
          subtitleError={subtitleError}
          syncAvailable={
            typeof window.mochiDesktop?.syncSubtitles === "function"
          }
          canSyncSubtitle={
            !!selectedSubtitle &&
            !!subtitle &&
            !subtitleLoading &&
            !subtitleError &&
            syncState !== "syncing"
          }
          syncingSubtitle={syncState === "syncing"}
          syncProgress={syncProgress}
          syncError={syncError}
          syncedSubtitle={syncedActive ? syncedSubtitle.result : null}
          onSyncSubtitle={() => void syncSubtitle()}
          onCancelSync={cancelSubtitleSync}
          onRevertSubtitleSync={revertSubtitleSync}
          speed={speed}
          setSpeed={setSpeed}
          videoRef={videoRef}
          quality={quality}
          playback={playback}
          adaptiveService={adaptiveService}
          player={player}
          setPlayer={setPlayer}
          external={external}
          setExternalError={setExternalError}
          diagnostics={diagnostics}
          setDiagnostics={setDiagnostics}
        />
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
