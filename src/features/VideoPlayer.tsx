import { copyPlaybackReport, playbackFailureCode } from "../core/playbackReport";
import { useEffect, useMemo, useRef, useState } from "react";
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
import { SubtitleOverlay } from "../components/SubtitleOverlay";
import { VideoShaderCanvas } from "../components/VideoShaderCanvas";
import type { ArtworkMedia } from "../core/artwork";
import { useApp } from "../core/Store";
import { translator } from "../core/i18n";
import { PlaybackSession, emptyPlayback } from "./PlaybackSession";
import type { PlaybackQuality, PlaybackMetrics } from "../core/playback";
import {
  loadSubtitleStyle,
  saveSubtitleStyle,
  type SubtitleStyle,
} from "../core/player/subtitle-style";
import {
  buildTimeline,
  parseSubtitles,
  shouldOfferNextEpisode,
  skipSegmentAt,
  toVtt,
} from "../player-core/index.ts";
import {
  canProcessAudio,
  createAudioMaster,
  loadAudioEnhancement,
  saveAudioEnhancement,
  type AudioEnhancement,
  type AudioMasterGraph,
} from "../core/player/audio-master";
import {
  isNativeImmersive,
  setNativeImmersive,
} from "../core/nativeImmersive";
import {
  buildNativeSubtitleTracks,
} from "../core/player/native-subtitles";
import {
  canProcessVideo,
  loadVideoShader,
  saveVideoShader,
  type VideoShaderPreset,
} from "../core/player/video-shaders";
import {
  encodeBase64Chunk,
  newSubtitleSyncRequestId,
  subscribeSubtitleSyncProgress,
  type SubtitleSyncProgress,
  type SubtitleSyncResult,
} from "../core/desktopBridge";
export type { NativeBridge } from "../core/desktopBridge";
const activateSubtitle = (element: HTMLTrackElement | null) => {
  // Render cues through Mochi's own overlay so subtitle styling and placement
  // stay consistent across Chromium, Firefox and WebKit.
  if (element) element.track.mode = "hidden";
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
const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];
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
  nextEpisode = null,
  skipSegments = [],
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
  nextEpisode?: { title: string; onPlay: () => void } | null;
  skipSegments?: import("../player-core/index.ts").PlaybackSegment[];
}) {
  const app = useApp();
  const t = translator(app.prefs.language);
  const localSubtitleTrackLabel = t("Local subtitle");
  const addonSubtitleTrackLabel = t("Addon subtitles");
  const secondarySubtitleTrackLabel = t("Secondary subtitles");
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
        throw Error(t("The subtitle could not be prepared for syncing."));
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
          throw Error(t("Subtitle sync is unavailable in this build."));
        const { uploadId } = await bridge.beginSubtitleMedia();
        state.uploadId = uploadId;
        const media = await fetch(originalSource);
        if (!media.ok || !media.body)
          throw Error(t("The local video could not be read for syncing."));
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
              detail: t("Preparing local video"),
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
        throw Error(t("OpenSubtitles Sync returned an empty subtitle."));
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
          (error as Error).message || t("Subtitle sync failed. Try again."),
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
  const [nativeImmersive] = useState(() => isNativeImmersive());
  const [nativeFullscreen, setNativeFullscreen] = useState(false);
  useEffect(() => {
    if (!nativeImmersive) return;
    const root = document.documentElement;
    if (nativeFullscreen) {
      root.dataset.videoFullscreen = "true";
      void setNativeImmersive({
        enabled: true,
        lightBars: false,
        backgroundColor: "#0f0e13",
      });
    } else {
      delete root.dataset.videoFullscreen;
      void setNativeImmersive({
        enabled: false,
        lightBars: true,
        backgroundColor: "",
      });
    }
    return () => {
      if (nativeFullscreen) {
        delete root.dataset.videoFullscreen;
        void setNativeImmersive({
          enabled: false,
          lightBars: true,
          backgroundColor: "",
        });
      }
    };
  }, [nativeFullscreen, nativeImmersive]);
  useEffect(() => {
    if (!nativeImmersive || !nativeFullscreen) return;
    const exit = () => setNativeFullscreen(false);
    window.addEventListener("mochi:exit-video-fullscreen", exit);
    return () => window.removeEventListener("mochi:exit-video-fullscreen", exit);
  }, [nativeImmersive, nativeFullscreen]);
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
  const [subtitleStyle, setSubtitleStyle] = useState<SubtitleStyle>(() =>
    loadSubtitleStyle(),
  );
  const [audioEnhancement, setAudioEnhancement] = useState<AudioEnhancement>(
    () => loadAudioEnhancement(),
  );
  const audioMasterRef = useRef<AudioMasterGraph | null>(null);
  const [videoShader, setVideoShader] = useState<VideoShaderPreset>(() =>
    loadVideoShader(),
  );
  const [localSubtitle, setLocalSubtitle] = useState<{
    url: string;
    label: string;
  } | null>(null);
  const [secondarySubtitle, setSecondarySubtitle] = useState("");
  const [dropActive, setDropActive] = useState(false);
  const [aspectMode, setAspectMode] = useState<
    "fit" | "fill" | "16:9" | "21:9" | "4:3"
  >("fit");
  const [seekHover, setSeekHover] = useState<{ time: number; x: number } | null>(
    null,
  );
  const [skipDismissed, setSkipDismissed] = useState("");
  const [nextDismissed, setNextDismissed] = useState(false);
  const [nextCountdown, setNextCountdown] = useState<number | null>(null);
  const [boosted, setBoosted] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [holdFrame, setHoldFrame] = useState(false);
  const holdCanvasRef = useRef<HTMLCanvasElement>(null);
  const holdTimerRef = useRef<number | undefined>(undefined);
  const holdActiveRef = useRef(false);
  const holdRateRef = useRef(1);
  const suppressClickRef = useRef(false);
  const clickTimerRef = useRef<number | undefined>(undefined);
  const nextEpisodeRef = useRef(nextEpisode);
  nextEpisodeRef.current = nextEpisode;
  const progressRef = useRef(onProgress);
  progressRef.current = onProgress;
  const positionRef = useRef(onPosition);
  positionRef.current = onPosition;
  useEffect(() => {
    const bridge = window.mochiDesktop;
    if (!bridge?.onMpvProgress) return;
    bridge.onMpvProgress((update) => {
      if (!update || typeof update.name !== "string") return;
      if (update.name === "time-pos" && typeof update.data === "number") {
        const total = lastPosition.current?.duration || 0;
        if (total > 0) {
          progressRef.current(Math.max(0, Math.min(1, update.data / total)));
          positionRef.current?.(update.data, total);
        }
      } else if (update.name === "eof-reached" && update.data === true) {
        if (nextEpisodeRef.current) nextEpisodeRef.current.onPlay();
        else progressRef.current(1);
      }
    });
  }, []);
  useEffect(
    () => () => {
      if (player === "mpv") void window.mochiDesktop?.stopMpv?.();
    },
    [player],
  );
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
  const playerTimeline = useMemo(
    () => buildTimeline(native.info?.chapters || [], skipSegments, duration),
    [native.info?.chapters, skipSegments, duration],
  );
  const nativeSubtitleTracks = useMemo(
    () => buildNativeSubtitleTracks(native.info?.url, native.info?.subtitles),
    [native.info?.url, native.info?.subtitles],
  );
  const nativeSubtitleKey = nativeSubtitleTracks
    .map((track) => `${track.id}:${track.url}`)
    .join("|");
  const skipSegment = skipSegmentAt(playerTimeline, time);
  const skipKey = skipSegment ? `${skipSegment.start}:${skipSegment.end}` : "";
  const showNext =
    !!nextEpisode &&
    !nextDismissed &&
    (playback.phase === "ended" ||
      shouldOfferNextEpisode(time, duration, playerTimeline, 30));
  const safeDuration = Number.isFinite(duration) && duration > 0 ? duration : 0;
  const playedPct = safeDuration
    ? Math.max(0, Math.min(100, ((seekPreview ?? time) / safeDuration) * 100))
    : 0;
  const bufferedPct = safeDuration
    ? Math.max(
        playedPct,
        Math.min(
          100,
          ((time + (playback.buffered || 0)) / safeDuration) * 100,
        ),
      )
    : 0;
  const hoverChapter = seekHover
    ? playerTimeline.chapters.find(
        (chapter) =>
          seekHover.time >= chapter.start && seekHover.time < chapter.end,
      )?.title
    : "";
  const buffering =
    ["loading", "buffering", "recovering", "seeking"].includes(
      playback.phase,
    ) || native.loading;
  const initialWaiting = native.loading || playback.phase === "loading";
  const loadingLabel = native.loading
    ? t("Preparing audio & playback…")
    : playback.phase === "recovering"
      ? playback.message
      : playback.phase === "seeking"
        ? t("Finding your frame…")
        : playback.phase === "buffering"
          ? t("Buffering…")
          : t("Preparing playback…");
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
    ? t("Loading…")
    : subtitleError
      ? t("Retry")
      : localSubtitle
        ? localSubtitle.label
        : syncedActive
        ? (selectedTrack
            ? languageName(selectedTrack.lang || "") || selectedTrack.label
            : t("Synced")) +
          " · " +
          t("Synced")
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
    if (!selectedSubtitle) return;
    setLocalSubtitle(null);
  }, [selectedSubtitle]);
  useEffect(() => {
    if (!secondarySubtitle) return;
    if (!subtitleTracks.some((track) => track.url === secondarySubtitle))
      setSecondarySubtitle("");
  }, [secondarySubtitle, subtitleTracks]);
  useEffect(() => {
    if (!localSubtitle?.url) return;
    return () => URL.revokeObjectURL(localSubtitle.url);
  }, [localSubtitle?.url]);
  useEffect(() => {
    if (!localSubtitle) return;
    const tracks = videoRef.current?.textTracks;
    if (!tracks) return;
    for (const track of Array.from(tracks)) {
      track.mode =
        track.label === localSubtitleTrackLabel ? "hidden" : "disabled";
    }
  }, [localSubtitle, localSubtitleTrackLabel]);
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
              setExternalError(t("Press Play to continue."));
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
  useEffect(() => {
    if (!showNext) {
      setNextCountdown(null);
      return;
    }
    setNextCountdown(8);
    const timer = window.setInterval(() => {
      setNextCountdown((value) => {
        if (value === null) return null;
        if (value <= 1) {
          window.clearInterval(timer);
          nextEpisodeRef.current?.onPlay();
          return 0;
        }
        return value - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [showNext, nextEpisode?.title]);
  useEffect(() => {
    setNextDismissed(false);
    setSkipDismissed("");
    setSeekHover(null);
    setShortcutsOpen(false);
  }, [nextEpisode?.title, source]);
  useEffect(
    () => () => {
      if (holdTimerRef.current) window.clearTimeout(holdTimerRef.current);
      if (clickTimerRef.current) window.clearTimeout(clickTimerRef.current);
    },
    [],
  );
  const toggle = () => {
    const current = session.current;
    if (current)
      current.video.paused
        ? current.play().catch((error) => {
            if (session.current !== current || error?.name === "AbortError")
              return;
            setExternalError(
              t("Press Play to allow playback, or choose another stream."),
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
        captureFrame();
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
      captureFrame();
      void native.prepare(time, id);
    } else session.current?.selectAudio(id);
  }
  function chooseEmbedded(id: number) {
    onSubtitle?.("");
    setLocalSubtitle(null);
    setEmbeddedSubtitle(id);
    const tracks = videoRef.current?.textTracks;
    if (tracks)
      for (let i = 0; i < tracks.length; i++) {
        const track = tracks[i];
        if (track.label === secondarySubtitleTrackLabel) {
          track.mode = secondarySubtitle ? "hidden" : "disabled";
          continue;
        }
        track.mode = i === id ? "hidden" : "disabled";
      }
  }
  async function loadLocalSubtitle(file: File) {
    const extension = file.name.toLowerCase().split(".").pop() || "";
    if (!["srt", "vtt", "ass", "ssa"].includes(extension)) {
      setExternalError(t("Drop an .srt, .vtt, .ass or .ssa subtitle file."));
      return;
    }
    if (file.size <= 0 || file.size > 5 * 1024 * 1024) {
      setExternalError(t("Subtitle files must be smaller than 5 MB."));
      return;
    }
    try {
      const cues = parseSubtitles(new Uint8Array(await file.arrayBuffer()));
      if (!cues.length) throw Error(t("No timed subtitle cues were found."));
      const url = URL.createObjectURL(
        new Blob([toVtt(cues)], { type: "text/vtt;charset=utf-8" }),
      );
      setExternalError("");
      onSubtitle?.("");
      setEmbeddedSubtitle(-1);
      setLocalSubtitle({ url, label: file.name.slice(0, 120) });
    } catch (error) {
      setExternalError(
        (error as Error).message || t("The subtitle file could not be loaded."),
      );
    }
  }
  useEffect(() => {
    if (embeddedSubtitle < 0) return;
    const tracks = videoRef.current?.textTracks;
    if (!tracks) return;
    const selected = tracks[embeddedSubtitle];
    if (selected) selected.mode = "hidden";
  }, [nativeSubtitleKey, embeddedSubtitle]);
  useEffect(() => {
    const tracks = videoRef.current?.textTracks;
    if (!tracks) return;
    const read = () =>
      setEmbeddedTracks(
        Array.from(tracks).flatMap((track, id) =>
          track.label === addonSubtitleTrackLabel ||
          track.label === secondarySubtitleTrackLabel
            ? []
            : [
                {
                  id,
                  name:
                    track.label ||
                    languageName(track.language) ||
                    t("Track {number}", { number: id + 1 }),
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
  }, [
    source,
    nativeSubtitleKey,
    addonSubtitleTrackLabel,
    secondarySubtitleTrackLabel,
  ]);
  async function external() {
    setExternalError("");
    const bridge = window.mochiDesktop;
    if (!bridge) {
      setExternalError(
        t(
          "Install Mochi Desktop to launch mpv or VLC. You can also copy this stream URL into your preferred player.",
        ),
      );
      return;
    }
    if (player !== "mpv" && player !== "vlc") return;
    videoRef.current?.pause();
    if (
      player === "mpv" &&
      bridge.startMpv &&
      !originalSource.startsWith("blob:")
    ) {
      try {
        const result = await bridge.startMpv({
          url: originalSource,
          startSeconds: time,
          title: media?.title || "",
          subtitleFiles:
            subtitle && /^https:\/\//.test(subtitle) ? [subtitle] : [],
          audioLanguage: selectedAudio?.language || "",
          fullscreen: !!document.fullscreenElement,
        });
        if (!result.ok)
          setExternalError(result.error || t("mpv could not start."));
      } catch (error) {
        setExternalError((error as Error).message || t("mpv could not start."));
      }
      return;
    }
    let result;
    if (originalSource.startsWith("blob:")) {
      const response = await fetch(originalSource);
      const budget = 100 * 1024 * 1024;
      if (Number(response.headers.get("content-length")) > budget) {
        await response.body?.cancel();
        throw Error(
          t(
            "This imported file is too large to hand to another player. Open the original file directly in {player}.",
            { player },
          ),
        );
      }
      const reader = response.body?.getReader();
      if (!reader)
        throw Error(t("The imported file could not be read."));
      const chunks: Uint8Array[] = [];
      let size = 0;
      try {
        for (;;) {
          const chunk = await reader.read();
          if (chunk.done) break;
          size += chunk.value.length;
          if (size > budget)
            throw Error(
              t("Open this large original file directly in {player}.", {
                player,
              }),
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
        result.error || t("Install the selected player and try again."),
      );
  }
  const full = async () => {
    showControls();
    if (nativeImmersive) {
      setNativeFullscreen((value) => !value);
      return;
    }
    const v = videoRef.current as
      (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (document.fullscreenEnabled && box.current?.requestFullscreen)
        await box.current.requestFullscreen();
      else if (v?.webkitEnterFullscreen) v.webkitEnterFullscreen();
      else setExternalError(t("Fullscreen is unavailable in this browser."));
    } catch {
      setExternalError(
        t("Fullscreen could not open. Playback is still available."),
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
        .catch(() =>
          setExternalError(t("Picture in picture could not close.")),
        );
    else if (document.pictureInPictureEnabled && v?.requestPictureInPicture)
      void v
        .requestPictureInPicture()
        .catch(() =>
          setExternalError(
            t("Picture in picture is unavailable for this media."),
          ),
        );
    else if (v?.webkitSetPresentationMode)
      v.webkitSetPresentationMode("picture-in-picture");
  };
  function updateSubtitleStyle(next: SubtitleStyle) {
    setSubtitleStyle(next);
    saveSubtitleStyle(next);
  }
  function updateAudioEnhancement(next: AudioEnhancement) {
    const video = videoRef.current;
    if (next !== "off" && video && !canProcessAudio(video)) {
      setExternalError(
        t(
          "Audio enhancement is unavailable for this cross-origin stream. Try the native player or a same-origin stream.",
        ),
      );
      return;
    }
    setAudioEnhancement(next);
    saveAudioEnhancement(next);
    if (next === "off") {
      audioMasterRef.current?.setPreset("off");
      return;
    }
    if (!video) return;
    audioMasterRef.current ??= createAudioMaster(video);
    audioMasterRef.current.setPreset(next);
    audioMasterRef.current.resume();
  }
  useEffect(() => {
    if (audioEnhancement === "off" || !videoRef.current) return;
    const video = videoRef.current;
    if (!canProcessAudio(video)) return;
    audioMasterRef.current ??= createAudioMaster(video);
    audioMasterRef.current.setPreset(audioEnhancement);
    audioMasterRef.current.resume();
  }, [audioEnhancement, source]);
  function updateVideoShader(next: VideoShaderPreset) {
    const video = videoRef.current;
    if (next !== "off" && video && !canProcessVideo(video)) {
      setExternalError(
        t(
          "Video effects are unavailable for this cross-origin stream. Try the native player or mpv.",
        ),
      );
      return;
    }
    setExternalError("");
    setVideoShader(next);
    saveVideoShader(next);
  }
  function captureFrame() {
    const video = videoRef.current;
    const canvas = holdCanvasRef.current;
    if (
      !video ||
      !canvas ||
      video.readyState < 2 ||
      !video.videoWidth ||
      !video.videoHeight
    )
      return;
    try {
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      canvas.getContext("2d")?.drawImage(video, 0, 0);
      setHoldFrame(true);
    } catch {}
  }
  function adjustVolume(delta: number) {
    const video = videoRef.current;
    if (!video) return;
    const next = Math.max(0, Math.min(1, video.volume + delta));
    video.volume = next;
    video.muted = false;
    setVolume(next);
    app.setPrefs({ videoVolume: next });
  }
  function changeSpeed(direction: number) {
    const index = SPEEDS.indexOf(speed);
    const next =
      SPEEDS[
        Math.max(
          0,
          Math.min(SPEEDS.length - 1, (index < 0 ? 2 : index) + direction),
        )
      ];
    setSpeed(next);
    app.setPrefs({ videoSpeed: next });
    if (videoRef.current) videoRef.current.playbackRate = next;
  }
  function toggleSubtitles() {
    if (localSubtitle) {
      setLocalSubtitle(null);
      return;
    }
    if (selectedSubtitle || embeddedSubtitle >= 0) {
      onSubtitle?.("");
      chooseEmbedded(-1);
      return;
    }
    if (subtitleTracks.length) onSubtitle?.(subtitleTracks[0].url);
    else if (embeddedTracks.length) chooseEmbedded(embeddedTracks[0].id);
  }
  function cycleSubtitleTrack() {
    const tracks = [
      ...subtitleTracks.map((track) => ({
        kind: "addon" as const,
        url: track.url,
        id: -1,
      })),
      ...embeddedTracks.map((track) => ({
        kind: "embedded" as const,
        url: "",
        id: track.id,
      })),
    ];
    if (!tracks.length) return;
    let current = selectedSubtitle
      ? tracks.findIndex(
          (track) => track.kind === "addon" && track.url === selectedSubtitle,
        )
      : embeddedSubtitle >= 0
        ? tracks.findIndex(
            (track) => track.kind === "embedded" && track.id === embeddedSubtitle,
          )
        : -1;
    const next = tracks[(current + 1) % tracks.length];
    setLocalSubtitle(null);
    if (next.kind === "addon") {
      onSubtitle?.("");
      chooseEmbedded(-1);
      onSubtitle?.(next.url);
    } else {
      chooseEmbedded(next.id);
    }
  }
  function cycleAspect() {
    const order: (typeof aspectMode)[] = ["fit", "fill", "16:9", "21:9", "4:3"];
    setAspectMode((value) => order[(order.indexOf(value) + 1) % order.length]);
  }
  function cycleAudio() {
    if (audio.length < 2) return;
    const index = audio.findIndex((track) => track.id === audioId);
    const next = audio[(index + 1) % audio.length];
    if (next) chooseAudio(next.id);
  }
  function skipNow() {
    if (!skipSegment) return;
    setSkipDismissed(skipKey);
    seekTo(skipSegment.end);
  }
  function handleVideoClick() {
    if (player === "native") return;
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    // Wait briefly so a double-click (fullscreen) never also toggles play.
    if (clickTimerRef.current) {
      window.clearTimeout(clickTimerRef.current);
      clickTimerRef.current = undefined;
      return;
    }
    clickTimerRef.current = window.setTimeout(() => {
      clickTimerRef.current = undefined;
      toggle();
    }, 220);
  }
  function handleVideoDoubleClick() {
    if (player === "native") return;
    if (clickTimerRef.current) {
      window.clearTimeout(clickTimerRef.current);
      clickTimerRef.current = undefined;
    }
    void full();
  }
  function startHold(event: React.PointerEvent<HTMLVideoElement>) {
    if (player === "native" || event.button !== 0) return;
    if (holdTimerRef.current) window.clearTimeout(holdTimerRef.current);
    holdTimerRef.current = window.setTimeout(() => {
      holdTimerRef.current = undefined;
      const video = videoRef.current;
      if (!video) return;
      holdActiveRef.current = true;
      suppressClickRef.current = true;
      holdRateRef.current = video.playbackRate;
      video.playbackRate = 2;
      setBoosted(true);
    }, 380);
  }
  function endHold() {
    if (holdTimerRef.current) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = undefined;
    }
    if (!holdActiveRef.current) return;
    holdActiveRef.current = false;
    const video = videoRef.current;
    if (video) video.playbackRate = holdRateRef.current;
    setBoosted(false);
  }
  useEffect(() => {
    const node = box.current;
    if (!node) return;
    const onWheel = (event: WheelEvent) => {
      if ((event.target as HTMLElement | null)?.closest(".player-panel")) return;
      event.preventDefault();
      adjustVolume(event.deltaY > 0 ? -0.05 : 0.05);
      showControls();
    };
    node.addEventListener("wheel", onWheel, { passive: false });
    return () => node.removeEventListener("wheel", onWheel);
  }, []);
  function handleKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if (e.key === "Escape") {
      if (shortcutsOpen) {
        e.preventDefault();
        setShortcutsOpen(false);
        return;
      }
      if (panel) {
        e.preventDefault();
        closePanel();
        return;
      }
    }
    if (
      (e.target as HTMLElement).matches("input,select,button") ||
      e.altKey ||
      e.ctrlKey ||
      e.metaKey
    )
      return;
    showControls();
    const keys = [
      " ",
      "k",
      "j",
      "l",
      "ArrowLeft",
      "ArrowRight",
      "m",
      "f",
      "c",
      "v",
      "b",
      "s",
      "i",
      "a",
      "g",
      "h",
      "ArrowUp",
      "ArrowDown",
      "[",
      "]",
      "?",
      "N",
      "0",
      "1",
      "2",
      "3",
      "4",
      "5",
      "6",
      "7",
      "8",
      "9",
    ];
    if (keys.includes(e.key)) e.preventDefault();
    if (e.key === " " || e.key === "k") toggle();
    else if (e.key === "j" || e.key === "ArrowLeft") seek(-10);
    else if (e.key === "l" || e.key === "ArrowRight") seek(10);
    else if (e.key === "m") toggleSound();
    else if (e.key === "f") void full();
    else if (e.key === "c") toggleSubtitles();
    else if (e.key === "v") cycleSubtitleTrack();
    else if (e.key === "b") cycleAudio();
    else if (e.key === "s") skipNow();
    else if (e.key === "i") setDiagnostics((value) => !value);
    else if (e.key === "a") cycleAspect();
    else if (e.key === "g" || e.key === "h")
      app.setPrefs({
        subtitleOffset: Math.max(
          -60,
          Math.min(
            60,
            Number(app.prefs.subtitleOffset || 0) + (e.key === "h" ? 0.1 : -0.1),
          ),
        ),
      });
    else if (e.key === "N" && e.shiftKey) nextEpisode?.onPlay();
    else if (e.key === "ArrowUp") adjustVolume(0.05);
    else if (e.key === "ArrowDown") adjustVolume(-0.05);
    else if (e.key === "[") changeSpeed(-1);
    else if (e.key === "]") changeSpeed(1);
    else if (e.key === "?") setShortcutsOpen((open) => !open);
    else if (/^[0-9]$/.test(e.key) && safeDuration > 0)
      seekTo(safeDuration * (Number(e.key) / 10));
  }
  return (
    <div
      className={
        "mochi-player " +
        (controlsVisible ? "controls-visible" : "controls-hidden") +
        (dropActive ? " is-dragging-subtitle" : "") +
        " aspect-" +
        aspectMode.replace(":", "-")
      }
      onPointerMove={showControls}
      onFocusCapture={showControls}
      ref={box}
      tabIndex={0}
      role="group"
      aria-label={t("Mochi video player")}
      data-engine={playback.engine}
      onKeyDown={handleKeyDown}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        setDropActive(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null))
          setDropActive(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        setDropActive(false);
        const file = Array.from(event.dataTransfer.files).find((entry) =>
          /\.(?:srt|vtt|ass|ssa)$/i.test(entry.name),
        );
        if (file) void loadLocalSubtitle(file);
        else setExternalError(t("Drop an .srt, .vtt, .ass or .ssa subtitle file."));
      }}
    >
      <div className="player-stage">
        <video
          ref={videoRef}
          playsInline
          preload="metadata"
          controls={player === "native"}
          className="video-reader"
          onClick={handleVideoClick}
          onDoubleClick={
            player !== "native" ? handleVideoDoubleClick : undefined
          }
          onPointerDown={startHold}
          onPointerUp={endHold}
          onPointerCancel={endHold}
          onPointerLeave={endHold}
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
          onLoadedData={() => setHoldFrame(false)}
          onPlaying={() => setHoldFrame(false)}
        >
          {activeSubtitle && (
            <track
              key={activeSubtitle}
              ref={activateSubtitle}
              default
              kind="subtitles"
              label={addonSubtitleTrackLabel}
              srcLang="en"
              src={activeSubtitle}
              onLoad={adjustCues}
            />
          )}
          {secondarySubtitle && (
            <track
              key={`secondary-${secondarySubtitle}`}
              kind="subtitles"
              label={secondarySubtitleTrackLabel}
              srcLang="und"
              src={secondarySubtitle}
              onLoad={(event) => {
                event.currentTarget.track.mode = "hidden";
                adjustCues();
              }}
            />
          )}
          {nativeSubtitleTracks.map((track) => (
            <track
              key={`native-${track.id}`}
              kind="subtitles"
              label={track.label}
              srcLang={track.lang || undefined}
              src={track.url}
              onLoad={adjustCues}
            />
          ))}
          {localSubtitle && (
            <track
              key={localSubtitle.url}
              kind="subtitles"
              label={localSubtitleTrackLabel}
              srcLang="und"
              src={localSubtitle.url}
              onLoad={(event) => {
                event.currentTarget.track.mode = "hidden";
                adjustCues();
              }}
            />
          )}
        </video>
        {dropActive && (
          <div className="player-drop-zone" role="status">
            {t("Drop subtitle file to add it locally")}
          </div>
        )}
        <VideoShaderCanvas
          videoRef={videoRef}
          preset={videoShader}
          active={videoShader !== "off"}
        />
        <canvas
          ref={holdCanvasRef}
          className={"player-frame-hold" + (holdFrame ? " is-visible" : "")}
          aria-hidden="true"
        />
        <SubtitleOverlay
          videoRef={videoRef}
          style={subtitleStyle}
          activeKey={
            activeSubtitle +
            "|" +
            embeddedSubtitle +
            "|" +
            secondarySubtitle +
            "|" +
            (localSubtitle?.url || "")
          }
        />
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
          }).catch(() => app.toast(t("Could not copy the playback report.")))}>{t("Copy playback report")}</button>
          <button className="button" onClick={() => void native.retry()}>
            <RefreshCw size={14} /> {t("Retry playback")}
          </button>
          <button
            className="button"
            onClick={(e) => openPanel("settings", e.currentTarget)}
          >
            {t("Choose another player")}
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
            <RefreshCw size={14} /> {t("Retry playback")}
          </button>
        </div>
      )}
        {boosted && (
          <span className="player-boost-pill" role="status">
            {t("2× » fast forward")}
          </span>
        )}
        {skipSegment && skipDismissed !== skipKey && (
          <button
            type="button"
            className="player-skip-pill"
            onClick={skipNow}
          >
            {skipSegment.label}
            <kbd>S</kbd>
          </button>
        )}
        {showNext && nextEpisode && (
          <div className="player-next-card" role="status" aria-live="polite">
            <span className="player-next-eyebrow">
              {t("Up next")}{" "}
              {nextCountdown
                ? t("· {seconds}s", { seconds: nextCountdown })
                : ""}
            </span>
            <strong>{nextEpisode.title}</strong>
            <div className="player-next-actions">
              <button
                type="button"
                className="player-next-play"
                onClick={() => nextEpisode.onPlay()}
              >
                <Play size={14} /> {t("Play now")}
              </button>
              <button
                type="button"
                className="player-next-dismiss"
                onClick={() => setNextDismissed(true)}
              >
                {t("Cancel")}
              </button>
            </div>
          </div>
        )}
      </div>
      <div className="player-controls">
        {player !== "native" && (
          <div className="player-timeline">
            <div className="player-timeline-track" aria-hidden="true">
              <span
                className="player-timeline-buffered"
                style={{ width: `${bufferedPct}%` }}
              />
              <span
                className="player-timeline-played"
                style={{ width: `${playedPct}%` }}
              />
              {safeDuration > 0 &&
                playerTimeline.segments.map((segment) => (
                  <span
                    key={`${segment.kind}-${segment.start}`}
                    className={`player-timeline-segment ${segment.kind}`}
                    style={{
                      left: `${(segment.start / safeDuration) * 100}%`,
                      width: `${Math.max(
                        0,
                        Math.min(
                          100,
                          ((segment.end - segment.start) / safeDuration) * 100,
                        ),
                      )}%`,
                    }}
                  />
                ))}
              {safeDuration > 0 &&
                playerTimeline.chapters.map((chapter, index) => (
                  <span
                    key={`${chapter.title}-${index}`}
                    className="player-timeline-marker"
                    style={{ left: `${(chapter.start / safeDuration) * 100}%` }}
                    title={chapter.title}
                  />
                ))}
            </div>
            <input
              className="player-seek"
              style={
                {
                  "--played": `${playedPct}%`,
                } as React.CSSProperties
              }
              aria-label={t("Video position")}
              aria-valuetext={t("{current} of {duration}", {
                current: clock(seekPreview ?? time),
                duration: clock(duration),
              })}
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
              onPointerMove={(event) => {
                const rect = event.currentTarget.getBoundingClientRect();
                if (!rect.width || !safeDuration) return;
                const ratio = Math.max(
                  0,
                  Math.min(1, (event.clientX - rect.left) / rect.width),
                );
                setSeekHover({ time: ratio * safeDuration, x: ratio * 100 });
              }}
              onPointerLeave={() => setSeekHover(null)}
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
            {seekHover !== null && seekPreview === null && (
              <output
                className="player-seek-hover"
                style={{ left: `${seekHover.x}%` }}
              >
                {clock(seekHover.time)}
                {hoverChapter ? " · " + hoverChapter : ""}
              </output>
            )}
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
                aria-label={playing ? t("Pause video") : t("Play video")}
                title={playing ? t("Pause (K)") : t("Play (K)")}
                disabled={!source}
                onClick={toggle}
              >
                {playing ? <Pause size={20} /> : <Play size={20} />}
              </button>
              <button
                className="player-skip"
                aria-label={t("Rewind 10 seconds")}
                title={t("Back 10 seconds")}
                onClick={() => seek(-10)}
              >
                <RotateCcw size={20} />
                <small>10</small>
              </button>
              <button
                className="player-skip"
                aria-label={t("Forward 10 seconds")}
                title={t("Forward 10 seconds")}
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
                    muted || volume === 0
                      ? t("Unmute video")
                      : t("Mute video")
                  }
                  title={
                    muted || volume === 0 ? t("Unmute (M)") : t("Mute (M)")
                  }
                  onClick={toggleSound}
                >
                  {muted || volume === 0 ? (
                    <VolumeX size={20} />
                  ) : (
                    <Volume2 size={20} />
                  )}
                </button>
                <input
                  aria-label={t("Video volume")}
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
              aria-label={t("Audio")}
              title={t("Audio languages")}
              aria-expanded={panel === "audio"}
              aria-controls="player-options"
              onClick={(e) => openPanel("audio", e.currentTarget)}
            >
              <Headphones size={20} />
              <span>
                {t("Audio")}
                {audio.length > 1 ? " · " + audio.length : ""}
                {audioLabel && <small>{audioLabel}</small>}
              </span>
            </button>
            <button
              data-player-panel
              aria-label={t("Subtitles")}
              title={t("Subtitles")}
              aria-expanded={panel === "subtitles"}
              aria-controls="player-options"
              className={
                selectedSubtitle || embeddedSubtitle >= 0 ? "is-active" : ""
              }
              onClick={(e) => openPanel("subtitles", e.currentTarget)}
            >
              <Captions size={20} />
              <span>
                {t("Subtitles")}
                <small>{subtitleLabel || t("Off")}</small>
              </span>
            </button>
            <button
              data-player-panel
              aria-label={t("Player settings")}
              title={t("Player settings")}
              aria-expanded={panel === "settings"}
              aria-controls="player-options"
              onClick={(e) => openPanel("settings", e.currentTarget)}
            >
              <Settings2 size={20} />
              <span>
                {t("Settings")}
                <small>{t("{speed}× speed", { speed })}</small>
              </span>
            </button>
            <button
              className="player-pip"
              aria-label={t("Picture in picture")}
              title={t("Picture in picture")}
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
              aria-label={t("Fullscreen video")}
              title={t("Fullscreen (F)")}
              onClick={full}
            >
              <Maximize size={20} />
            </button>
          </div>
        </div>
      </div>
      {shortcutsOpen && (
        <section
          className="player-shortcuts-sheet"
          role="dialog"
          aria-label={t("Keyboard shortcuts")}
        >
          <header>
            <strong>{t("Keyboard shortcuts")}</strong>
            <button
              type="button"
              aria-label={t("Close keyboard shortcuts")}
              onClick={() => setShortcutsOpen(false)}
            >
              ×
            </button>
          </header>
          <dl>
            <dt>Space / K</dt>
            <dd>{t("Play or pause")}</dd>
            <dt>J / L · ← / →</dt>
            <dd>{t("Back / forward 10 seconds")}</dd>
            <dt>{t("↑ / ↓ or wheel")}</dt>
            <dd>{t("Volume")}</dd>
            <dt>{t("Double click")}</dt>
            <dd>{t("Fullscreen")}</dd>
            <dt>{t("Hold click")}</dt>
            <dd>{t("2× fast forward")}</dd>
            <dt>0–9</dt>
            <dd>{t("Jump to 0–90%")}</dd>
            <dt>C · V</dt>
            <dd>{t("Toggle / cycle subtitles")}</dd>
            <dt>G / H</dt>
            <dd>{t("Subtitle sync ±100 ms")}</dd>
            <dt>B</dt>
            <dd>{t("Next audio track")}</dd>
            <dt>A</dt>
            <dd>{t("Cycle aspect ratio")}</dd>
            <dt>S</dt>
            <dd>{t("Skip intro / outro")}</dd>
            <dt>[ / ]</dt>
            <dd>{t("Playback speed")}</dd>
            <dt>Shift + N</dt>
            <dd>{t("Play next episode")}</dd>
            <dt>M · F · I</dt>
            <dd>{t("Mute · fullscreen · diagnostics")}</dd>
          </dl>
        </section>
      )}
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
          subtitleStyle={subtitleStyle}
          onSubtitleStyleChange={updateSubtitleStyle}
          secondarySubtitle={secondarySubtitle}
          onSecondarySubtitleChange={setSecondarySubtitle}
          audioEnhancement={audioEnhancement}
          onAudioEnhancementChange={updateAudioEnhancement}
          videoShader={videoShader}
          onVideoShaderChange={updateVideoShader}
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
          aria-label={t("Playback diagnostics panel")}
        >
          <h3>
            {t("Playback health · {engine}", { engine: playback.engine })}
          </h3>
          <dl>
            <dt>{t("State")}</dt>
            <dd>{playback.phase}</dd>
            <dt>{t("Picture")}</dt>
            <dd>{playback.resolution || t("Waiting for media")}</dd>
            <dt>{t("Buffer ahead")}</dt>
            <dd>
              {t("{seconds} seconds", {
                seconds: playback.buffered.toFixed(1),
              })}
            </dd>
            <dt>{t("Estimated bandwidth")}</dt>
            <dd>
              {playback.bandwidth
                ? t("{speed} Mbps", {
                    speed: (playback.bandwidth / 1e6).toFixed(2),
                  })
                : t("Managed by the browser")}
            </dd>
            <dt>{t("First presented frame")}</dt>
            <dd>
              {metrics?.startupMs === null || !metrics
                ? t("Not measured yet")
                : t("{ms} ms", { ms: Math.round(metrics.startupMs) })}
            </dd>
            <dt>{t("Last seek")}</dt>
            <dd>
              {metrics?.lastSeekMs == null
                ? t("Not measured yet")
                : t("{ms} ms", { ms: Math.round(metrics.lastSeekMs) })}
            </dd>
            <dt>{t("Rebuffers")}</dt>
            <dd>
              {metrics?.rebufferCount || 0} ·{" "}
              {t("{seconds} seconds", {
                seconds: ((metrics?.rebufferMs || 0) / 1000).toFixed(2),
              })}
            </dd>
            <dt>{t("Dropped frames")}</dt>
            <dd>
              {metrics?.droppedFrames == null
                ? t("Unavailable")
                : metrics.droppedFrames + " / " + metrics.totalFrames}
            </dd>
            {native.stats && (
              <>
                <dt>{t("Swarm peers")}</dt>
                <dd>
                  {t("{peers} connected · {seeders} seeders", {
                    peers: native.stats.peers ?? 0,
                    seeders: native.stats.seeders ?? 0,
                  })}
                  {typeof native.stats.downBps === "number"
                    ? " · " +
                      t("{speed} MB/s", {
                        speed: (native.stats.downBps / 1048576).toFixed(2),
                      })
                    : ""}
                </dd>
                <dt>{t("Torrent cache")}</dt>
                <dd>
                  {t("{resident} MB resident · {received} MB received", {
                    resident: (
                      (native.stats.residentBytes || 0) / 1048576
                    ).toFixed(1),
                    received: (
                      (native.stats.receivedBytes || 0) / 1048576
                    ).toFixed(1),
                  })}
                  {native.stats.cacheCapacity
                    ? " / " +
                      t("{budget} MB budget", {
                        budget: (
                          native.stats.cacheCapacity / 1048576
                        ).toFixed(0),
                      })
                    : ""}
                </dd>
                <dt>{t("Header + index")}</dt>
                <dd>
                  {native.stats.headTailReady
                    ? t("Ready (head + tail cached)")
                    : t("Prefetching head + tail")}
                </dd>
              </>
            )}
          </dl>
          <p>
            {t(
              "Local measurements. Startup, seeking, pauses and hidden tabs are excluded from rebuffer counts. Frame drops can also occur during seeks. Decoder hardware and total memory are not exposed here.",
            )}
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
            {t("Export private diagnostics")}
          </button>
          <p className="small-note">
            {t(
              "The report contains no source URLs, service keys, media titles or filenames.",
            )}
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
