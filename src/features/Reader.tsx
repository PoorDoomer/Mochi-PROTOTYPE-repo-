import { subtitleChoices, type Subtitle } from "../core/streamSearch";
import { fetchAniSkipSegments } from "../core/player/skip-segments";
import type { PlaybackSegment } from "../player-core/index.ts";
import { Cover, kindLabels } from "../components/ui";
import { BookTools } from "./BookTools";
import {
  streamSearch,
  streamDetails,
  releaseDetails,
  releaseFingerprint,
  rankStreams,
  streamCodecSupported,
  type StreamOutcome,
  type Stream,
} from "../core/streamSearch";
import { releaseMatchScore } from "../player-core/index.ts";

const releaseFingerprintKey = (mediaId: string) =>
  `mochi.releaseFingerprint.${mediaId}`;
function readPreferredRelease(mediaId: string): string {
  try {
    return localStorage.getItem(releaseFingerprintKey(mediaId)) || "";
  } catch {
    return "";
  }
}
function rememberRelease(mediaId: string, stream: Stream) {
  try {
    const fingerprint = releaseFingerprint(stream);
    if (fingerprint)
      localStorage.setItem(releaseFingerprintKey(mediaId), fingerprint);
  } catch {}
}
import { pageAnchor } from "../core/journeys";
import { paginate, pageForOffset } from "../core/textPages";
import { clampProgress, readerErrorMessage } from "../core/reader-formats";
import { findEditionsPath } from "../core/workspace";
import { useMemo, useLayoutEffect, useEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Minus,
  Plus,
  BookOpen,
  Check,
  ExternalLink,
  Play,
  Settings2,
  Maximize,
  X,
  MessageCircle,
} from "lucide-react";
import type { Entry, Addon, Media } from "../core/types";
import { visitEntry } from "../core/history";
import { getFile } from "../core/storage";
import { boundedBlob } from "../core/downloads";
import { addonStreams, api, resolveStreamId } from "../providers";
import {
  streamTarget,
  supportsResource,
  selectTorrentFile,
} from "../providers/stremio";
import {
  declaredIdPrefixes,
  episodeStreamId,
  malAnimeId,
  needsStreamIdMapping,
} from "../providers/streamIds";
import { useApp } from "../core/Store";
import { translator } from "../core/i18n";
import { catalog } from "../core/catalog";
import { ArrowLeft } from "lucide-react";
import { openZipBlob } from "../core/reader/streaming-zip";
import {
  EpubBook,
  openEpub,
  type EpubChapter,
  type EpubNavigation,
  type EpubTocViewEntry,
  type OpenEpubResult,
} from "./EpubBook";
import { ReaderEndCard } from "../components/ReaderEndCard";
import { atBookEnd, mergeReaderProgress } from "../core/progress";
import { readerBarAppearance } from "../core/reader/appearance";
import {
  failureVerdict,
  recoverySuggestions,
} from "../core/reader/source-recovery";
import {
  hasActiveSelection,
  isInteractiveTarget,
  isTapGesture,
  readerKeyAction,
  swipeStep,
  tapZoneStep,
} from "../core/reader/reader-interaction";
import { ComicReader, type ComicPageAsset } from "./ComicReader";
import { VideoPlayer } from "./VideoPlayer";
import { playbackFailureCode, copyPlaybackReport, type PlaybackFailure } from "../core/playbackReport";
import {
  canWatchVideo,
  isRemoteVideo,
  nativeTorrentBridge,
} from "../core/nativeStreaming";
import { useKeepScreenOn, useReadingSession } from "../core/reading";
import { Annotations } from "./Annotations";
import { PdfBook } from "./PdfBook";
import { MediaComments } from "../components/MediaComments";
import { ReaderDrawer } from "../components/ReaderDrawer";
import { useFocusScope } from "../core/focus";
import { useModalHistory, useOverlayBack } from "../core/navigation";
import { episodeScope } from "../../shared/media-identity";
import { MediaLoadingScreen } from "../components/MediaLoadingScreen";
import {
  isNativeImmersive,
  onNativeBack,
  resetNativeImmersive,
  resolveNativeBack,
  setNativeBackIntercept,
  setNativeImmersive,
} from "../core/nativeImmersive";
import {
  artworkFromMeta,
  mediaArtwork,
  preloadMediaArtwork,
  withArtwork,
  type MediaArtwork,
} from "../core/artwork";
const editionSearchPath = (media: Media) =>
  ["book", "paper"].includes(media.kind)
    ? findEditionsPath(media)
    : "/search?" + new URLSearchParams({ q: media.title });
function isSameOriginApiUrl(url: string) {
  if (typeof location === "undefined") return url.startsWith("/api/");
  try {
    const target = new URL(url, location.origin);
    return (
      target.origin === location.origin && target.pathname.startsWith("/api/")
    );
  } catch {
    return false;
  }
}
function ReadingSettingsSheet({
  triggerRef,
  font,
  setFont,
  chapters,
  epubLayout,
  setEpubLayout,
  onClose,
}: {
  triggerRef: React.RefObject<HTMLButtonElement | null>;
  font: number;
  setFont: (value: number) => void;
  chapters: EpubChapter[];
  epubLayout: "scroll" | "pages";
  setEpubLayout: (value: "scroll" | "pages") => void;
  onClose: () => void;
}) {
  const app = useApp();
  const t = translator(app.prefs.language);
  const sheetRef = useRef<HTMLDivElement>(null);
  useFocusScope(sheetRef, true, onClose, triggerRef);
  useModalHistory(onClose);
  return (
    <>
      <div
        className="reader-sheet-backdrop"
        aria-hidden="true"
        onClick={onClose}
      />
      <div
        ref={sheetRef}
        tabIndex={-1}
        className="reading-options reader-settings-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="reading-settings-title"
      >
        <div className="sheet-head">
          <div>
            <h2 id="reading-settings-title">{t("Reading settings")}</h2>
            <p>{t("Comfort tuning for this book")}</p>
          </div>
          <button
            className="icon-button"
            aria-label={t("Close reading settings")}
            onClick={onClose}
          >
            <X size={20} />
          </button>
        </div>
        <div className="sheet-scroll">
          <div className="settings-grid">
            <label>
              {t("Font")}
              <select
                aria-label={t("Reading font")}
                value={app.prefs.readingFont}
                onChange={(e) =>
                  app.setPrefs({ readingFont: e.target.value as any })
                }
              >
                <option value="serif">{t("Serif")}</option>
                <option value="sans">{t("Sans serif")}</option>
                <option value="dyslexic">{t("Readable spacing")}</option>
              </select>
            </label>
            {chapters.length > 0 && (
              <label>
                {t("EPUB layout")}
                <select
                  aria-label={t("EPUB layout")}
                  value={epubLayout}
                  onChange={(e) =>
                    setEpubLayout(e.target.value as "scroll" | "pages")
                  }
                >
                  <option value="scroll">{t("Scrolling")}</option>
                  <option value="pages">{t("Paginated columns")}</option>
                </select>
              </label>
            )}
            <div className="reading-size-control">
              <span>{t("Text size")}</span>
              <div className="row">
                <button
                  className="icon-button"
                  aria-label={t("Decrease reading font")}
                  onClick={() => {
                    const next = Math.max(14, font - 1);
                    setFont(next);
                    app.setPrefs({ readingSize: next });
                  }}
                >
                  <Minus size={16} />
                </button>
                <span className="reading-size-value">{font}px</span>
                <button
                  className="icon-button"
                  aria-label={t("Increase reading font")}
                  onClick={() => {
                    const next = Math.min(30, font + 1);
                    setFont(next);
                    app.setPrefs({ readingSize: next });
                  }}
                >
                  <Plus size={16} />
                </button>
              </div>
            </div>
          </div>
          <label className="settings-range">
            <span>
              {t("Line spacing")}
              <output>{app.prefs.readingLineHeight.toFixed(1)}</output>
            </span>
            <input
              aria-label={t("Reading line spacing")}
              type="range"
              min="1.3"
              max="2.5"
              step="0.1"
              value={app.prefs.readingLineHeight}
              onChange={(e) =>
                app.setPrefs({ readingLineHeight: Number(e.target.value) })
              }
            />
          </label>
          <label className="settings-range">
            <span>
              {t("Reading width")}
              <output>{app.prefs.readingWidth}px</output>
            </span>
            <input
              aria-label={t("Reading width")}
              type="range"
              min="400"
              max="1000"
              step="50"
              value={app.prefs.readingWidth}
              onChange={(e) =>
                app.setPrefs({ readingWidth: Number(e.target.value) })
              }
            />
          </label>
        </div>
      </div>
    </>
  );
}

export function Reader({
  entry,
  addons,
  onClose,
  onProgress,
  backLabel: backLabelProp,
}: {
  entry: Entry;
  addons: Addon[];
  onClose: () => void;
  onProgress: (p: number) => void;
  backLabel?: string;
}) {
  const app = useApp();
  const t = translator(app.prefs.language);
  const backLabel = backLabelProp ?? t("Back to library");
  const streamOutcomeText = (
    outcome: StreamOutcome,
    source: string,
    id: string,
  ) => {
    if (outcome === "timeout")
      return t("{source} timed out for {id}.", { source, id });
    if (outcome === "empty")
      return t("{source} returned zero streams for {id}.", { source, id });
    if (outcome === "error")
      return t("{source} could not be read for {id}.", { source, id });
    return t("{source} returned streams for {id}.", { source, id });
  };
  const unsupportedStreamIdMessage = (id: string, prefixes: string[]) =>
    prefixes.length
      ? t(
          "No enabled source accepts the identifier {id}. Enabled sources accept identifiers starting with {prefixes}.",
          { id, prefixes: prefixes.join(", ") },
        )
      : t(
          "No enabled stream source supports {id}. Enable a matching source in Sources & addons.",
          { id },
        );

  const readerRoot = useRef<HTMLElement>(null);
  const [nativeImmersive] = useState(() => isNativeImmersive());
  const nativeBackHandlerRef = useRef<(() => void) | null>(null);
  const nativeImmersiveAppliedRef = useRef(false);
  const settingsButtonRef = useRef<HTMLButtonElement>(null);
  const loadAbortRef = useRef<AbortController | null>(null);
  const loadCancelledRef = useRef(false);
  const textPointer = useRef<{
    id: number;
    x: number;
    y: number;
    time: number;
  } | null>(null);
  const [immersive, setImmersive] = useState(false);
  const [readingSettings, setReadingSettings] = useState(false);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const shortcutsRef = useRef<HTMLDivElement>(null);
  useFocusScope(shortcutsRef, shortcutsOpen, () => setShortcutsOpen(false));
  useOverlayBack(shortcutsOpen, () => setShortcutsOpen(false));
  const [loadProgress, setLoadProgress] = useState<{
    loaded: number;
    total: number;
  } | null>(null);
  const [justCompleted, setJustCompleted] = useState(false);
  useEffect(() => {
    // Overlays own Escape through their focus scopes; only exit immersive
    // reading when no sheet or drawer is open.
    const restore = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (readingSettings || commentsOpen) return;
      if (immersive) setImmersive(false);
    };
    const changed = () => {
      if (!document.fullscreenElement) setImmersive(false);
    };
    window.addEventListener("keydown", restore);
    document.addEventListener("fullscreenchange", changed);
    return () => {
      window.removeEventListener("keydown", restore);
      document.removeEventListener("fullscreenchange", changed);
    };
  }, [readingSettings, commentsOpen, immersive]);
  const [retry, setRetry] = useState(0);
  const [text, setText] = useState(""),
    [pdfSource, setPdfSource] = useState<
      { url: string } | { data: ArrayBuffer } | null
    >(null),
    [comicPages, setComicPages] = useState<ComicPageAsset[]>([]),
    [page, setPage] = useState(entry.position?.page || 0),
    [font, setFont] = useState(app.prefs.readingSize),
    [epubLayout, setEpubLayout] = useState<"scroll" | "pages">(() => {
      try {
        return localStorage.getItem("mochi.epub.layout") === "pages"
          ? "pages"
          : "scroll";
      } catch {
        return "scroll";
      }
    }),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true),
    [epubPagination, setEpubPagination] = useState({
      column: 0,
      columns: 1,
    }),
    [metaArtwork, setMetaArtwork] = useState<MediaArtwork>({}),
    [streams, setStreams] = useState<Stream[]>([]),
    [videoSelection, setVideoSelection] = useState<{
      url: string;
      key: string;
    } | null>(null);
  const [streamFailures, setStreamFailures] = useState<string[]>([]);
  const nativeStream = nativeTorrentBridge();
  const [nativeTorrent, setNativeTorrent] = useState<{
    token: string;
    index: number;
    files: { index: number; name: string; size: number }[];
    key: string;
  } | null>(null);
  const torrentRequest = useRef(0);
  const activeTorrentStart = useRef(false);
  const nativeSubtitleCache = useRef<{ key: string; tracks: Subtitle[] } | null>(
    null,
  );
  const streamRecovery = useRef<HTMLElement>(null);
  const [streamFailure, setStreamFailure] = useState<(PlaybackFailure & { stream: Stream; key: string }) | null>(null);
  useLayoutEffect(() => {
    if (streamFailure && document.activeElement === document.body)
      streamRecovery.current?.focus({ preventScroll: true });
  }, [streamFailure]);
  const [subtitleScan, setSubtitleScan] = useState<
    "idle" | "looking" | "failed"
  >("idle");
  const [subtitleRetry, retrySubtitleScan] = useState(0);
  const [subtitles, setSubtitles] = useState<Subtitle[]>([]),
    [subtitleUrl, setSubtitleUrl] = useState("");
  const [selectedSubtitle, setSelectedSubtitle] = useState("");
  const [subtitleLoading, setSubtitleLoading] = useState(false);
  const [subtitleError, setSubtitleError] = useState("");
  const [torrentFiles, setTorrentFiles] = useState<
      { url: string; name: string }[]
    >([]),
    [torrentLoading, setTorrentLoading] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [wide, setWide] = useState(
    () => matchMedia("(min-width:700px)").matches,
  );
  useEffect(() => {
    const m = matchMedia("(min-width:700px)"),
      change = () => setWide(m.matches);
    m.addEventListener("change", change);
    return () => m.removeEventListener("change", change);
  }, []);
  const [pdfTotal, setPdfTotal] = useState(0);
  const [chapters, setChapters] = useState<EpubChapter[]>([]);
  const [epubToc, setEpubToc] = useState<EpubTocViewEntry[]>([]);
  const epubLoaderRef = useRef<OpenEpubResult["loadChapter"] | undefined>(
    undefined,
  );
  const epubNavigation = useRef<EpubNavigation | null>(null);
  const media = entry.media;
  const viewMedia = useMemo(
    () => withArtwork(media, metaArtwork),
    [media, metaArtwork],
  );
  useEffect(() => {
    setMetaArtwork({});
  }, [media.id]);
  const isVideo =
    ["anime", "movie", "series"].includes(media.kind) ||
    ["mp4", "webm"].includes(media.fileType || "");
  const remoteVideo = isVideo && !media.localFile;
  const canWatch = !!nativeStream;
  const watchBlocked = remoteVideo && !canWatch;
  const [pending, setPending] = useState(0);
  const [checks, setChecks] = useState<
    {
      name: string;
      elapsed: number;
      count: number;
      outcome?: StreamOutcome;
      detail?: string;
    }[]
  >([]);
  const [limit, setLimit] = useState(30);
  const [order, setOrder] = useState(app.prefs.videoQuality || "auto");
  const [pinned, setPinned] = useState<Stream[]>([]);
  const [preferredFingerprint, setPreferredFingerprint] = useState(() =>
    readPreferredRelease(media.id),
  );
  const [skipSegments, setSkipSegments] = useState<PlaybackSegment[]>([]);
  const autoPlayNext = useRef(false);
  const [provider, setProvider] = useState("");
  const [streamFilter, setStreamFilter] = useState("");
  const [directOnly, setDirectOnly] = useState(false);
  const episodeFilter = {
    episode: new URLSearchParams(app.search).get("episode") || "",
  };
  const setEpisodeFilter = ({ episode }: { episode: string }) => {
    const params = new URLSearchParams(app.search);
    if (episode) params.set("episode", episode);
    else params.delete("episode");
    app.navigate(app.path + (params.size ? "?" + params : ""));
  };
  const [episodes, setEpisodes] = useState<
    { id: string; title?: string; season: number; episode: number }[]
  >([]);
  const [episodePage, setEpisodePage] = useState(0);
  const [episodeError, setEpisodeError] = useState(false);
  const isKitsu =
    media.kind === "anime" &&
    !media.localFile &&
    /^kitsu:\d+$/.test(media.sourceId || "");
  const episode = episodes.find((e) => e.id === episodeFilter.episode);
  const episodeIndex = episode ? episodes.indexOf(episode) : -1;
  const streamMedia = episodeFilter.episode
    ? { ...media, sourceId: episodeFilter.episode }
    : media;
  const playbackKey = media.id + "|" + (episodeFilter.episode || "work");
  useEffect(() => {
    setPreferredFingerprint(readPreferredRelease(media.id));
  }, [media.id]);
  useEffect(() => {
    setSkipSegments([]);
    const malId = media.identifiers?.mal;
    const episodeNumber =
      episodeFilter.episode || new URLSearchParams(app.search).get("episode");
    if (!malId || !episodeNumber) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 3500);
    void fetchAniSkipSegments(
      malId,
      episodeNumber,
      fetch,
      controller.signal,
    ).then((segments) => {
      if (!controller.signal.aborted) setSkipSegments(segments);
    });
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [media.identifiers?.mal, episodeFilter.episode, app.search]);
  const nextEpisode = useMemo(() => {
    if (!episodes.length || !episodeFilter.episode) return null;
    const index = episodes.findIndex(
      (item) => item.id === episodeFilter.episode,
    );
    if (index < 0 || index + 1 >= episodes.length) return null;
    const next = episodes[index + 1];
    return {
      title:
        t("S{season} · E{episode}", {
          season: next.season,
          episode: next.episode,
        }) + (next.title ? " · " + next.title : ""),
      onPlay: () => {
        autoPlayNext.current = true;
        setEpisodeFilter({ episode: next.id });
      },
    };
  }, [episodes, episodeFilter.episode, app.prefs.language]);
  const savePlaybackPosition = (result: {
    seconds?: number;
    duration?: number;
    error?: string;
  }) => {
    if (result.error) {
      setError(result.error);
      return;
    }
    const { seconds, duration } = result;
    if (
      typeof seconds !== "number" ||
      typeof duration !== "number" ||
      !Number.isFinite(seconds) ||
      !Number.isFinite(duration) ||
      seconds < 0 ||
      duration <= 0
    )
      return;
    const position = Math.min(seconds, duration);
    app.update(media.id, (latest) => ({
      shelf:
        latest.shelf === "Planned" && seconds > 0
          ? "In progress"
          : latest.shelf,
      position: {
        kind: "video",
        seconds: position,
        duration,
        mediaKey: playbackKey,
      },
      videoPositions: Object.fromEntries([
        ...Object.entries(latest.videoPositions || {})
          .filter(([key]) => key !== playbackKey)
          .slice(-199),
        [playbackKey, { seconds: position, duration }],
      ]),
    }));
    if (media.kind === "movie") {
      if (seconds / duration >= 0.98) onProgress(media.total);
    } else if (seconds / duration >= 0.98 && episodeFilter.episode) {
      const episodeIndex = episodes.findIndex(
        (episode) => episode.id === episodeFilter.episode,
      );
      if (episodeIndex >= 0)
        onProgress(Math.max(entry.progress, episodeIndex + 1));
    }
  };
  const video = videoSelection?.key === playbackKey ? videoSelection.url : "";
  const setVideo = (url: string) =>
    setVideoSelection(url ? { url, key: playbackKey } : null);
  const checkpoint =
    entry.videoPositions?.[playbackKey] ||
    (entry.position?.mediaKey === playbackKey ||
    (!episodeFilter.episode && !entry.position?.mediaKey)
      ? entry.position
      : undefined);
  const subtitleRequest = useRef<AbortController | null>(null);
  const firstEpisode = async (base: Media, signal: AbortSignal) => {
    // Torrentio answers series/episode ids only (`<id>:<season>:<episode>`);
    // a bare series id returns no streams at all.
    const metaTarget = streamTarget(base);
    const addon = addons.find((a) =>
      supportsResource(a, "meta", metaTarget.type, metaTarget.id),
    );
    if (!addon) return "";
    try {
      const d = await api<{
        meta?: {
          videos?: { id?: string; season?: number; episode?: number }[];
        };
      }>("/addons/resource", {
        method: "POST",
        signal,
        body: JSON.stringify({
          endpoint: addon.endpoint,
          resource: "meta",
          type: metaTarget.type,
          id: metaTarget.id,
        }),
      });
      const videos = (d.meta?.videos || [])
        .filter(
          (v) =>
            typeof v?.id === "string" &&
            v.id.length > 0 &&
            v.id.length < 500 &&
            Number.isSafeInteger(v.season) &&
            Number.isSafeInteger(v.episode),
        )
        .sort((a, b) => a.season! - b.season! || a.episode! - b.episode!);
      // Season 0 holds specials; Torrentio indexes real episodes, so start with
      // the first regular season when there is one.
      const regular = videos.filter((v) => v.season! >= 1);
      return (regular[0] || videos[0])?.id || "";
    } catch {
      return "";
    }
  };
  useEffect(() => {
    if (watchBlocked) return;
    // A bundled anime id (mal:anime:1735) has to be mapped to the id the
    // stream sources understand before episodes can be listed.
    const metaId =
      media.sourceId ||
      (needsStreamIdMapping(media) ? "" : media.id.replace(/^imdb:/, ""));
    const metaType =
      media.sourceType || (media.kind === "movie" ? "movie" : "series");
    const videoKind = media.kind === "anime" || media.kind === "series";
    if (
      isKitsu ||
      !metaId ||
      !["anime", "series", "movie"].includes(media.kind) ||
      media.localFile
    )
      return;
    const existing = mediaArtwork(media);
    if (!videoKind && existing.logo && existing.background) return;
    if (videoKind) setEpisodeError(false);
    const c = new AbortController();
    const candidates = addons
      .filter((a) => supportsResource(a, "meta", metaType, metaId))
      .slice(0, 4);
    void (async () => {
      for (const a of candidates) {
        try {
          const d = await api<{
            meta?: {
              videos?: {
                id: string;
                title?: string;
                season: number;
                episode: number;
              }[];
              logo?: unknown;
              background?: unknown;
            };
          }>("/addons/resource", {
            method: "POST",
            signal: c.signal,
            body: JSON.stringify({
              endpoint: a.endpoint,
              resource: "meta",
              type: metaType,
              id: metaId,
            }),
          });
          if (c.signal.aborted) return;
          const artwork = artworkFromMeta(d.meta);
          if (artwork.logo || artwork.background) {
            setMetaArtwork((previous) => ({ ...previous, ...artwork }));
            preloadMediaArtwork({
              title: media.title,
              cover: media.cover,
              ...artwork,
            });
            app.update(media.id, (latest) => {
              const next = withArtwork(latest.media, artwork);
              return next === latest.media ? {} : { media: next };
            });
          }
          if (!videoKind) {
            if (artwork.logo || artwork.background) return;
            continue;
          }
          const videos = (d.meta?.videos || [])
            .filter(
              (v) =>
                typeof v?.id === "string" &&
                v.id.length > 0 &&
                v.id.length < 500 &&
                (v.title == null || typeof v.title === "string") &&
                Number.isSafeInteger(v.season) &&
                Number.isSafeInteger(v.episode),
            )
            .slice(0, 2000);
          if (videos.length) {
            if (
              media.kind === "series" &&
              entry.media.total === 1 &&
              videos.length > 1
            )
              app.update(media.id, (latest) => ({
                media: { ...latest.media, total: videos.length },
              }));
            setEpisodes(
              videos.sort(
                (a, b) => a.season - b.season || a.episode - b.episode,
              ),
            );
            return;
          }
        } catch {
          if (c.signal.aborted) return;
        }
      }
      if (videoKind && !c.signal.aborted) setEpisodeError(true);
    })();
    return () => c.abort();
  }, [media.id, retry, media.sourceId]);
  const typography = !!text || chapters.length > 0;
  useKeepScreenOn(true);
  useReadingSession(
    !loading && !error && (!isVideo || !!video) ? media : undefined,
  );
  useEffect(() => {
    if (!video || media.localFile) return;
    const request = new AbortController();
    const { signal } = request;
    const target = streamTarget(streamMedia);
    const sources = addons.filter((a) =>
      supportsResource(a, "subtitles", target.type, target.id),
    );
    const seen = new Set<string>();
    let remaining = sources.length,
      failed = false;
    setSubtitles([]);
    setSubtitleScan(remaining ? "looking" : "idle");
    for (const a of sources) {
      void api<{ subtitles: unknown }>("/addons/resource", {
        signal,
        method: "POST",
        body: JSON.stringify({
          endpoint: a.endpoint,
          resource: "subtitles",
          ...target,
        }),
      })
        .then((d) => {
          if (signal.aborted) return;
          const tracks = subtitleChoices(d.subtitles, a.name, seen);
          if (tracks.length)
            setSubtitles((previous) => previous.concat(tracks));
        })
        .catch(() => {
          failed = true;
        })
        .finally(() => {
          if (!signal.aborted && --remaining === 0)
            setSubtitleScan(failed ? "failed" : "idle");
        });
    }
    return () => request.abort();
  }, [video, episodeFilter.episode, subtitleRetry]);
  useEffect(() => {
    subtitleRequest.current?.abort();
    setSubtitleUrl("");
    setSelectedSubtitle("");
    setSubtitleLoading(false);
    setSubtitleError("");
  }, [video]);
  useEffect(
    () => () => {
      if (subtitleUrl) URL.revokeObjectURL(subtitleUrl);
    },
    [subtitleUrl],
  );
  async function chooseSubtitle(url: string) {
    subtitleRequest.current?.abort();
    const request = new AbortController();
    subtitleRequest.current = request;
    setSelectedSubtitle(url);
    setSubtitleError("");
    setSubtitleUrl("");
    setSubtitleLoading(!!url);
    if (!url) {
      setSubtitleUrl("");
      return;
    }
    try {
      const { text } = await api<{ text: string }>("/subtitle", {
        signal: request.signal,
        method: "POST",
        body: JSON.stringify({ url }),
      });
      if (request.signal.aborted || subtitleRequest.current !== request) return;
      const vtt = text.trimStart().startsWith("WEBVTT")
        ? text
        : "WEBVTT\n\n" + text.replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, "$1.$2");
      setSubtitleUrl(
        URL.createObjectURL(new Blob([vtt], { type: "text/vtt" })),
      );
    } catch (e) {
      if (!request.signal.aborted) setSubtitleError((e as Error).message);
    } finally {
      if (subtitleRequest.current === request) setSubtitleLoading(false);
    }
  }
  useEffect(() => {
    subtitleRequest.current?.abort();
    setSubtitleUrl("");
    setSubtitles([]);
    setSelectedSubtitle("");
    setSubtitleLoading(false);
    setSubtitleError("");
    setLoading(true);
    setEpisodePage(0);
    activeTorrentStart.current = false;
    setStreamFailure(null);
    setError("");
    setText("");
    setComicPages([]);
    setPdfSource(null);
    setLoadProgress(null);
    loadCancelledRef.current = false;
    setJustCompleted(false);
    setChapters([]);
    setEpubToc([]);
    epubLoaderRef.current = undefined;
    setEpubPagination({ column: 0, columns: 1 });
    setStreams([]);
    setPinned([]);
    setProvider("");
    setLimit(30);
    setChecks([]);
    setPending(0);
    setStreamFilter("");
    setDirectOnly(false);
    setNativeTorrent(null);
    setStreamFailures([]);
    setTorrentFiles([]);
    setTorrentLoading(false);
    torrentRequest.current++;
    setVideo("");
    if (watchBlocked) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    const controller = new AbortController();
    loadAbortRef.current = controller;
    const signal = AbortSignal.any([
      controller.signal,
      AbortSignal.timeout(60000),
    ]);
    const onLoadProgress = (loaded: number, total: number) => {
      if (!cancelled)
        setLoadProgress((previous) =>
          previous?.loaded === loaded && previous?.total === total
            ? previous
            : { loaded, total },
        );
    };
    let urls: string[] = [];
    let disposeBook: (() => void) | undefined;
    async function load() {
      try {
        let blob =
          media.localFile || entry.offline
            ? await getFile(media.id)
            : undefined;
        signal.throwIfAborted();
        if (media.localFile && !blob)
          throw new Error(
            t("The file is missing on this device. Import it again."),
          );
        const type = media.fileType || (media.kind === "paper" ? "pdf" : "txt");
        if (!blob && media.textUrl && type === "epub") {
          const response = await fetch(media.textUrl, { signal });
          if (!response.ok)
            throw new Error(
              await readerErrorMessage(
                response,
                t("The edition could not be loaded."),
              ),
            );
          blob = await boundedBlob(response, signal, onLoadProgress);
        }
        if (blob && type === "epub") {
          const book = await openEpub(blob, { onProgress: onLoadProgress });
          if (cancelled) {
            book.dispose();
            return;
          }
          disposeBook = book.dispose;
          epubLoaderRef.current = book.loadChapter;
          setEpubToc(book.toc);
          setChapters(book.chapters);
          return;
        }
        if (blob && type === "cbz") {
          const archive = await openZipBlob(blob);
          signal.throwIfAborted();
          const sorted = archive
            .names()
            .filter((n) => /\.(jpe?g|png|webp|gif)$/i.test(n))
            .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
          if (!sorted.length)
            throw new Error(
              t("This comic archive contains no supported page images."),
            );
          // Streaming archive: entries are sliced from the Blob on demand and
          // object URLs are materialized only for the bounded reading window.
          const assets: ComicPageAsset[] = sorted.map((n) => {
            const lower = n.toLowerCase();
            return {
              name: n,
              type: lower.endsWith(".png")
                ? "image/png"
                : lower.endsWith(".webp")
                  ? "image/webp"
                  : lower.endsWith(".gif")
                    ? "image/gif"
                    : "image/jpeg",
              load: () => archive.read(n),
            };
          });
          if (!cancelled) setComicPages(assets);
          return;
        }
        if (blob && type === "pdf") {
          // Hand pdf.js the bytes directly. The previous path kept the blob
          // behind an object URL and then fetched a second ArrayBuffer copy.
          const data = await blob.arrayBuffer();
          signal.throwIfAborted();
          if (!cancelled) setPdfSource({ data });
          return;
        }
        if (blob && ["mp4", "webm"].includes(type)) {
          const url = URL.createObjectURL(blob);
          urls.push(url);
          if (!cancelled) setVideo(url);
          return;
        }
        if (blob) {
          const content = await blob.text();
          if (!content.trim())
            throw new Error(t("This reading file is empty."));
          if (!cancelled) setText(content);
          return;
        }
        if (media.textUrl) {
          if (type === "pdf") {
            if (!isSameOriginApiUrl(media.textUrl)) {
              if (!cancelled) setPdfSource({ url: media.textUrl });
              return;
            }
            const response = await fetch(media.textUrl, { signal });
            if (!response.ok)
              throw new Error(
                await readerErrorMessage(
                  response,
                  t("The reading file is unavailable."),
                ),
              );
            const contentType = (
              response.headers.get("content-type") || ""
            ).toLowerCase();
            if (/json|xhtml|text\/html|application\/xml|text\/xml/i.test(contentType))
              throw new Error(
                await readerErrorMessage(
                  response,
                  t("The reading file is unavailable."),
                ),
              );
            const pdfBlob = await boundedBlob(response, signal, onLoadProgress);
            const data = await pdfBlob.arrayBuffer();
            signal.throwIfAborted();
            if (!cancelled) setPdfSource({ data });
            return;
          }
          const r = await fetch(media.textUrl, { signal });
          if (!r.ok)
            throw new Error(
              await readerErrorMessage(r, t("The reading file is unavailable.")),
            );
          const content = await (
            await boundedBlob(r, signal, onLoadProgress)
          ).text();
          if (!content.trim())
            throw new Error(t("This reading file is empty."));
          if (!cancelled) setText(content);
          return;
        }
        if (
          media.kind === "anime" ||
          media.kind === "movie" ||
          media.kind === "series"
        ) {
          let streamMediaNow = streamMedia;
          if (isKitsu) {
            const count = Math.min(3000, media.total || 1);
            const list = Array.from({ length: count }, (_, i) => ({
              id: episodeStreamId(media.sourceId!, 1, i + 1),
              season: 1,
              episode: i + 1,
            }));
            setEpisodes(list);
            if (!episodeFilter.episode) return;
            if (!list.some((v) => v.id === episodeFilter.episode))
              throw Error(
                t(
                  "That episode doesn’t belong to this edition. Choose an episode from the list.",
                ),
              );
          } else if (!media.sourceId && needsStreamIdMapping(media)) {
            // mal:anime:1735 means nothing to a stream addon. Map it to the
            // IMDb id the addon declares before asking for streams.
            const mal = malAnimeId(media.id);
            if (!mal)
              throw Error(
                t(
                  "No stream source can search this identifier ({id}). Open an IMDb or Kitsu edition instead.",
                  { id: media.sourceId || media.id },
                ),
              );
            const mapping = await resolveStreamId(mal, signal);
            signal.throwIfAborted();
            app.update(media.id, {
              media: {
                ...media,
                sourceId: mapping.id,
                sourceType: mapping.type,
              },
            });
            streamMediaNow = {
              ...streamMedia,
              sourceId: episodeFilter.episode || mapping.id,
              sourceType: mapping.type,
            };
          }
          if (!episodeFilter.episode && media.kind !== "movie") {
            const first = await firstEpisode(streamMediaNow, signal);
            if (!cancelled && first) {
              setEpisodeFilter({ episode: first });
              return;
            }
          }
          const target = streamTarget(streamMediaNow);
          const candidates = addons.filter((a) =>
            supportsResource(a, "stream", target.type, target.id),
          );
          if (!candidates.length)
            throw Error(
              unsupportedStreamIdMessage(
                target.id,
                declaredIdPrefixes(addons, "stream", target.type),
              ),
            );
          setPending(candidates.length);
          let found = 0,
            failed = 0;
          const zero: string[] = [];
          await streamSearch(
            candidates,
            (a) => addonStreams(a, streamMediaNow, signal),
            controller.signal,
            (result) => {
              setPending(result.remaining);
              setChecks((v) => [
                ...v,
                {
                  name: result.source.name,
                  elapsed: result.elapsed,
                  count: result.streams.length,
                  outcome: result.outcome,
                  detail:
                    result.outcome === "ok"
                      ? t("{count} results", {
                          count: result.streams.length,
                        })
                      : streamOutcomeText(
                          result.outcome,
                          result.source.name,
                          target.id,
                        ),
                },
              ]);
              if (result.outcome === "empty") {
                // A source that answers with zero streams is reported per source
                // in the checks list; it is not an unavailable source.
                zero.push(result.source.name);
              }
              if (result.error) {
                failed++;
                setStreamFailures((previous) => [
                  ...previous,
                  result.source.name + ": " + result.error,
                ]);
              }
              if (result.streams.length) {
                found += result.streams.length;
                setStreams((previous) => previous.concat(result.streams));
                setLoading(false);
                if (autoPlayNext.current) {
                  const preferred = readPreferredRelease(media.id);
                  if (preferred) {
                    const match = result.streams
                      .map((stream) => ({
                        stream,
                        score: releaseMatchScore(stream, preferred),
                      }))
                      .filter(
                        (item) =>
                          item.score >= 80 &&
                          (item.stream.url || item.stream.infoHash),
                      )
                      .sort((a, b) => b.score - a.score)[0]?.stream;
                    if (match) {
                      autoPlayNext.current = false;
                      rememberRelease(media.id, match);
                      setPreferredFingerprint(releaseFingerprint(match));
                      if (match.url && /^https:\/\//.test(match.url)) {
                        setError("");
                        setVideo(match.url);
                      } else if (match.infoHash) {
                        void startTorrent(match);
                      }
                    }
                  }
                }
              }
            },
          );
          if (!cancelled && autoPlayNext.current) autoPlayNext.current = false;
          if (!found && !failed && !cancelled && candidates.length)
            throw new Error(
              zero.length
                ? target.type === "movie"
                  ? t("{sources} returned zero streams for {id}.", {
                      sources: zero.join(", "),
                      id: target.id,
                    })
                  : t(
                      "{sources} returned zero streams for {id}. Try another episode.",
                      { sources: zero.join(", "), id: target.id },
                    )
                : t(
                    "No streams found. Add a compatible Stremio stream addon in Sources, or import a video file.",
                  ),
            );
          return;
        }
        throw new Error(
          t(
            "This source provides metadata. Open the source to find an edition, or import a file you own.",
          ),
        );
      } catch (e) {
        if (!cancelled) {
          setError(
            loadCancelledRef.current
              ? t("Loading cancelled.")
              : (e as Error).message,
          );
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
          setLoadProgress(null);
        }
      }
    }
    load();
    return () => {
      cancelled = true;
      controller.abort();
      if (loadAbortRef.current === controller) loadAbortRef.current = null;
      subtitleRequest.current?.abort();
      torrentRequest.current++;
      urls.forEach(URL.revokeObjectURL);
      disposeBook?.();
    };
  }, [media.id, retry, episodeFilter.episode]);
  useEffect(
    () => () => {
      // Keep the torrent swarm alive across episode changes (same-hash reuse)
      // and only tear it down when leaving the title.
      void nativeStream?.stopTorrent?.();
    },
    [media.id],
  );
  useEffect(() => {
    try {
      localStorage.setItem("mochi.epub.layout", epubLayout);
    } catch {}
  }, [epubLayout]);
  const book = useMemo(() => paginate(text), [text]);
  const textPages = book.starts.length;
  const textFrame = useRef<HTMLDivElement>(null);
  const textPageRef = useRef(page);
  textPageRef.current = page;
  const step =
    comicPages.length && wide && app.prefs.comicSpreads ? 2 : 1;
  useLayoutEffect(() => {
    const length = text ? textPages : comicPages.length || chapters.length;
    if (length)
      setPage(
        pageAnchor(
          text && entry.position?.page !== undefined
            ? pageForOffset(
                book.starts,
                entry.position.textOffset ?? entry.position.page * 5000,
              )
            : (entry.position?.page ??
                (entry.progress > 0
                  ? Math.floor((entry.progress / media.total) * length)
                  : (book.chapters[0]?.page ?? 0))),
          length,
          step,
        ),
      );
  }, [text, comicPages.length, chapters.length]);
  useLayoutEffect(() => {
    if (!text || !textFrame.current) return;
    const node = textFrame.current;
    const pos = entry.position;
    const destination =
      pos?.page !== undefined
        ? pageForOffset(book.starts, pos.textOffset ?? pos.page * 5000)
        : null;
    if (destination !== null && destination !== page) return;
    if (destination === page) {
      node.scrollTop = pos?.scroll || 0;
      if (pos?.textOffset === undefined)
        app.update(media.id, {
          position: {
            kind: "file",
            page,
            textOffset: book.starts[page],
            scroll: node.scrollTop,
          },
        });
    } else if (destination === null && page === 0) {
      node.scrollTop = 0;
    }
  }, [text, page]);
  useEffect(() => {
    if (!text || !textFrame.current) return;
    const node = textFrame.current;
    let timer = 0;
    let lastScroll = node.scrollTop;
    const persist = (
      targetPage = textPageRef.current,
      scroll = node.scrollTop,
    ) => {
      const offset = book.starts[targetPage];
      if (offset === undefined) return;
      app.update(media.id, (latest) =>
        latest.position?.page !== undefined &&
        latest.position.page !== targetPage
          ? {}
          : {
              position: {
                ...latest.position,
                kind: "file",
                page: targetPage,
                textOffset: offset,
                scroll,
              },
            },
      );
    };
    const onScroll = () => {
      lastScroll = node.scrollTop;
      if (timer) return;
      timer = window.setTimeout(() => {
        timer = 0;
        persist(textPageRef.current, lastScroll);
      }, 180);
    };
    const onPageHide = () => persist(textPageRef.current, lastScroll);
    node.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("pagehide", onPageHide);
    return () => {
      node.removeEventListener("scroll", onScroll);
      window.removeEventListener("pagehide", onPageHide);
      if (timer) window.clearTimeout(timer);
      persist(
        textPageRef.current,
        node.isConnected ? node.scrollTop : lastScroll,
      );
    };
  }, [text, book.starts, media.id]);
  const max =
    pdfTotal ||
    comicPages.length ||
    textPages ||
    chapters.length ||
    media.total;
  const epubPaginated = chapters.length > 0 && epubLayout === "pages";
  function reportProgress(value: number) {
    const total = Math.max(0, Number(media.total) || 0);
    if (!(total > 0) || !Number.isFinite(value)) return;
    onProgress(clampProgress(value, total));
  }
  function progressForPage(target: number) {
    return epubPaginated
      ? target / Math.max(1, chapters.length)
      : (target + step) / Math.max(1, max);
  }
  const moveTo = (target: number) => {
    const next = pageAnchor(target, max, step);
    if (next === page) return;
    if (textFrame.current) textFrame.current.scrollTop = 0;
    textPageRef.current = next;
    setPage(next);
    app.update(media.id, {
      position: {
        kind: "file",
        page: next,
        textOffset: book.starts[next],
        scroll: 0,
      },
    });
    reportProgress(progressForPage(next) * media.total);
  };
  const move = (direction: number) => moveTo(page + direction * step);
  const stepReading = (direction: number) => {
    if (epubPaginated && epubNavigation.current) {
      epubNavigation.current.step(direction);
      return;
    }
    move(direction);
  };
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.readerSurface = isVideo ? "theater" : "paper";
    const meta = document.querySelector('meta[name="theme-color"]');
    const appearance = readerBarAppearance({
      surface: isVideo ? "theater" : "paper",
      theme: app.prefs.theme,
    });
    if (meta) meta.setAttribute("content", appearance.backgroundColor);
    return () => {
      if (root.dataset.readerSurface === "theater")
        root.dataset.readerSurface = "paper";
      const themeColors: Record<string, string> = {
        sakura: "#fcfafb",
        matcha: "#fafbf7",
        lavender: "#faf9fd",
        midnight: "#24222c",
      };
      if (meta)
        meta.setAttribute(
          "content",
          themeColors[app.prefs.theme] || "#fcfafb",
        );
    };
  }, [isVideo, app.prefs.theme]);
  const bookSurface = isVideo ? "theater" : "paper";
  const barAppearance = readerBarAppearance({
    surface: bookSurface,
    theme: app.prefs.theme,
  });
  function applyNativeImmersive(enabled: boolean) {
    if (!nativeImmersive) return;
    nativeImmersiveAppliedRef.current = enabled;
    if (enabled) {
      void setNativeImmersive({
        enabled: true,
        lightBars: barAppearance.lightBars,
        backgroundColor: barAppearance.backgroundColor,
      });
    } else {
      void setNativeImmersive({
        enabled: false,
        lightBars: barAppearance.lightBars,
        backgroundColor: "",
      });
    }
  }
  useEffect(() => {
    if (!nativeImmersive) return;
    void setNativeImmersive({
      enabled: nativeImmersiveAppliedRef.current,
      lightBars: barAppearance.lightBars,
      backgroundColor: nativeImmersiveAppliedRef.current
        ? barAppearance.backgroundColor
        : "",
    });
  }, [nativeImmersive, app.prefs.theme, isVideo]);
  const toggleImmersive = (force?: boolean) => {
    const next = force ?? !immersive;
    setReadingSettings(false);
    if (next) {
      setImmersive(true);
      readerRoot.current?.focus();
      if (nativeImmersive) {
        applyNativeImmersive(true);
      } else if (readerRoot.current?.requestFullscreen) {
        void readerRoot.current.requestFullscreen().catch(() => {});
      }
      app.toast(
        t(
          "Immersive reading · tap the top edge or press Escape to show controls.",
        ),
      );
    } else {
      setImmersive(false);
      if (nativeImmersive) {
        applyNativeImmersive(false);
      } else if (document.fullscreenElement) {
        void document.exitFullscreen().catch(() => {});
      }
    }
  };
  // Touch/pen page turns for the TXT reader. Vertical scrolling stays native;
  // only a dominant horizontal swipe or an edge tap outside a selection turns.
  const onTextPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse" || isInteractiveTarget(event.target)) {
      textPointer.current = null;
      return;
    }
    textPointer.current = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      time: performance.now(),
    };
  };
  const onTextPointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    const start = textPointer.current;
    if (!start || start.id !== event.pointerId) return;
    textPointer.current = null;
    if (event.pointerType === "mouse") return;
    if (hasActiveSelection(window.getSelection())) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    const elapsed = performance.now() - start.time;
    const swipe = swipeStep({ dx, dy, elapsedMs: elapsed, direction: "ltr" });
    if (swipe) {
      stepReading(swipe);
      return;
    }
    if (isTapGesture({ dx, dy, elapsedMs: elapsed })) {
      const rect = event.currentTarget.getBoundingClientRect();
      const ratio = (event.clientX - rect.left) / Math.max(1, rect.width);
      const step = tapZoneStep({ xRatio: ratio, direction: "ltr" });
      if (step) stepReading(step);
    }
  };
  useEffect(() => {
    if (isVideo || loading || error) return;
    const canNext =
      epubPaginated
        ? !(page + 1 >= chapters.length &&
            epubPagination.column >= epubPagination.columns - 1)
        : page + step < max;
    const canPrevious =
      epubPaginated
        ? !(page <= 0 && epubPagination.column <= 0)
        : page > 0;
    const key = (e: KeyboardEvent) => {
      if (
        e.altKey ||
        e.ctrlKey ||
        e.metaKey ||
        (e.target instanceof HTMLElement &&
          e.target.closest("input,textarea,select,[contenteditable='true']"))
      )
        return;
      if (readingSettings || commentsOpen) return;
      const action = readerKeyAction(e.key, {
        mode: "paged",
        direction: "ltr",
        canNext,
        canPrevious,
      });
      if (!action) return;
      if (
        e.key === " " &&
        e.target instanceof Element &&
        e.target.closest("button,a[href],summary,[role='button'],[role='link']")
      )
        return;
      if (action === "immersive") {
        e.preventDefault();
        toggleImmersive();
      } else if (action === "first") {
        e.preventDefault();
        moveTo(0);
      } else if (action === "last") {
        e.preventDefault();
        moveTo(Math.max(0, max - 1));
      } else if (action === "shortcuts") {
        e.preventDefault();
        setShortcutsOpen((value) => !value);
      } else if (action === "next") {
        if (text && !immersive && e.key === "PageDown") return;
        e.preventDefault();
        stepReading(1);
      } else if (action === "previous") {
        if (text && !immersive && e.key === "PageUp") return;
        e.preventDefault();
        stepReading(-1);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [
    immersive,
    isVideo,
    page,
    max,
    step,
    loading,
    error,
    text,
    epubLayout,
    chapters.length,
    epubPagination.column,
    epubPagination.columns,
    readingSettings,
    commentsOpen,
    shortcutsOpen,
  ]);
  const filtering = streamFilter.trim().toLowerCase();
  const ranked = useMemo(() => {
    const ordered = rankStreams(streams, order, preferredFingerprint);
    if (!pinned.length) return ordered;
    const frozen = new Set(pinned);
    return [...pinned, ...ordered.filter((s) => !frozen.has(s))];
  }, [streams, pinned, order, preferredFingerprint]);
  const rememberStream = (s: Stream) => {
    rememberRelease(media.id, s);
    setPreferredFingerprint(releaseFingerprint(s));
  };
  function chooseStream(s: Stream | undefined) {
    if (!s) return;
    if (s.url && /^https:\/\//.test(s.url)) {
      rememberStream(s);
      setError("");
      setVideo(s.url);
      return;
    }
    if (s.infoHash && nativeStream?.streamTorrent) {
      rememberStream(s);
      void startTorrent(s);
      return;
    }
    if (s.externalUrl && /^https:\/\//.test(s.externalUrl))
      window.open(s.externalUrl, "_blank", "noopener,noreferrer");
  }
  const streamKeys = useMemo(
    () => new Map(streams.map((s, i) => [s, i])),
    [streams],
  );
  const shown = ranked.filter((s) => {
    if (provider && provider !== s.mochiAddonId) return false;
    if (directOnly && !/^https:\/\//.test(s.url || "")) return false;
    if (!filtering) return true;
    const release = releaseDetails(s);
    return [
      s.name,
      s.title,
      s.description,
      s.behaviorHints?.filename,
      s.mochiAddonName,
      release.badges.join(" "),
      release.codecLabel,
      release.audio,
      release.releaseGroup,
      release.resolutionLabel,
    ]
      .join(" ")
      .toLowerCase()
      .includes(filtering);
  });
  function cachedNativeSubtitles(): Subtitle[] | null {
    if (subtitles.length > 0) return subtitles;
    return nativeSubtitleCache.current?.key === playbackKey
      ? nativeSubtitleCache.current.tracks
      : null;
  }
  async function fetchSubtitleTracksForNative(): Promise<Subtitle[]> {
    const cached = cachedNativeSubtitles();
    if (cached) return cached;
    const target = streamTarget(streamMedia);
    const sources = addons.filter((a) =>
      supportsResource(a, "subtitles", target.type, target.id),
    );
    if (!sources.length) {
      nativeSubtitleCache.current = { key: playbackKey, tracks: [] };
      return [];
    }
    const seen = new Set<string>();
    const tracks: Subtitle[] = [];
    const results = await Promise.allSettled(
      sources.map(async (a) => {
        const controller = new AbortController();
        const timer = window.setTimeout(() => controller.abort(), 3500);
        try {
          const d = await api<{ subtitles: unknown }>("/addons/resource", {
            method: "POST",
            signal: controller.signal,
            body: JSON.stringify({
              endpoint: a.endpoint,
              resource: "subtitles",
              ...target,
            }),
          });
          return subtitleChoices(d.subtitles, a.name, seen);
        } finally {
          window.clearTimeout(timer);
        }
      }),
    );
    let fulfilled = false;
    for (const result of results)
      if (result.status === "fulfilled") {
        fulfilled = true;
        tracks.push(...result.value);
      }
    // Cache successful lookups so reopening the native player does not wait on
    // another addon round-trip. Failed lookups stay uncached for a later retry.
    if (fulfilled)
      nativeSubtitleCache.current = { key: playbackKey, tracks };
    return tracks;
  }
  async function startTorrent(s: Stream) {
    if (activeTorrentStart.current || !nativeStream?.streamTorrent || !s.infoHash) return;
    rememberStream(s);
    const started = performance.now();
    const request = ++torrentRequest.current;
    activeTorrentStart.current = true;
    setTorrentLoading(true);
    setStreamFailure(null);
    let stage: PlaybackFailure["stage"] = "torrent-metadata";
    let fileCount: number | undefined;
    try {
      const d = await nativeStream.streamTorrent(s.infoHash);
      if (request !== torrentRequest.current) return;
      stage = "file-selection";
      fileCount = d.files.length;
      if (!fileCount) throw Error("No video files");
      const files = d.files.map((f) => ({
        index: f.index,
        name: f.name,
        url:
          d.base +
          "/api/native-torrent/stream?token=" +
          d.token +
          "&index=" +
          f.index,
      }));
      const selected = selectTorrentFile(
        files,
        s.fileIdx,
        s.behaviorHints?.filename,
      );
      if (!selected) {
        if (nativeStream?.playTorrent)
          setNativeTorrent({
            token: d.token,
            index: -1,
            files: d.files,
            key: playbackKey,
          });
        else setTorrentFiles(files);
        return;
      }
      if (nativeStream?.playTorrent) {
        const nativeSubtitleTracks = await fetchSubtitleTracksForNative();
        if (request !== torrentRequest.current) return;
        setNativeTorrent({
          token: d.token,
          index: selected.index,
          files: d.files,
          key: playbackKey,
        });
        stage = "native-player";
        const result = await nativeStream.playTorrent(
          {
            index: selected.index,
            token: d.token,
            title: media.title,
            resume: checkpoint?.seconds || 0,
            logo: viewMedia.logo,
            background: viewMedia.background,
            subtitles: nativeSubtitleTracks.map((track) => ({
              url: track.url,
              lang: track.lang,
              label: track.label,
            })),
            positionKey: playbackKey,
          },
        );
        if (request === torrentRequest.current) {
          if (result.error) throw Error(result.error);
          savePlaybackPosition(result);
        }
      } else {
        setTorrentFiles(files);
        setVideo(selected.url);
      }
    } catch (e) {
      if (request === torrentRequest.current) {
        void nativeStream?.stopTorrent?.();
        setNativeTorrent(null);
        setStreamFailure({ stream: s, key: playbackKey, stage,
          elapsed: Math.round(performance.now() - started), fileCount,
          code: playbackFailureCode(e, stage),
        });
      }
    } finally {
      if (request === torrentRequest.current) {
        activeTorrentStart.current = false;
        setTorrentLoading(false);
      }
    }
  }
  const selecting = !video && !nativeTorrent && !torrentFiles.length;
  // A stream row can be many screens below the player. Restore the same
  // choice when changing sources, even when other providers have since replied.
  const lastChoice = useRef<number | null>(null);
  const streamList = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!isVideo) return;
    if (!selecting) {
      readerRoot.current?.focus({ preventScroll: true });
      window.scrollTo(0, 0);
    } else if (lastChoice.current !== null && streamList.current) {
      const index = lastChoice.current;
      const row = streamList.current.querySelector<HTMLElement>(
        '[data-choice="' + index + '"]',
      );
      row?.scrollIntoView({ block: "center" });
      row
        ?.querySelector<HTMLElement>("button, a")
        ?.focus({ preventScroll: true });
      lastChoice.current = null;
    }
  }, [isVideo, selecting]);
  const closeReader = () => {
    const v = videoRef.current;
    if (v && v.duration > 0 && !window.mochiDesktop?.prepareMedia)
      savePlaybackPosition({ seconds: v.currentTime, duration: v.duration });
    onClose();
  };
  function handleNativeBack() {
    const handled = (action: () => void) => {
      void resolveNativeBack(true);
      action();
    };
    if (document.documentElement.dataset.videoFullscreen === "true") {
      handled(() =>
        window.dispatchEvent(new Event("mochi:exit-video-fullscreen")),
      );
      return;
    }
    if (commentsOpen) {
      handled(() => setCommentsOpen(false));
      return;
    }
    if (readingSettings) {
      handled(() => setReadingSettings(false));
      return;
    }
    if (immersive) {
      handled(() => {
        setImmersive(false);
        applyNativeImmersive(false);
      });
      return;
    }
    handled(closeReader);
  }
  nativeBackHandlerRef.current = handleNativeBack;
  useEffect(() => {
    if (!nativeImmersive) return;
    nativeImmersiveAppliedRef.current = false;
    let disposed = false;
    let removeListener: (() => void) | undefined;
    void onNativeBack(() => {
      if (!disposed) nativeBackHandlerRef.current?.();
    }).then((remove) => {
      if (disposed) {
        remove();
        return;
      }
      removeListener = remove;
      void setNativeBackIntercept(true);
    });
    return () => {
      disposed = true;
      removeListener?.();
      void setNativeImmersive({
        enabled: false,
        lightBars: true,
        backgroundColor: "",
      });
      void resetNativeImmersive();
      void setNativeBackIntercept(false);
    };
  }, [nativeImmersive]);
  useEffect(() => {
    if (!nativeImmersive) return;
    if (nativeImmersiveAppliedRef.current === immersive) return;
    applyNativeImmersive(immersive);
  }, [immersive, nativeImmersive, isVideo]);
  const readerProgress =
    !isVideo && max > 0
      ? Math.min(
          100,
          Math.round(((Math.min(max, page + step)) / max) * 100),
        )
      : 0;
  const readerSubtitle = [
    t(kindLabels[media.kind]),
    chapters[page]?.title,
    !isVideo && max > 1
      ? t("{current} of {total}", { current: page + 1, total: max })
      : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const commentScope = episode
    ? episodeScope(episode.season, episode.episode)
    : "work";
  const isComplete =
    media.total > 0 && (justCompleted || entry.progress >= media.total);
  const bookEnd =
    !isVideo &&
    !loading &&
    !error &&
    max > 0 &&
    (epubPaginated
      ? page + 1 >= chapters.length &&
        epubPagination.column >= epubPagination.columns - 1
      : atBookEnd({ page, total: max, step }));
  const markComplete = () => {
    if (isComplete) {
      app.toast(t("Already marked complete."));
      return;
    }
    reportProgress(media.total);
    setJustCompleted(true);
    app.toast(t("Marked as complete."));
  };
  const errorVerdict = error ? failureVerdict(error) : null;
  const errorRecovery = error
    ? recoverySuggestions({
        error,
        sourceName: media.source,
        hasSourceUrl: Boolean(media.url && /^https:\/\//i.test(media.url)),
        hasEditions: ["book", "paper", "manga"].includes(media.kind),
        online: app.online,
      })
    : [];
  return (
    <main
      id="main-content"
      tabIndex={-1}
      ref={readerRoot}
      className={
        "immersive-reader file-reader" +
        (isVideo ? " theater" : " book-room") +
        (immersive ? " chrome-hidden" : "")
      }
    >
      <header className="immersive-header">
        <button
          className="icon-button"
          aria-label={backLabel}
          onClick={closeReader}
        >
          <ArrowLeft size={20} />
        </button>
        <div className="reader-title">
          <h1>{media.title}</h1>
          {readerSubtitle && <span>{readerSubtitle}</span>}
        </div>
        {isVideo &&
          selecting &&
            !media.localFile &&
            !watchBlocked && (
              <button
                className="text-link"
                onClick={() => app.navigate("/sources")}
              >
                {t("Sources & addons")}
            </button>
          )}
        {!isVideo && (
          <button
            className="icon-button"
            aria-label={t("Fullscreen reader")}
            aria-pressed={immersive}
            onClick={() => toggleImmersive(true)}
          >
            <Maximize size={20} />
          </button>
        )}
        {!isVideo && (
          <button
            className="icon-button"
            aria-label={t("Reader comments")}
            aria-expanded={commentsOpen}
            disabled={loading || !!error}
            onClick={() => {
              setReadingSettings(false);
              setCommentsOpen(true);
            }}
          >
            <MessageCircle size={20} />
          </button>
        )}
        {typography && (
          <button
            ref={settingsButtonRef}
            className="icon-button"
            aria-label={t("Reading settings")}
            aria-haspopup="dialog"
            aria-expanded={readingSettings}
            onClick={() => setReadingSettings((v) => !v)}
          >
            <Settings2 size={20} />
          </button>
        )}
        {!isVideo && (
          <div className="reader-progress" aria-hidden="true">
            <span style={{ width: readerProgress + "%" }} />
          </div>
        )}
      </header>
      {typography && readingSettings && (
        <ReadingSettingsSheet
          triggerRef={settingsButtonRef}
          font={font}
          setFont={setFont}
          chapters={chapters}
          epubLayout={epubLayout}
          setEpubLayout={setEpubLayout}
          onClose={() => setReadingSettings(false)}
        />
      )}
      {immersive && (
        <button
          className="reader-tap-zone"
          aria-label={t("Show reader controls")}
          onClick={() => {
            setImmersive(false);
            applyNativeImmersive(false);
          }}
        />
      )}
      <div className="file-reader-content">
        {watchBlocked ? (
          <section
            className="reader-notice"
            role="region"
            aria-labelledby="watch-in-apps-heading"
          >
            <Play size={35} aria-hidden="true" />
            <h3 id="watch-in-apps-heading">{t("Watch in the Mochi apps")}</h3>
            <p>
              {t(
                "Mochi’s web app is the reader for manga, books and files you imported here. Films and anime play in Mochi Desktop, Mochi for Android and Mochi for iOS.",
              )}
            </p>
            <div className="row">
              <button
                className="button primary"
                onClick={() => app.navigate("/guide")}
              >
                {t("Read the guide")}
              </button>
            </div>
          </section>
          ) : isVideo && selecting && !media.localFile ? (
          <section className="screening">
            <Cover media={media} />
            <div>
              <small>
                {[
                  t(kindLabels[media.kind]),
                  media.year,
                  episode &&
                    t("S{season} · E{episode}", {
                      season: episode.season,
                      episode: episode.episode,
                    }),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </small>
              <h2>{media.title}</h2>
              <p>{episode?.title || media.tags.slice(0, 3).join(" · ")}</p>
            </div>
          </section>
        ) : isVideo && video && !torrentFiles.length && streams.length > 0 ? (
          <div className="reader-toolbar">
            <span>
              <Play size={16} /> {video ? t("Now playing") : t("Watch")}
            </span>
            {streams.length > 0 && !nativeTorrent && !torrentFiles.length && (
              <button
                className="button"
                onClick={() => {
                  subtitleRequest.current?.abort();
                  setVideo("");
                  setSubtitleUrl("");
                }}
              >
                {t("Change stream")}
              </button>
            )}
          </div>
        ) : null}
        {chapters.length > 0 && !immersive && (
          <div className="reader-chapter-bar">
            <label>
              <BookOpen size={15} aria-hidden="true" />
              <span>{t("Book chapter")}</span>
              <select
                aria-label={t("Choose book chapter")}
                value={page}
                onChange={(e) => move(Number(e.target.value) - page)}
              >
                {chapters.map((chapter, index) => (
                  <option key={index} value={index}>
                    {index + 1} · {chapter.title}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
        {episodeError && !video && !nativeTorrent && (
          <div className="error-box" role="status">
            {t("No episode list was available for this edition.")}{" "}
            <button className="button" onClick={() => setRetry((v) => v + 1)}>
              {t("Retry episode list")}
            </button>{" "}
            <button
              className="button"
              onClick={() => app.navigate(editionSearchPath(media))}
            >
              {t("Find another edition")}
            </button>
          </div>
        )}
        {episodes.length > 0 && (
          <div className="episode-bar">
            <label className="field-label">
              {t("Episode")}
              <select
                aria-label={t("Choose episode to watch")}
                value={episodeFilter.episode}
                onChange={(e) => setEpisodeFilter({ episode: e.target.value })}
              >
                <option value="">
                  {isKitsu
                    ? t("Choose an episode")
                    : t("Whole-series streams")}
                </option>
                {episodes.map((e) => (
                  <option key={e.id} value={e.id}>
                    {t("Season {season} · Episode {episode}", {
                      season: e.season,
                      episode: e.episode,
                    })}
                    {e.title ? " · " + e.title : ""}
                  </option>
                ))}
              </select>
            </label>
            {episodeIndex > 0 && (
              <button
                className="button"
                onClick={() =>
                  setEpisodeFilter({ episode: episodes[episodeIndex - 1].id })
                }
              >
                {t("Previous episode")}
              </button>
            )}
            {episodeIndex < episodes.length - 1 && (
              <button
                className="button primary"
                onClick={() =>
                  setEpisodeFilter({ episode: episodes[episodeIndex + 1].id })
                }
              >
                {episodeIndex < 0
                  ? t("Start episode {number}", {
                      number: episodes[0].episode,
                    })
                  : t("Next episode")}
              </button>
            )}
          </div>
        )}
        {episodes.length > 0 && !episodeFilter.episode && selecting && (
          <section
            className="episode-picker"
            aria-label={t("Episode shortcuts")}
          >
            <div className="shelf-options">
              <h2>{t("Pick an episode")}</h2>
              {episodes.length > 12 && (
                <select
                  aria-label={t("Episode range")}
                  value={episodePage}
                  onChange={(e) => setEpisodePage(Number(e.target.value))}
                >
                  {Array.from(
                    { length: Math.ceil(episodes.length / 12) },
                    (_, i) => (
                      <option value={i} key={i}>
                        {t("{start}–{end} of {total}", {
                          start: i * 12 + 1,
                          end: Math.min(i * 12 + 12, episodes.length),
                          total: episodes.length,
                        })}
                      </option>
                    ),
                  )}
                </select>
              )}
            </div>
            <div className="episode-tiles">
              {episodes
                .slice(episodePage * 12, episodePage * 12 + 12)
                .map((e) => (
                  <button
                    key={e.id}
                    onClick={() => setEpisodeFilter({ episode: e.id })}
                  >
                    <Play size={15} fill="currentColor" />
                    <span>
                      <strong>
                        {t("S{season} · E{episode}", {
                          season: e.season,
                          episode: e.episode,
                        })}
                      </strong>
                      {e.title && <small>{e.title}</small>}
                    </span>
                  </button>
                ))}
            </div>
          </section>
        )}
        {loading && (
          <MediaLoadingScreen
            media={viewMedia}
            label={
              isVideo
                ? t("Finding streams…")
                : loadProgress &&
                    loadProgress.total > 0 &&
                    loadProgress.loaded < loadProgress.total
                  ? t("Preparing your reading file… {percent}%", {
                      percent: Math.round(
                        (loadProgress.loaded / loadProgress.total) * 100,
                      ),
                    })
                  : t("Preparing your reading file…")
            }
            onCancel={
              !isVideo
                ? () => {
                    loadCancelledRef.current = true;
                    loadAbortRef.current?.abort();
                  }
                : undefined
            }
          />
        )}
        {text && !immersive && (
          <BookTools
            text={text}
            starts={book.starts}
            page={page}
            jump={(p) => move(p - page)}
          />
        )}
        {text && book.chapters.length > 0 && !immersive && (
          <label className="book-jump">
            {t("Jump to")}
            <select
              aria-label={t("Choose text chapter")}
              value={book.chapters.reduce(
                (prev, c) => (c.page <= page ? c.page : prev),
                0,
              )}
              onChange={(e) => move(Number(e.target.value) - page)}
            >
              {book.chapters[0].page > 0 && (
                <option value={0}>{t("Front matter")}</option>
              )}
              {book.chapters.map((c) => (
                <option key={c.page} value={c.page}>
                  {c.title}
                </option>
              ))}
            </select>
          </label>
        )}
        {chapters.length > 0 && (
          <EpubBook
            chapters={chapters}
            page={page}
            font={font}
            mediaId={media.id}
            layout={epubLayout}
            columns={wide ? 2 : 1}
            navigationRef={epubNavigation}
            loadChapter={epubLoaderRef.current}
            toc={epubToc}
            onChapterLoaded={(index, loaded) => {
              setChapters((previous) =>
                previous[index]?.html === loaded.html
                  ? previous
                  : previous.map((chapter, i) =>
                      i === index ? { ...chapter, ...loaded } : chapter,
                    ),
              );
            }}
            onPaginationChange={setEpubPagination}
            onColumnChange={(column, columns) => {
              setEpubPagination({ column, columns });
              if (epubLayout === "pages" && chapters.length)
                reportProgress(
                  ((page + (column + 1) / Math.max(1, columns)) /
                    chapters.length) *
                    media.total,
                );
            }}
            onPage={(next) => {
              const clamped = Math.max(
                0,
                Math.min(chapters.length - 1, next),
              );
              setPage(clamped);
              // The anchor is refreshed by EpubBook as it opens the chapter;
              // keep whatever reference is current here.
              app.update(media.id, (latest) => ({
                position: {
                  ...latest.position,
                  kind: "file",
                  page: clamped,
                  scroll: 0,
                },
              }));
              if (chapters.length)
                reportProgress(
                  (epubLayout === "pages"
                    ? clamped / chapters.length
                    : (clamped + 1) / chapters.length) * media.total,
                );
            }}
          />
        )}
        {text && (
          <div
            className="text-reader"
            ref={textFrame}
            tabIndex={0}
            aria-label={t("Book text")}
            role="region"
            onPointerDown={onTextPointerDown}
            onPointerUp={onTextPointerUp}
            onPointerCancel={() => {
              textPointer.current = null;
            }}
            style={{
              fontSize: font,
              lineHeight: app.prefs.readingLineHeight,
              maxWidth: app.prefs.readingWidth,
              fontFamily:
                app.prefs.readingFont === "serif"
                  ? "Georgia,serif"
                  : "system-ui,sans-serif",
              letterSpacing:
                app.prefs.readingFont === "dyslexic" ? ".06em" : undefined,
            }}
          >
            {text.slice(book.starts[page] ?? 0, book.starts[page + 1])}
          </div>
        )}
        {comicPages.length > 0 && (
          <ComicReader
            pages={comicPages}
            page={page}
            mediaId={media.id}
            immersive={immersive}
            wide={wide}
            onPage={(next) => {
              setPage(next);
              app.update(media.id, (latest) => ({
                position: { ...latest.position, kind: "file", page: next },
              }));
              reportProgress(
                ((next + 1) / Math.max(1, comicPages.length)) * media.total,
              );
            }}
          />
        )}
        {pdfSource && (
          <PdfBook
            url={"url" in pdfSource ? pdfSource.url : undefined}
            data={"data" in pdfSource ? pdfSource.data : undefined}
            page={page}
            mediaId={media.id}
            onTotal={setPdfTotal}
            onPage={(p) => {
              const next = Math.max(0, Math.floor(p));
              setPage(next);
              app.update(media.id, (latest) => ({
                position: { ...latest.position, kind: "file", page: next },
              }));
              const pages =
                pdfTotal > 0 ? pdfTotal : Math.max(next + 1, 1);
              reportProgress(((next + 1) / pages) * media.total);
            }}
          />
        )}
        {error && (
          <div className="reader-notice" role="alert">
            <BookOpen size={35} />
            <h3>
              {isVideo
                ? t("Playback unavailable")
                : t("Couldn’t open this edition")}
            </h3>
            <p>{error}</p>
            {errorVerdict && errorVerdict.state !== "healthy" && (
              <p className="recovery-health" role="status">
                {errorVerdict.state === "degraded"
                  ? t("Source degraded ({reason})", {
                      reason: errorVerdict.reason,
                    })
                  : t("Source unavailable ({reason})", {
                      reason: errorVerdict.reason,
                    })}{" "}
                —{" "}
                {errorVerdict.message ||
                  t("the source did not answer cleanly")}
              </p>
            )}
            <div className="row reader-recovery-actions">
              <button
                className="button"
                onClick={() => setRetry((v) => v + 1)}
              >
                {t("Retry loading")}
              </button>
              {["book", "paper"].includes(media.kind) && (
                <button
                  className="button"
                  onClick={() => app.navigate(editionSearchPath(media))}
                >
                  {t("Find another edition")}
                </button>
              )}
              {isVideo && (
                <>
                  <button
                    className="button"
                    onClick={() => app.navigate("/sources")}
                  >
                    {t("Choose sources")}
                  </button>
                  <button
                    className="button"
                    onClick={() => app.navigate("/workbench")}
                  >
                    {t("Check source health")}
                  </button>
                </>
              )}
              {!isVideo && media.kind === "manga" && (
                <button
                  className="button"
                  onClick={() => app.navigate("/workbench")}
                >
                  {t("Check source health")}
                </button>
              )}
              {media.url && /^https:\/\//i.test(media.url) && (
                <a
                  className="button primary"
                  href={media.url}
                  target="_blank"
                  rel="noreferrer"
                >
                  {t("Open source")} <ExternalLink size={16} />
                </a>
              )}
            </div>
            {errorRecovery.length > 0 && (
              <ul className="recovery-suggestions">
                {errorRecovery.slice(0, 3).map((item) => (
                  <li key={item.action + item.label}>
                    <strong>{t(item.label)}</strong> — {t(item.detail)}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        {torrentFiles.length > 0 && (
          <label>
            {t("Video file")}
            <select
              aria-label={t("Torrent video file")}
              value={video}
              onChange={(e) => setVideo(e.target.value)}
            >
              {!video && (
                <option value="" disabled>
                  {t("Choose the episode or film…")}
                </option>
              )}
              {torrentFiles.map((f) => (
                <option key={f.url} value={f.url}>
                  {f.name}
                </option>
              ))}
            </select>
            <button
              className="button"
              onClick={() => {
                void nativeStream?.stopTorrent?.();
                setVideo("");
                setTorrentFiles([]);
              }}
            >
              {t("Stop torrent")}
            </button>
          </label>
        )}
        {nativeTorrent?.key === playbackKey && nativeStream?.playTorrent && (
          <div className="stream-note">
            <p>{t("Mochi Stream · on-device playback")}</p>
            <label className="field-label">
              {t("Video file")}
              <select
                value={nativeTorrent.index}
                onChange={(e) =>
                  setNativeTorrent({
                    ...nativeTorrent,
                    index: Number(e.target.value),
                  })
                }
              >
                {nativeTorrent.index === -1 && (
                  <option value={-1} disabled>
                    {t("Choose the episode or film…")}
                  </option>
                )}
                {nativeTorrent.files.map((f) => (
                  <option key={f.index} value={f.index}>
                    {f.name}
                  </option>
                ))}
              </select>
            </label>
            <button
              className="button primary"
              disabled={torrentLoading || nativeTorrent.index === -1}
              onClick={async () => {
                const request = ++torrentRequest.current;
                setTorrentLoading(true);
                setError("");
                try {
                  const nativeSubtitleTracks =
                    cachedNativeSubtitles() ??
                    (await fetchSubtitleTracksForNative());
                  const result = await nativeStream.playTorrent!({
                    index: nativeTorrent.index,
                    token: nativeTorrent.token,
                    title: media.title,
                    resume: checkpoint?.seconds || 0,
                    logo: viewMedia.logo,
                    background: viewMedia.background,
                    subtitles: nativeSubtitleTracks.map((track) => ({
                      url: track.url,
                      lang: track.lang,
                      label: track.label,
                    })),
                    positionKey: playbackKey,
                  });
                  if (request === torrentRequest.current)
                    savePlaybackPosition(result);
                } catch (e) {
                  if (request === torrentRequest.current)
                    setError((e as Error).message);
                } finally {
                  if (request === torrentRequest.current)
                    setTorrentLoading(false);
                }
              }}
            >
              {t("Continue in native player")}
            </button>
            <button
              className="button"
              onClick={() => {
                ++torrentRequest.current;
                activeTorrentStart.current = false;
                void nativeStream.stopTorrent?.();
                setNativeTorrent(null);
                setTorrentLoading(false);
              }}
            >
              {t("Stop torrent")}
            </button>
          </div>
        )}
        {streamFailure?.key === playbackKey && (
          <section className="stream-note stream-recovery" aria-label={t("Stream recovery")} tabIndex={-1} ref={streamRecovery}>
            <p role="alert">{streamFailure.stage === "torrent-metadata"
              ? t("Mochi could not get file details from this torrent. Retry this release or choose another below.")
              : streamFailure.stage === "file-selection"
                ? streamFailure.code === "no-video-files"
                  ? t("This release contains no playable video files.")
                  : t("The requested episode file is unavailable in this release. Choose another stream.")
                : t("The native player could not open this file. Retry or choose another release.")}</p>
            <button className="button primary" onClick={() => void startTorrent(streamFailure.stream)}>
              {t("Retry this stream")}
            </button>
            <button className="button" onClick={() => void copyPlaybackReport(streamFailure).then(
              () => app.toast(t("Playback report copied.")),
              () => app.toast(t("Could not copy the playback report.")),
            )}>{t("Copy playback report")}</button>
          </section>
        )}
        {torrentLoading && (
          <div className="stream-loading-overlay">
            <MediaLoadingScreen
              media={viewMedia}
              variant="player"
              compact
              label={
                nativeTorrent
                  ? t("Opening native player…")
                  : t("Finding torrent metadata…")
              }
              onCancel={() => {
                torrentRequest.current++;
                activeTorrentStart.current = false;
                void nativeStream?.stopTorrent?.();
                setNativeTorrent(null);
                setTorrentLoading(false);
              }}
            />
          </div>
        )}
        {video && (
          <VideoPlayer
            key={playbackKey}
            media={viewMedia}
            source={video}
            subtitle={subtitleUrl}
            subtitleTracks={subtitles}
            subtitleScan={subtitleScan}
            retrySubtitleScan={() => retrySubtitleScan((v) => v + 1)}
            selectedSubtitle={selectedSubtitle}
            onSubtitle={(url) => void chooseSubtitle(url)}
            subtitleLoading={subtitleLoading}
            subtitleError={subtitleError}
            resume={episodeFilter.episode ? 0 : entry.progress / media.total}
            resumeSeconds={checkpoint?.seconds}
            resumeDuration={checkpoint?.duration}
            onPosition={(seconds, duration) =>
              savePlaybackPosition({ seconds, duration })
            }
            nextEpisode={nextEpisode}
            skipSegments={skipSegments}
            videoRef={videoRef}
            onProgress={(ratio) => {
              if (media.kind === "movie" && ratio >= 0.98)
                onProgress(media.total);
            }}
            onError={() => {
              /* The player owns its actionable playback error. */
            }}
          />
        )}
        {streams.length > 0 && selecting && (
          <div
            className="stream-list"
            ref={streamList}
            onPointerOver={(e) => {
              if (
                !pinned.length &&
                pending &&
                (e.target as Element).closest(".stream")
              )
                setPinned(ranked);
            }}
            onFocus={(e) => {
              if (!pinned.length && pending && e.target.closest(".stream"))
                setPinned(ranked);
            }}
          >
            <div className="shelf-options">
              <h2>{t("Choose a stream")}</h2>
              {shown.length > 0 && (
                <button
                  className="button primary"
                  onClick={() => chooseStream(shown[0])}
                >
                  <Play size={15} /> {t("Play best")}
                </button>
              )}
              <span role="status">
                {t("{count} available", { count: shown.length })}
                {pending > 0
                  ? " · " +
                    t("{count} sources still looking…", { count: pending })
                  : ""}
              </span>
            </div>
            <div className="stream-filters">
              <label>
                {t("Prefer")}{" "}
                <select
                  aria-label={t("Rank streams by quality")}
                  value={order}
                  onChange={(e) => {
                    setOrder(e.target.value as typeof order);
                    setPinned([]);
                  }}
                >
                  <option value="auto">{t("Auto · direct first")}</option>
                  <option value="stable">{t("Stable playback")}</option>
                  <option value="data-saver">{t("Data saver")}</option>
                  <option value="720p">{t("720p")}</option>
                  <option value="1080p">{t("1080p")}</option>
                </select>
              </label>
              <select
                aria-label={t("Stream source")}
                value={provider}
                onChange={(e) => setProvider(e.target.value)}
              >
                <option value="">{t("All sources")}</option>
                {[
                  ...new Map(
                    streams.map((s) => [s.mochiAddonId, s.mochiAddonName]),
                  ),
                ].map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
              {pinned.length > 0 && streams.length > pinned.length && (
                <button className="button" onClick={() => setPinned([])}>
                  {t("Rank new results")}
                </button>
              )}
              <input
                type="search"
                aria-label={t("Filter streams")}
                placeholder={t("Quality, language, source…")}
                maxLength={80}
                value={streamFilter}
                onChange={(e) => setStreamFilter(e.target.value)}
              />
              <div
                className="stream-quick-filters"
                role="group"
                aria-label={t("Quick stream filters")}
              >
                {[
                  { value: "1080p", label: t("1080p") },
                  { value: "4K", label: t("4K") },
                  { value: "Dual Audio", label: t("Dual Audio") },
                  { value: "Cached", label: t("Cached") },
                  { value: "H.264", label: t("H.264") },
                ].map(({ value, label }) => {
                  const active =
                    streamFilter.trim().toLowerCase() === value.toLowerCase();
                  return (
                    <button
                      key={value}
                      type="button"
                      className="stream-chip"
                      aria-pressed={active}
                      onClick={() => setStreamFilter(active ? "" : value)}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
              <button
                className="button"
                aria-pressed={directOnly}
                onClick={() => setDirectOnly((v) => !v)}
              >
                {t("Direct links only")}
              </button>
              {!shown.length && (
                <button
                  className="text-link"
                  onClick={() => {
                    setStreamFilter("");
                    setDirectOnly(false);
                    setProvider("");
                  }}
                >
                  {t("No matches · Clear filters")}
                </button>
              )}
            </div>
            <details className="source-timing">
              <summary>{t("How these results are ranked")}</summary>
              <p>
                {t(
                  "Direct links come first, followed by torrents and external players. Streams labelled with a codec this device cannot decode are ranked after playable ones. Resolution and reported peers break ties. The labels below come from the source and may be incomplete.",
                )}
              </p>
              {checks.map((check, i) => (
                <div key={i}>
                  {check.name} ·{" "}
                  {check.detail ||
                    t("{count} results", { count: check.count })}{" "}
                  · {check.elapsed} ms
                </div>
              ))}
            </details>
            {shown.slice(0, limit).map((s, i) => {
              const d = streamDetails(s);
              const release = releaseDetails(s);
              return (
                <div
                  className="stream"
                  data-choice={streamKeys.get(s)}
                  onClickCapture={(event) => {
                    if ((event.target as HTMLElement).closest(".button"))
                      lastChoice.current = streamKeys.get(s) ?? null;
                  }}
                  key={s.mochiAddonId + ":" + streamKeys.get(s)}
                >
                  <div>
                    <strong>
                      {s.name ||
                        s.mochiAddonName ||
                        t("Stream {number}", { number: i + 1 })}
                    </strong>
                    <small>
                      {s.url?.startsWith("https://")
                        ? t("Direct HTTPS")
                        : s.externalUrl
                          ? t("External player")
                          : s.infoHash
                            ? t("Mochi Stream · on device")
                            : t("Other")}{" "}
                      · {s.mochiAddonName}
                    </small>
                    <div className="stream-facts">
                      {[
                        d.resolution ? d.resolution + "p" : "",
                        d.codec,
                        !streamCodecSupported(s)
                            ? t("Codec unsupported here")
                            : "",
                          d.audio,
                        d.size,
                        d.peers
                          ? t("{count} peers", { count: d.peers })
                          : "",
                      ]
                        .filter(Boolean)
                        .map((label) => (
                          <span key={label}>{label}</span>
                        ))}
                    </div>
                    {release.badges.length > 0 && (
                      <div className="stream-badges">
                        {release.badges
                          .filter((label) => label !== d.size && label !== d.audio)
                          .slice(0, 8)
                          .map((label) => (
                            <span key={label}>{label}</span>
                          ))}
                      </div>
                    )}
                    {(s.title || s.description) && (
                      <details>
                        <summary>
                          {s.behaviorHints?.filename ||
                            (s.title || s.description)?.split("\n")[0] ||
                            t("Release details")}
                        </summary>
                        <p>{s.title || s.description}</p>
                      </details>
                    )}
                  </div>
                  {s.url && /^https:\/\//.test(s.url || "") ? (
                    <button
                      className="button primary"
                      onClick={() => chooseStream(s)}
                    >
                      <Play size={15} />
                      {t("Play")}
                    </button>
                  ) : s.externalUrl && /^https:\/\//.test(s.externalUrl) ? (
                    <a
                      className="button"
                      href={s.externalUrl}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {t("Open player")} <ExternalLink size={14} />
                    </a>
                  ) : (
                    <div className="stream-actions">
                      {s.infoHash && nativeStream?.streamTorrent ? (
                        <>
                          <button
                            className="button primary"
                            aria-disabled={torrentLoading}
                            onClick={() => void startTorrent(s)}
                          >
                            {t("Stream in Mochi")}
                          </button>
                          {window.mochiDesktop && (
                            <button
                              className="button"
                              onClick={() =>
                                window.mochiDesktop
                                  ?.openTorrent(s.infoHash!)
                                  .catch((e) => setError(e.message))
                              }
                            >
                              {t("Open torrent client")}
                            </button>
                          )}
                        </>
                      ) : s.infoHash && window.mochiDesktop ? (
                        <button
                          className="text-link"
                          onClick={() =>
                            window.mochiDesktop
                              ?.openTorrent(s.infoHash!)
                              .catch((e) => setError(e.message))
                          }
                        >
                          {t("Open torrent client")}
                        </button>
                      ) : (
                        <span>
                          {t(
                            "This addon did not supply a playable URL or valid torrent.",
                          )}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
            {shown.length > limit && (
              <button
                className="button"
                onClick={() => setLimit((n) => n + 30)}
              >
                {t("Show more streams · {count} left", {
                  count: shown.length - limit,
                })}
              </button>
            )}
          </div>
        )}
        {selecting && !loading && streamFailures.length > 0 && (
          <div className="error-box" role="status">
            <strong>
              {streams.length
                ? t("Some stream sources are unavailable")
                : t("Couldn’t load streams")}
            </strong>
            {!streams.length && (
              <p>
                {t(
                  "The sources could not be reached. This does not mean this title has no streams.",
                )}
              </p>
            )}
            <ul>
              {streamFailures.map((failure, i) => (
                <li key={i}>{failure}</li>
              ))}
            </ul>
            <button className="button" onClick={() => setRetry((v) => v + 1)}>
              {t("Retry sources")}
            </button>
            {streamFailures.some((f) => f.startsWith("Torrentio:")) && (
              <button
                className="button"
                onClick={() => app.navigate("/sources?configure=torrentio")}
              >
                {t("Configure Torrentio")}
              </button>
            )}
            <button className="button" onClick={() => app.navigate("/workbench")}>
              {t("Check source health")}
            </button>
            <button className="button" onClick={() => app.navigate("/sources")}>
              {t("Choose sources")}
            </button>
          </div>
        )}
        {bookEnd && !immersive && (
          <ReaderEndCard
            kind="book"
            media={media}
            title={media.title}
            heading={t("The last page")}
            subheading={
              isComplete
                ? t("You finished this edition. A rating helps you remember it.")
                : t(
                    "You reached the end. Finish the book, rate it, or save it for later.",
                  )
            }
            completed={isComplete}
            onComplete={markComplete}
            secondary={{ label: t("Back to library"), onClick: closeReader }}
          />
        )}
        {!error && !loading && !isVideo && (
          <footer className="reader-footer">
            <button
              className="button reader-step"
              aria-label={t("Previous")}
              onClick={() => stepReading(-1)}
              disabled={
                epubPaginated
                  ? page <= 0 && epubPagination.column <= 0
                  : page === 0
              }
            >
              <ChevronLeft size={17} />
              <span>{t("Previous")}</span>
            </button>
            <span
              className="reader-page-count"
              aria-label={
                epubPaginated
                  ? t("Page {page} of {total}", {
                      page: Math.min(
                        epubPagination.column + 1,
                        epubPagination.columns,
                      ),
                      total: epubPagination.columns,
                    })
                  : undefined
              }
            >
              {epubPaginated ? (
                <>
                  {t("Page")}{" "}
                  <strong>
                    {Math.min(
                      epubPagination.column + 1,
                      epubPagination.columns,
                    )}
                  </strong>{" "}
                  {t("of")} {epubPagination.columns}
                </>
              ) : (
                <>
                  <strong>{Math.min(page + 1, max)}</strong> {t("of")} {max}
                </>
              )}
            </span>
            <button
              className="button reader-step"
              aria-label={t("Next")}
              onClick={() => stepReading(1)}
              disabled={
                epubPaginated
                  ? page + 1 >= chapters.length &&
                    epubPagination.column >= epubPagination.columns - 1
                  : page + step >= max
              }
            >
              <span>{t("Next")}</span>
              <ChevronRight size={17} />
            </button>
            <button
              className="button primary reader-complete"
              aria-label={
                isComplete ? t("Completed") : t("Mark complete")
              }
              onClick={markComplete}
            >
              <Check size={15} />
              {isComplete ? t("Completed") : t("Mark complete")}
            </button>
          </footer>
        )}
        {!isVideo && !video && !streams.length && !loading && !error && (
          <Annotations
            mediaId={media.id}
            page={page}
            starts={book.starts}
            selection={() =>
              document
                .querySelector<HTMLIFrameElement>(".epub-reader iframe")
                ?.contentWindow?.getSelection()
                ?.toString() ||
              window.getSelection()?.toString() ||
              ""
            }
            onNavigate={(p) => {
              const target = pageAnchor(p, max, step);
              if (textFrame.current) textFrame.current.scrollTop = 0;
              textPageRef.current = target;
              setPage(target);
              app.update(media.id, {
                position: {
                  kind: "file",
                  page: target,
                  textOffset: book.starts[target],
                  scroll: 0,
                },
              });
              reportProgress(progressForPage(target) * media.total);
            }}
          />
        )}
        {!error && !loading && (!episodeFilter.episode || episode) && (
          <MediaComments
            key={episodeFilter.episode || media.id}
            media={media}
            scope={commentScope}
          />
        )}
      </div>
      {commentsOpen && !isVideo && !error && (!episodeFilter.episode || episode) && (
        <ReaderDrawer
          title={episode ? t("Episode discussion") : t("Book discussion")}
          label={t("Reader comments")}
          onClose={() => setCommentsOpen(false)}
          className="comments-drawer"
        >
          <MediaComments
            key={episodeFilter.episode || media.id}
            embedded
            defaultOpen
            media={viewMedia}
            scope={commentScope}
          />
        </ReaderDrawer>
      )}
      {shortcutsOpen && (
        <div
          className="reader-shortcuts-backdrop"
          onClick={() => setShortcutsOpen(false)}
        >
          <div
            ref={shortcutsRef}
            className="reader-shortcuts-card"
            role="dialog"
            aria-modal="true"
            aria-label={t("Reader keyboard shortcuts")}
            tabIndex={-1}
            onClick={(e) => e.stopPropagation()}
          >
            <header>
              <h2>{t("Keyboard shortcuts")}</h2>
              <button
                type="button"
                className="icon-button"
                aria-label={t("Close keyboard shortcuts")}
                data-initial-focus
                onClick={() => setShortcutsOpen(false)}
              >
                <X size={18} />
              </button>
            </header>
            <dl>
              <dt>{t("← / → / Space / PageUp / PageDown")}</dt>
              <dd>{t("Turn pages or chapters")}</dd>
              <dt>{t("Home / End")}</dt>
              <dd>{t("First / last page or chapter")}</dd>
              <dt>{t("F")}</dt>
              <dd>{t("Fullscreen / immersive mode")}</dd>
              <dt>{t("Ctrl + wheel / pinch / double-tap")}</dt>
              <dd>{t("Zoom around pointer")}</dd>
              <dt>{t("?")}</dt>
              <dd>{t("Toggle this shortcut sheet")}</dd>
            </dl>
          </div>
        </div>
      )}
    </main>
  );
}
export function ReaderPage({ id }: { id: string }) {
  const app = useApp();
  const t = translator(app.prefs.language);
  const saved = app.entries.find((e) => e.media.id === id);
  // Opening a title no longer saves it, so an unsaved visit carries its own
  // lightweight entry (progress + position) and playback still works.
  const visit = saved ? undefined : app.history.find((h) => h.mediaId === id);
  const original = app.openedEdition(id) ?? catalog.find((media) => media.id === id);
  const lastVisit = visit && visitEntry(visit);
  const entry = saved ?? (lastVisit
    ? { ...lastVisit, media: original ?? lastVisit.media }
    : original
      ? { media: original, progress: 0, shelf: "Planned" as const, favorite: false, addedAt: "" }
      : undefined);
  if (!entry)
    return (
      <main id="main-content" tabIndex={-1} className="reader-notice">
        <h1>{t("This title isn’t on this device")}</h1>
        <p>{t("Open it from your library, or import your file again.")}</p>
        <button className="button" onClick={() => app.navigate("/library")}>
          {t("Back to library")}
        </button>
      </main>
    );
  if (isRemoteVideo(entry.media) && !canWatchVideo())
    return (
      <main id="main-content" tabIndex={-1} className="reader-notice">
        <BookOpen size={35} aria-hidden="true" />
        <h2>{t("Watch in the Mochi apps")}</h2>
        <p>
          {t(
            "Movies and anime play in Mochi Desktop and the Mochi mobile apps. The web app is for manga, books and reading files you imported.",
          )}
        </p>
        <div className="row">
          <button
            className="button primary"
            onClick={() => app.navigate("/guide")}
          >
            {t("Read the guide")}
          </button>
          <button
            className="button"
            onClick={() => app.back("/library", "@browse")}
          >
            {t("Back to library")}
          </button>
        </div>
      </main>
    );
  return (
    <Reader
      entry={entry}
      addons={app.addons}
      backLabel={app.backLabel || t("Back to library")}
      onClose={() => app.back("/library", "@browse")}
      onProgress={(p) => {
        const total = Math.max(0, Number(entry.media.total) || 0);
        const value = clampProgress(p, total);
        app.update(id, (latest) => {
          const merged = mergeReaderProgress({
            previousProgress: latest.progress,
            previousShelf: latest.shelf,
            nextProgress: value,
            total,
          });
          return {
            progress: merged.progress,
            shelf: merged.shelf,
          };
        });
      }}
    />
  );
}
