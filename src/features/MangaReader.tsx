import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useMemo,
} from "react";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Download,
  Maximize,
  Settings2,
  ScrollText,
  X,
  BookOpen,
  Check,
  MessageCircle,
  List,
} from "lucide-react";
import { pageAnchor } from "../core/journeys";
import {
  readChapterOrder,
  saveChapterOrder,
  sortChapters,
  type ChapterOrder,
} from "../core/chapterOrder";
import { useApp } from "../core/Store";
import { translator } from "../core/i18n";
import { useFocusScope } from "../core/focus";
import { useOverlayBack } from "../core/navigation";
import { MediaComments } from "../components/MediaComments";
import { chapterScope } from "../../shared/media-identity";
import { MediaLoadingScreen } from "../components/MediaLoadingScreen";
import { ReaderDrawer } from "../components/ReaderDrawer";
import { GuidedPanelStage } from "../components/GuidedPanelStage";
import { decodePool } from "../core/reader/decode-pool";
import type { PageAnalysis } from "../core/reader/panel-detection";
import { getFiles } from "../core/storage";
import {
  anchorById,
  createComicAnchor,
  fingerprintUrl,
  saveAnchor,
} from "../core/anchors";
import {
  mangaResumePoint,
  resolveComicAnchorPage,
} from "../core/reader-resume";
import {
  mangaPages,
  mangaDetails,
  chapterWindow,
  differentChapter,
  mangaPath,
  chapterPath,
  pageProxy,
  mangaImageHash,
  mangaImageMetaBatch,
  isRtlLanguage,
  chapterKey,
  cachedJson,
  downloadChapter,
  readPosition,
  savePosition,
  type MangaPage,
  type DownloadedChapter,
  type Chapter,
} from "../providers/manga";
import type { Media } from "../core/types";
import { ZoomSurface } from "../components/ZoomSurface";
import { DecodedPageOverlay } from "../components/DecodedPageOverlay";
import { useKeepScreenOn, useReadingSession } from "../core/reading";
import { ReaderEndCard } from "../components/ReaderEndCard";
import { readerBarAppearance } from "../core/reader/appearance";
import {
  formatLayoutPreset,
  keyboardPagedStep,
} from "../core/reader/reader-interaction";
import {
  prefetchByteBudget,
  prefetchCandidates,
  selectPrefetchWithinBudget,
} from "../core/reader/prefetch-budget";
import {
  failureVerdict,
  recoverySuggestions,
  recoverySummary,
} from "../core/reader/source-recovery";
import {
  cachedImageRatio,
  flushImageRatios,
  rememberImageDimensions,
  rememberImageRatio,
} from "../core/image-ratios";
import {
  detectReaderSignals,
  pagedPrefetchTargets,
  readerAdaptiveProfile,
  readerConnection,
  snapReaderWidth,
  spreadAwareImageWidth,
  stripWindow,
  verticalPrefetchTargets,
  type ReaderQuality,
} from "../core/reader-performance";
import { recordChapterDownload } from "../core/downloads";
import {
  HeightIndex,
  anchorPage,
  estimatedPageSlotHeight,
  nextPagedStep,
  planSpreads,
  previousPagedStep,
  rubberBand,
  swipeRelease,
} from "../reader-core";
import {
  PrefetchBrain,
  adaptiveBehindDistance,
  plannedPrefetchDistance,
} from "../core/reader/prefetch-brain";
import {
  colorPreviewTokenToDataUrl,
  previewTokenToDataUrl,
} from "../core/reader/preview-token";
import { ReaderPerformanceHud } from "../components/ReaderPerformanceHud";
import {
  isNativeImmersive,
  onNativeBack,
  resetNativeImmersive,
  resolveNativeBack,
  setNativeBackIntercept,
  setNativeImmersive,
} from "../core/nativeImmersive";
type ReaderPrefs = {
  autoLayout?: boolean;
  spread?: boolean;
  spreadOffset?: boolean;
  mode: "paged" | "vertical" | "webtoon";
  direction: "rtl" | "ltr";
  fit: "height" | "width";
  quality: ReaderQuality;
  qualityVersion?: number;
  background: "ink" | "paper";
  width: number;
  tapZones: "edges" | "reverse" | "off";
  brightness: number;
  tone: "none" | "warm" | "gray" | "contrast" | "invert";
  autoScroll: number;
  chapterEdge: "pull" | "button" | "auto";
  autoCrop?: boolean;
  guidedPanels?: boolean;
};
const defaultPrefs: ReaderPrefs = {
  mode: "paged",
  direction: "rtl",
  fit: "height",
  quality: "auto",
  qualityVersion: 2,
  background: "ink",
  width: 900,
  tapZones: "edges",
  brightness: 1,
  tone: "none",
  autoScroll: 0,
  chapterEdge: "pull",
  autoCrop: false,
  guidedPanels: false,
};
function loadPrefs(): ReaderPrefs {
  try {
    const p = JSON.parse(localStorage.getItem("mochi.manga.reader") || "{}");
    return {
      spread: p.spread === true,
      spreadOffset: p.spreadOffset === true,
      autoLayout: p.autoLayout === true || !p.mode,
      mode:
        p.mode === "webtoon"
          ? "webtoon"
          : p.mode === "vertical"
            ? "vertical"
            : "paged",
      direction: p.direction === "ltr" ? "ltr" : "rtl",
      fit: p.fit === "width" ? "width" : "height",
      // Schema v1 stored the old default "saver" for every reader, so migrate
      // that legacy value to Auto; only a v2 save can explicitly choose Data saver.
      quality:
        p.quality === "original"
          ? "original"
          : p.quality === "high"
            ? "high"
            : p.quality === "saver" && p.qualityVersion === 2
              ? "saver"
              : "auto",
      qualityVersion: 2,
      background: p.background === "paper" ? "paper" : "ink",
      width: Number.isFinite(p.width)
        ? Math.max(400, Math.min(1400, p.width))
        : 900,
      tapZones: ["edges", "reverse", "off"].includes(p.tapZones)
        ? p.tapZones
        : "edges",
      brightness: Number.isFinite(p.brightness)
        ? Math.max(0.5, Math.min(1.25, p.brightness))
        : 1,
      tone: ["none", "warm", "gray", "contrast", "invert"].includes(p.tone)
        ? p.tone
        : "none",
      autoScroll: Number.isFinite(p.autoScroll)
        ? Math.max(0, Math.min(180, p.autoScroll))
        : 0,
      chapterEdge: ["pull", "button", "auto"].includes(p.chapterEdge)
        ? p.chapterEdge
        : "pull",
      autoCrop: p.autoCrop === true,
      guidedPanels: p.guidedPanels === true,
    };
  } catch {
    return defaultPrefs;
  }
}
function pageImageParams(quality: ReaderQuality, width?: number) {
  if (quality === "original") return { quality: "original" as const };
  return { ...(width ? { width } : {}), quality };
}
function withLayoutProfile(base: ReaderPrefs, saved: unknown): ReaderPrefs {
  if (!saved || typeof saved !== "object") return base;
  const p = saved as Record<string, unknown>;
  return {
    ...base,
    ...(p.mode === "paged" || p.mode === "vertical" || p.mode === "webtoon"
      ? { mode: p.mode, autoLayout: false }
      : {}),
    ...(typeof p.autoLayout === "boolean" ? { autoLayout: p.autoLayout } : {}),
    ...(p.direction === "rtl" || p.direction === "ltr"
      ? { direction: p.direction }
      : {}),
    ...(p.fit === "height" || p.fit === "width" ? { fit: p.fit } : {}),
    ...(typeof p.spread === "boolean" ? { spread: p.spread } : {}),
    ...(typeof p.spreadOffset === "boolean"
      ? { spreadOffset: p.spreadOffset }
      : {}),
    ...(Number.isFinite(p.width)
      ? { width: Math.max(400, Math.min(1400, Number(p.width))) }
      : {}),
    ...(p.tapZones === "edges" ||
    p.tapZones === "reverse" ||
    p.tapZones === "off"
      ? { tapZones: p.tapZones }
      : {}),
    ...(typeof p.autoCrop === "boolean" ? { autoCrop: p.autoCrop } : {}),
    ...(typeof p.guidedPanels === "boolean"
      ? { guidedPanels: p.guidedPanels }
      : {}),
  };
}

function autoCropStyle(bounds: PageAnalysis["contentBounds"]): React.CSSProperties {
  const scale = Math.max(
    1 / Math.max(0.05, bounds.width),
    1 / Math.max(0.05, bounds.height),
  );
  const cx = bounds.x + bounds.width / 2;
  const cy = bounds.y + bounds.height / 2;
  return {
    position: "absolute",
    width: scale * 100 + "%",
    height: scale * 100 + "%",
    left: (0.5 - cx * scale) * 100 + "%",
    top: (0.5 - cy * scale) * 100 + "%",
    maxWidth: "none",
    objectFit: "fill",
  };
}

const PageImage = memo(function PageImage({
  url,
  index,
  active,
  priority,
  aspect,
  onRatio,
  onSettled,
  virtualTop,
  virtualHeight,
  gpuZoom,
  tone,
  brightness,
  previewUrl,
  autoCrop,
  guidedPanels,
  onAnalysis,
  retryToken,
  onFailure,
  language,
}: {
  url: string;
  index: number;
  active: boolean;
  language: string;
  priority?: boolean;
  aspect?: number;
  onRatio?: (index: number, ratio: number) => void;
  onSettled?: (index: number) => void;
  virtualTop?: number;
  virtualHeight?: number;
  gpuZoom?: number;
  tone?: string;
  brightness?: number;
  previewUrl?: string;
  autoCrop?: boolean;
  guidedPanels?: boolean;
  onAnalysis?: (index: number, analysis: PageAnalysis) => void;
  retryToken?: number;
  onFailure?: (index: number, failed: boolean) => void;
}) {
  // Callers key this state by resource URL. A passive reset could overwrite
  // a cached image's load event; retries reset before replacing the image.
  const [state, setState] = useState<"loading" | "ready" | "error">("loading"),
    [attempt, setAttempt] = useState(0),
    [ratio, setRatio] = useState(aspect || 0.7);
  const imgRef = useRef<HTMLImageElement>(null);
  const t = translator(language);
  useLayoutEffect(() => {
    const image = imgRef.current;
    if (!image || state !== "loading") return;
    if (image.complete && image.naturalWidth > 0) {
      const measured =
        image.naturalHeight > 0
          ? image.naturalWidth / image.naturalHeight
          : ratio;
      if (Number.isFinite(measured) && measured > 0) {
        setRatio(measured);
        onRatio?.(index, measured);
      }
      setState("ready");
      onSettled?.(index);
    }
  }, [url, state, attempt]);
  const [analysis, setAnalysis] = useState<PageAnalysis | undefined>(() =>
    url && !url.startsWith("blob:") ? decodePool.analysisFor(url) : undefined,
  );
  useEffect(() => {
    if (!retryToken || state !== "error") return;
    setState("loading");
    setAttempt((v) => v + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [retryToken]);
  useEffect(() => {
    if (aspect && state === "loading") setRatio(aspect);
  }, [aspect, state]);
  useEffect(() => {
    if (!active || (!autoCrop && !guidedPanels)) return;
    const cached = decodePool.analysisFor(url);
    if (cached) {
      setAnalysis(cached);
      onAnalysis?.(index, cached);
      return;
    }
    if (!url || url.startsWith("blob:")) return;
    let live = true;
    void decodePool
      .request(url)
      .then(() => {
        if (!live) return;
        const found = decodePool.analysisFor(url);
        if (found) {
          setAnalysis(found);
          onAnalysis?.(index, found);
        }
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [url, active, autoCrop, guidedPanels, index, onAnalysis]);
  const virtual = virtualTop !== undefined && virtualHeight !== undefined;
  const cropStyle =
    autoCrop && analysis?.cropped
      ? autoCropStyle(analysis.contentBounds)
      : undefined;
  return (
    <figure
      className={
        "manga-page" +
        (state === "ready" ? " is-ready" : "") +
        (virtual ? " manga-page-virtual" : "")
      }
      data-page={index}
      style={
        virtual
          ? {
              top: virtualTop + "px",
              height: virtualHeight + "px",
              aspectRatio: "auto",
            }
          : { aspectRatio: ratio }
      }
    >
      {active && (
        <>
          <span className="page-crop">
            <img
              key={attempt}
              ref={imgRef}
              src={
                url +
                (attempt && !url.startsWith("blob:")
                  ? (url.includes("?") ? "&" : "?") + "retry=" + attempt
                  : "")
              }
              alt={t("Manga page {number}", { number: index + 1 })}
              loading="eager"
              decoding="async"
              fetchPriority={priority ? "high" : "low"}
              style={cropStyle}
              onLoad={(e) => {
                const image = e.currentTarget;
                const measured =
                  image.naturalWidth > 0 && image.naturalHeight > 0
                    ? image.naturalWidth / image.naturalHeight
                    : ratio;
                if (Number.isFinite(measured) && measured > 0) {
                  setRatio(measured);
                  onRatio?.(index, measured);
                }
                // A successful load already gives the browser a renderable image.
                // Some engines reject a second decode() after a cached retry.
                if (
                  image.naturalWidth > 0 &&
                  typeof image.decode === "function"
                )
                  void image.decode().catch(() => {});
                setState(image.naturalWidth > 0 ? "ready" : "error");
                onFailure?.(index, !(image.naturalWidth > 0));
                onSettled?.(index);
              }}
              onError={() => {
                setState("error");
                onFailure?.(index, true);
                onSettled?.(index);
              }}
            />
          </span>
          {state === "loading" && (
            <div className="page-placeholder" role="status">
              {previewUrl && (
                <span
                  className="page-preview"
                  aria-hidden="true"
                  style={{ backgroundImage: `url(${previewUrl})` }}
                />
              )}
              <span className="page-skeleton" aria-hidden="true" />
              <span className="page-placeholder-label">
                {t("Preparing page {number}…", { number: index + 1 })}
              </span>
            </div>
          )}
          {state === "error" && (
            <div className="page-placeholder" role="alert">
              <BookOpen size={30} />
              <strong>
                {t("Page {number} couldn’t load", { number: index + 1 })}
              </strong>
              <p>{t("The source may be unavailable.")}</p>
              <button
                className="button"
                onClick={() => {
                  setState("loading");
                  setAttempt((v) => v + 1);
                }}
              >
                {t("Retry page {number}", { number: index + 1 })}
              </button>
            </div>
          )}
          {state === "ready" && (gpuZoom || 1) > 1.05 && (
            <DecodedPageOverlay
              url={url}
              enabled
              tone={tone || "none"}
              brightness={brightness ?? 1}
            />
          )}
        </>
      )}
    </figure>
  );
});

// A light placeholder keeps the document height stable outside the mounted
// window so scrollbars, jumps and resume positions stay accurate.
const PageSpacer = memo(function PageSpacer({
  index,
  ratio,
}: {
  index: number;
  ratio?: number;
}) {
  return (
    <div
      className="manga-spacer"
      data-page={index}
      aria-hidden="true"
      style={{ aspectRatio: ratio || 0.7 }}
    />
  );
});

// Double-buffered paged stage: the previous spread stays visible until every
// incoming page has loaded/decoded, so page turns never flash a skeleton.
function PagedSpread({
  chapter,
  page,
  step,
  urls,
  direction,
  ratioFor,
  onRatio,
  zoom,
  tone,
  brightness,
  previewFor,
  autoCrop,
  guidedPanels,
  onAnalysis,
  retryToken,
  onFailure,
  language,
}: {
  chapter: string;
  page: number;
  step: number;
  urls: string[];
  direction: "rtl" | "ltr";
  language: string;
  ratioFor: (index: number) => number | undefined;
  onRatio: (index: number, ratio: number) => void;
  zoom: number;
  tone: string;
  brightness: number;
  previewFor?: (index: number) => string | undefined;
  autoCrop?: boolean;
  guidedPanels?: boolean;
  onAnalysis?: (index: number, analysis: PageAnalysis) => void;
  retryToken?: number;
  onFailure?: (index: number, failed: boolean) => void;
}) {
  const [shown, setShown] = useState({ page, step });
  const t = translator(language);
  const incomingKey = page + ":" + step;
  const [settled, setSettled] = useState({ key: "", indexes: [] as number[] });
  const [loaderVisible, setLoaderVisible] = useState(false);
  const incoming = shown.page !== page || shown.step !== step;
  // Keep instant/decoded turns silent; show a loading indicator only when a
  // cold page takes long enough that the held previous page feels stuck.
  useEffect(() => {
    if (!incoming) {
      setLoaderVisible(false);
      return;
    }
    const timer = window.setTimeout(() => setLoaderVisible(true), 120);
    return () => window.clearTimeout(timer);
  }, [incoming, incomingKey]);
  const indexesFor = useCallback(
    (start: number, count: number) => {
      const indexes: number[] = [];
      for (let offset = 0; offset < count; offset++) {
        const index = start + offset;
        if (urls[index]) indexes.push(index);
      }
      return indexes;
    },
    [urls],
  );
  const incomingIndexes = useMemo(
    () => indexesFor(page, step),
    [indexesFor, page, step],
  );
  const settledIndexes =
    settled.key === incomingKey ? settled.indexes : [];
  useEffect(() => {
    if (!incoming || incomingIndexes.length === 0) return;
    if (incomingIndexes.every((index) => settledIndexes.includes(index)))
      setShown({ page, step });
  }, [incoming, incomingIndexes, settledIndexes, page, step]);
  const onSettled = useCallback(
    (index: number) => {
      setSettled((previous) => {
        const indexes =
          previous.key === incomingKey ? previous.indexes : [];
        if (indexes.includes(index)) return previous;
        return { key: incomingKey, indexes: [...indexes, index] };
      });
    },
    [incomingKey],
  );
  const layer = (start: number, count: number, hidden: boolean) => {
    const indexes = indexesFor(start, count);
    return (
      <div
        key={start + ":" + count}
        className={
          "manga-spread " +
          (direction === "rtl" ? "rtl " : "") +
          (hidden ? "paged-incoming" : "")
        }
        aria-hidden={hidden || undefined}
      >
        {indexes.map((index, position) => (
          <PageImage
            key={chapter + ":" + index + ":" + urls[index]}
            url={urls[index]}
            index={index}
            active
            language={language}
            priority={position === 0}
            aspect={ratioFor(index)}
            onRatio={onRatio}
            onSettled={hidden ? onSettled : undefined}
            gpuZoom={zoom}
            tone={tone}
            brightness={brightness}
            previewUrl={previewFor?.(index)}
            autoCrop={autoCrop}
            guidedPanels={guidedPanels}
            onAnalysis={onAnalysis}
            retryToken={retryToken}
            onFailure={onFailure}
          />
        ))}
      </div>
    );
  };
  return (
    <div className="paged-stage">
      {incoming && layer(shown.page, shown.step, false)}
      {layer(page, step, incoming)}
      {incoming && loaderVisible && (
        <div
          className="paged-turn-loader"
          role="status"
          aria-live="polite"
        >
          <span className="reader-spinner" aria-hidden="true" />
          <span>
            {t("Loading page {pages}…", {
              pages:
                page +
                1 +
                (step === 2 && page + 1 < urls.length
                  ? "–" + Math.min(page + 2, urls.length)
                  : ""),
            })}
          </span>
        </div>
      )}
    </div>
  );
}

export function MangaReader({
  source,
  id,
  chapter,
}: {
  source: string;
  id: string;
  chapter: string;
}) {
  const app = useApp();
  const t = translator(app.prefs.language);
  const rtlUi = app.prefs.language === "ar";
  const entriesRef = useRef(app.entries);
  entriesRef.current = app.entries;
  const historyRef = useRef(app.history);
  historyRef.current = app.history;
  const profileStorageKey = "mochi.manga.profile." + source + ":" + id;
  const [prefs, setPrefs] = useState(() => {
    const base = loadPrefs();
    try {
      return withLayoutProfile(
        base,
        JSON.parse(localStorage.getItem(profileStorageKey) || "null"),
      );
    } catch {
      return base;
    }
  });
  const [nativeImmersive] = useState(() => isNativeImmersive());
  const [nativeImmersiveActive, setNativeImmersiveActive] = useState(false);
  const nativeImmersiveActiveRef = useRef(false);
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const themeRef = useRef(app.prefs.theme);
  themeRef.current = app.prefs.theme;
  const [rememberLayout, setRememberLayout] = useState(() => {
    try {
      return localStorage.getItem("mochi.manga.rememberLayout") !== "0";
    } catch {
      return true;
    }
  });
  const markPageFailed = useCallback(
    (index: number, failed: boolean) => {
      setFailedPages((previous) => {
        if (previous.has(index) === failed) return previous;
        const next = new Set(previous);
        if (failed) next.add(index);
        else next.delete(index);
        return next;
      });
    },
    [],
  );
  useEffect(() => {
    try {
      localStorage.setItem(
        "mochi.manga.rememberLayout",
        rememberLayout ? "1" : "0",
      );
    } catch {}
  }, [rememberLayout]);
  const [pageAnalyses, setPageAnalyses] = useState<Record<number, PageAnalysis>>(
    {},
  );
  const recordAnalysis = useCallback(
    (index: number, analysis: PageAnalysis) => {
      setPageAnalyses((previous) => {
        if (previous[index] === analysis) return previous;
        const next = { ...previous, [index]: analysis };
        const keys = Object.keys(next);
        if (keys.length > 48) {
          // Bound decoded analysis memory across long vertical scans.
          const drop = keys
            .map(Number)
            .sort((a, b) => Math.abs(b - index) - Math.abs(a - index))
            .slice(0, keys.length - 48);
          for (const key of drop) delete next[key];
        }
        return next;
      });
    },
    [],
  );
  const [chaptersOpen, setChaptersOpen] = useState(false);
  const [chapterFilter, setChapterFilter] = useState("");
  const [chapterOrder, setChapterOrder] = useState<ChapterOrder>(() =>
    readChapterOrder(),
  );
  function changeChapterOrder(next: ChapterOrder) {
    setChapterOrder(next);
    saveChapterOrder(next);
  }
  const [settings, setSettings] = useState(false),
    [shortcutsOpen, setShortcutsOpen] = useState(false),
    [commentsOpen, setCommentsOpen] = useState(false),
    [pullProgress, setPullProgress] = useState(0),
    [chrome, setChrome] = useState(true),
    [cleanMode, setCleanMode] = useState(false),
    [media, setMedia] = useState<Media>(),
    [chapters, setChapters] = useState<Chapter[]>([]),
    [pages, setPages] = useState<MangaPage[]>([]),
    [blobUrls, setBlobUrls] = useState<string[]>([]),
    // The chapter whose pages are currently rendered. Chapter prop changes
    // load in place; the previous chapter stays on screen until the incoming
    // pages are ready to swap in.
    [displayChapter, setDisplayChapter] = useState(chapter),
    [pendingChapter, setPendingChapter] = useState<string | null>(null),
    [showBootLoader, setShowBootLoader] = useState(false),
    [position, setPage] = useState(() => readPosition(source, chapter)),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [retry, setRetry] = useState(0),
    [saved, setSaved] = useState(false),
    [downloaded, setDownloaded] = useState(0),
    [downloading, setDownloading] = useState(false),
    [ratioVersion, setRatioVersion] = useState(0),
    [previewVersion, setPreviewVersion] = useState(0),
    [signals, setSignals] = useState(detectReaderSignals),
    [failedPages, setFailedPages] = useState<Set<number>>(() => new Set()),
    [pageRetryToken, setPageRetryToken] = useState(0);
  const chromeRef = useRef(chrome);
  chromeRef.current = chrome;
  const cleanModeRef = useRef(cleanMode);
  cleanModeRef.current = cleanMode;
  const nativeBackHandlerRef = useRef<() => void>(() => {});
  const settingsPanel = useRef<HTMLDivElement>(null);
  const shortcutsPanel = useRef<HTMLDivElement>(null);
  const settingsButton = useRef<HTMLButtonElement>(null);
  const fullscreenButton = useRef<HTMLButtonElement>(null);
  const fullscreenReturnFocus = useRef<HTMLElement | null>(null);
  useFocusScope(settingsPanel, settings, () => setSettings(false), settingsButton);
  useFocusScope(shortcutsPanel, shortcutsOpen, () => setShortcutsOpen(false));
  useOverlayBack(settings, () => setSettings(false));
  useOverlayBack(shortcutsOpen, () => setShortcutsOpen(false));
  const previewsRef = useRef(new Map<number, string>());
  const previewDataRef = useRef(new Map<string, string>());
  const prefetchBrain = useRef(new PrefetchBrain());
  const scrollProbe = useRef({ time: 0 });
  const previewFor = (index: number) => previewsRef.current.get(index);
  const rememberPreviewToken = (
    index: number,
    meta: { preview?: string; colorPreview?: string },
  ) => {
    const cache = previewDataRef.current;
    let dataUrl = "";
    if (meta.colorPreview) {
      dataUrl = cache.get(meta.colorPreview) ?? "";
      if (!dataUrl) {
        dataUrl = colorPreviewTokenToDataUrl(meta.colorPreview);
        if (dataUrl) cache.set(meta.colorPreview, dataUrl);
      }
    }
    if (!dataUrl && meta.preview) {
      dataUrl = cache.get(meta.preview) ?? "";
      if (!dataUrl) {
        dataUrl = previewTokenToDataUrl(meta.preview);
        if (dataUrl) cache.set(meta.preview, dataUrl);
      }
    }
    if (cache.size > 256) cache.clear();
    if (!dataUrl) return false;
    previewsRef.current.set(index, dataUrl);
    return true;
  };
  const automaticLayout = useRef(prefs.autoLayout);
  automaticLayout.current = prefs.autoLayout;
  const pagesRef = useRef<MangaPage[]>([]);
  pagesRef.current = pages;
  const blobUrlsRef = useRef<string[]>([]);
  const orderedChapters = useMemo(() => {
    const ordered = sortChapters(chapters, "asc");
    const seen = new Set<string>();
    return ordered.filter((c) => {
      const k = (c.volume || "") + "|" + (c.number || c.id);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }, [chapters]);
  const [nextSaved, setNextSaved] = useState(false);
  const [zoom, setZoom] = useState(1),
    [wide, setWide] = useState(() => matchMedia("(min-width:700px)").matches),
    [swipeOffset, setSwipeOffset] = useState({ dx: 0, dragging: false });
  const [scrubPreview, setScrubPreview] = useState<number | null>(null);
  const [scrubbing, setScrubbing] = useState(false);
  const [scrubImage, setScrubImage] = useState<{
    index: number;
    url: string;
  } | null>(null);
  const scrubTimer = useRef<number | undefined>(undefined);
  const scrubPending = useRef<number | null>(null);
  const scrubPointer = useRef(false);
  const [hudOpen, setHudOpen] = useState(false);
  useOverlayBack(hudOpen, () => setHudOpen(false));
  const ratioCache = useRef(new Map<number, number>());
  const ratioFor = (index: number) => {
    const measured = ratioCache.current.get(index);
    if (measured) return measured;
    const p = pages[index];
    if (p?.width && p?.height) return p.width / p.height;
    if (p?.url && !p.url.startsWith("blob:"))
      return cachedImageRatio(p.url)?.ratio;
    return undefined;
  };
  const spreadMode = prefs.mode === "paged" && !!prefs.spread && wide;
  const spreads: number[][] | null =
    spreadMode && pages.length
      ? planSpreads(pages.length, ratioFor, { offset: prefs.spreadOffset })
      : null;
  const spreadIndex = spreads
    ? spreads.findIndex((group) => group.includes(position))
    : -1;
  const baseStep = prefs.spread && wide && prefs.mode === "paged" ? 2 : 1;
  const page = anchorPage(position, pages.length, baseStep, spreads);
  const renderedPages = spreads
    ? spreads[Math.max(0, spreadIndex)] || [page]
    : Array.from({ length: baseStep }, (_, offset) => page + offset).filter(
        (index) => index < pages.length,
      );
  const step = spreads
    ? Math.max(1, renderedPages.length)
    : Math.max(1, renderedPages.length || baseStep);
  const end = page + step >= pages.length;
  // Keep zoom across in-place chapter switches; only page turns within a
  // chapter reset the zoom surface (same behavior as before for page turns).
  const [zoomKey, setZoomKey] = useState(0);
  const zoomChapterRef = useRef(displayChapter);
  const zoomPageRef = useRef(page);
  useEffect(() => {
    if (zoomChapterRef.current !== displayChapter) {
      zoomChapterRef.current = displayChapter;
      zoomPageRef.current = page;
      return;
    }
    if (zoomPageRef.current !== page) {
      zoomPageRef.current = page;
      setZoomKey((value) => value + 1);
    }
  }, [displayChapter, page]);
  const lastVisible = useRef(0);
  if (pages.length) lastVisible.current = page + step;
  const metaRequested = useRef(new Set<number>());
  const metaCollect = useRef<(() => void) | null>(null);
  const scrollDirection = useRef<1 | -1>(1);
  const lastScrollY = useRef(0);
  const prefetchedImages = useRef(new Set<string>());
  const prefetchedFrames = useRef(new Map<string, HTMLImageElement>());
  const prefetchedBytes = useRef(new Map<string, number>());
  const prefetchedTotalBytes = useRef(0);
  const prefetchBudgetRef = useRef(6_500_000);
  const prefetchedChapters = useRef(new Set<string>());
  const scrollAnchor = useRef<{
    index: number;
    top: number;
    scrollY: number;
  } | null>(null);
  const autoPauseUntil = useRef(0);
  const adaptive = useMemo(
    () =>
      readerAdaptiveProfile(signals, {
        mode: prefs.mode,
        width: prefs.width,
        quality: prefs.quality,
      }),
    [signals, prefs.mode, prefs.width, prefs.quality],
  );
  const imageWidth = useMemo(
    () =>
      spreadAwareImageWidth(
        adaptive.imageWidth,
        prefs.mode === "paged" && !!prefs.spread && wide,
      ),
    [adaptive.imageWidth, prefs.mode, prefs.spread, wide],
  );
  const fitHeightImageWidth = (index: number) => {
    if (
      prefs.quality === "original" ||
      prefs.mode !== "paged" ||
      prefs.fit !== "height" ||
      prefs.spread
    )
      return imageWidth;
    const ratio = ratioFor(index);
    if (!ratio || !Number.isFinite(ratio) || ratio <= 0) return imageWidth;
    const dpr = Math.max(1, Math.min(4, signals.devicePixelRatio || 1));
    const viewportH = typeof innerHeight === "number" ? innerHeight : 900;
    const viewportW = Math.max(
      320,
      signals.viewportWidth || (typeof innerWidth === "number" ? innerWidth : 1280),
    );
    // Fit-height displays the page at min(viewportWidth, usableHeight * ratio).
    const cssWidth = Math.min(
      viewportW,
      Math.max(160, (viewportH - 140) * ratio),
    );
    const aspectWidth = snapReaderWidth(cssWidth * dpr);
    return imageWidth ? Math.min(imageWidth, aspectWidth || imageWidth) : aspectWidth;
  };
  const zoomFetch = zoom > 1.15 ? Math.min(4, zoom) : 1;
  const urls = useMemo(() => {
    if (!pages.length) return [];
    if (source === "mochi") return pages.map((p) => pageProxy(p.url, source));
    if (blobUrls.length === pages.length) return blobUrls;
    return pages.map((p, index) => {
      let quality = prefs.quality;
      let width = fitHeightImageWidth(index);
      if (
        zoomFetch > 1 &&
        index === page &&
        quality !== "original"
      ) {
        const base = Math.max(width || 0, adaptive.imageWidth || 1600);
        width = Math.min(
          2560,
          snapReaderWidth(base * zoomFetch),
        );
        if (quality === "saver") quality = "auto";
      }
      return pageProxy(
        p.url,
        source,
        pageImageParams(quality, width),
      );
    });
  }, [
    pages,
    blobUrls,
    source,
    imageWidth,
    prefs.quality,
    prefs.mode,
    prefs.fit,
    prefs.spread,
    wide,
    ratioVersion,
    zoomFetch,
    page,
    adaptive.imageWidth,
    signals.devicePixelRatio,
    signals.viewportWidth,
  ]);
  // Fast scrubbing decouples the preview from the committed page: the small
  // thumbnail only updates after a short dwell, so dragging never fires a
  // burst of full-resolution page requests.
  useEffect(() => {
    if (scrubPreview === null) {
      setScrubImage(null);
      return;
    }
    const timer = window.setTimeout(() => {
      const raw = pages[scrubPreview]?.url;
      const fallback = urls[scrubPreview];
      if (!fallback) return;
      const url =
        !raw ||
        raw.startsWith("blob:") ||
        fallback.startsWith("blob:") ||
        source === "mochi"
          ? fallback
          : pageProxy(raw, source, {
              ...pageImageParams(prefs.quality, 180),
              priority: "low",
            });
      setScrubImage({ index: scrubPreview, url });
    }, 90);
    return () => window.clearTimeout(timer);
  }, [scrubPreview, pages, urls, source, prefs.quality]);
  useEffect(
    () => () => {
      if (scrubTimer.current !== undefined)
        window.clearTimeout(scrubTimer.current);
    },
    [],
  );
  const measuredRatio = useCallback((index: number, ratio: number) => {
    captureScrollAnchor();
    ratioCache.current.set(index, ratio);
    const raw = pagesRef.current[index]?.url;
    if (raw && !raw.startsWith("blob:")) rememberImageRatio(raw, ratio);
    setRatioVersion((version) => version + 1);
    requestAnimationFrame(() => restoreScrollAnchor());
  }, []);
  const virtualStrip = prefs.mode !== "paged" && urls.length > 0;
  const strip = virtualStrip
    ? stripWindow(page, urls.length, adaptive.windowRadius)
    : { start: 0, end: Math.max(0, urls.length - 1) };
  const stripStart = strip.start;
  const stripEnd = virtualStrip ? strip.end : urls.length - 1;
  // O(log N) height index powers vertical virtualization and scroll lookup
  // without mounting O(N) spacers or synchronous elementFromPoint hit tests.
  const layoutWidth = Math.max(
    160,
    Math.min(signals.viewportWidth || innerWidth, prefs.width),
  );
  const verticalGap = prefs.mode === "vertical" ? 10 : 0;
  const heightIndex = useMemo(() => {
    if (prefs.mode === "paged" || !urls.length) return new HeightIndex([]);
    return new HeightIndex(
      Array.from({ length: urls.length }, (_, index) =>
        estimatedPageSlotHeight(
          layoutWidth,
          ratioFor(index),
          index < urls.length - 1 ? verticalGap : 0,
        ),
      ),
    );
  }, [
    prefs.mode,
    urls.length,
    layoutWidth,
    verticalGap,
    pages,
    ratioVersion,
  ]);
  const heightIndexRef = useRef(heightIndex);
  heightIndexRef.current = heightIndex;
  const stripRef = useRef<HTMLDivElement>(null);
  useKeepScreenOn(true);
  useReadingSession(!loading && pages.length ? media : undefined);
  useEffect(() => {
    const update = () => setSignals(detectReaderSignals());
    const connection = readerConnection();
    connection?.addEventListener?.("change", update);
    let frame = 0;
    const resize = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        update();
      });
    };
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    window.addEventListener("resize", resize);
    window.addEventListener("orientationchange", resize);
    let reduced: MediaQueryList | undefined;
    try {
      reduced = matchMedia("(prefers-reduced-data: reduce)");
      reduced.addEventListener?.("change", update);
    } catch {}
    return () => {
      connection?.removeEventListener?.("change", update);
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
      window.removeEventListener("resize", resize);
      window.removeEventListener("orientationchange", resize);
      if (frame) cancelAnimationFrame(frame);
      reduced?.removeEventListener?.("change", update);
    };
  }, []);
  useEffect(() => () => flushImageRatios(), []);
  useEffect(() => {
    const m = matchMedia("(min-width:700px)"),
      f = () => setWide(m.matches);
    m.addEventListener("change", f);
    return () => m.removeEventListener("change", f);
  }, []);
  const abortDownload = useRef<AbortController | null>(null),
    pageRef = useRef(page),
    mediaRef = useRef(media),
    resume = useRef(false),
    jumpTarget = useRef<number | null>(null),
    reader = useRef<HTMLElement>(null),
    fullscreenAnchor = useRef<{ index: number; top: number } | null>(null),
    fullscreenRestoreToken = useRef(0),
    lastScrollAnchor = useRef<{ index: number; top: number } | null>(null);
  if (pages.length) pageRef.current = page;
  mediaRef.current = media;
  // Fullscreen moves scrolling from the document to the reader element. Keep
  // one scroll-root abstraction so virtualisation, resume, auto-scroll and
  // chapter-edge gestures all follow whichever surface actually scrolls.
  function scrollRoot() {
    return document.fullscreenElement === reader.current && reader.current
      ? reader.current
      : null;
  }
  function scrollTopNow() {
    return scrollRoot()?.scrollTop ?? window.scrollY;
  }
  function viewportHeightNow() {
    return scrollRoot()?.clientHeight ?? innerHeight;
  }
  function scrollToNow(top: number) {
    const root = scrollRoot();
    const next = Math.max(0, top);
    if (root) root.scrollTop = next;
    else window.scrollTo({ top: next, behavior: "auto" });
  }
  function scrollByNow(delta: number) {
    const root = scrollRoot();
    if (root) root.scrollTop = Math.max(0, root.scrollTop + delta);
    else window.scrollBy(0, delta);
  }
  function atScrollEndNow() {
    const root = scrollRoot();
    if (root)
      return root.scrollTop + root.clientHeight >= root.scrollHeight - 24;
    return (
      window.scrollY + innerHeight >=
      document.documentElement.scrollHeight - 24
    );
  }
  function captureReadingAnchor() {
    const strip = stripRef.current;
    if (!strip || !urls.length) return null;
    const index = Math.max(
      0,
      Math.min(urls.length - 1, pageRef.current),
    );
    return {
      index,
      top:
        strip.getBoundingClientRect().top +
        heightIndexRef.current.offsetOf(index),
    };
  }
  function restoreReadingAnchor(anchor: { index: number; top: number }) {
    const strip = stripRef.current;
    if (!strip) return false;
    const currentTop =
      strip.getBoundingClientRect().top +
      heightIndexRef.current.offsetOf(anchor.index);
    const delta = currentTop - anchor.top;
    if (Math.abs(delta) > 0.5) scrollToNow(scrollTopNow() + delta);
    lastScrollY.current = scrollTopNow();
    if (pageRef.current !== anchor.index) {
      pageRef.current = anchor.index;
      setPage(anchor.index);
    }
    lastScrollAnchor.current = {
      index: anchor.index,
      top:
        strip.getBoundingClientRect().top +
        heightIndexRef.current.offsetOf(anchor.index),
    };
    return true;
  }
  function scheduleReadingRestore(anchor: { index: number; top: number }) {
    fullscreenAnchor.current = anchor;
    lastScrollAnchor.current = anchor;
    const token = ++fullscreenRestoreToken.current;
    const apply = () => {
      if (fullscreenRestoreToken.current !== token) return;
      restoreReadingAnchor(anchor);
    };
    apply();
    requestAnimationFrame(() => {
      if (fullscreenRestoreToken.current !== token) return;
      apply();
      requestAnimationFrame(() => {
        if (fullscreenRestoreToken.current !== token) return;
        apply();
        fullscreenAnchor.current = null;
      });
    });
  }
  function currentBarAppearance() {
    const paper = prefsRef.current.background === "paper";
    return readerBarAppearance({
      surface: paper ? "paper" : "ink",
      theme: themeRef.current,
      explicitPaper: paper,
    });
  }
  function applyNativeImmersive(enabled: boolean) {
    if (!nativeImmersive) return;
    nativeImmersiveActiveRef.current = enabled;
    setNativeImmersiveActive(enabled);
    const appearance = currentBarAppearance();
    if (enabled) {
      void setNativeImmersive({
        enabled: true,
        lightBars: appearance.lightBars,
        backgroundColor: appearance.backgroundColor,
      });
    } else {
      void setNativeImmersive({
        enabled: false,
        lightBars: appearance.lightBars,
        backgroundColor: "",
      });
    }
  }
  useEffect(() => {
    if (!nativeImmersive) return;
    const appearance = readerBarAppearance({
      surface: prefs.background === "paper" ? "paper" : "ink",
      theme: app.prefs.theme,
      explicitPaper: prefs.background === "paper",
    });
    void setNativeImmersive({
      enabled: nativeImmersiveActiveRef.current,
      lightBars: appearance.lightBars,
      backgroundColor: nativeImmersiveActiveRef.current
        ? appearance.backgroundColor
        : "",
    });
  }, [nativeImmersive, app.prefs.theme, prefs.background]);
  function handleNativeBack() {
    const handled = (action: () => void) => {
      void resolveNativeBack(true);
      action();
    };
    if (shortcutsOpen) {
      handled(() => setShortcutsOpen(false));
      return;
    }
    if (settings) {
      handled(() => setSettings(false));
      return;
    }
    if (chaptersOpen) {
      handled(() => setChaptersOpen(false));
      return;
    }
    if (commentsOpen) {
      handled(() => setCommentsOpen(false));
      return;
    }
    if (hudOpen) {
      handled(() => setHudOpen(false));
      return;
    }
    if (
      nativeImmersiveActiveRef.current ||
      cleanModeRef.current ||
      !chromeRef.current
    ) {
      handled(() => {
        if (nativeImmersiveActiveRef.current) applyNativeImmersive(false);
        setChrome(true);
        setCleanMode(false);
      });
      return;
    }
    handled(() => back());
  }
  nativeBackHandlerRef.current = handleNativeBack;
  useEffect(() => {
    if (!nativeImmersive) return;
    return () => {
      void resetNativeImmersive();
    };
  }, [nativeImmersive]);
  useEffect(() => {
    if (!nativeImmersive) return;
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
      void setNativeBackIntercept(false);
    };
  }, [nativeImmersive]);
  useEffect(() => {
    if (!nativeImmersive || !nativeImmersiveActiveRef.current) return;
    const paper = prefs.background === "paper";
    void setNativeImmersive({
      enabled: true,
      lightBars: paper,
      backgroundColor: paper ? "#f2ede5" : "#0f0e13",
    });
  }, [nativeImmersive, prefs.background]);
  useEffect(() => {
    if (nativeImmersive) return;
    const changed = () => {
      const fullscreen = document.fullscreenElement === reader.current;
      if (!fullscreen) {
        setChrome(true);
        setCleanMode(false);
      }
      if (prefs.mode === "paged") {
        fullscreenAnchor.current = null;
        fullscreenRestoreToken.current++;
        return;
      }
      const anchor =
        fullscreenAnchor.current ||
        lastScrollAnchor.current ||
        captureReadingAnchor();
      if (anchor) scheduleReadingRestore(anchor);
    };
    document.addEventListener("fullscreenchange", changed);
    return () => document.removeEventListener("fullscreenchange", changed);
  }, [nativeImmersive, prefs.mode, urls.length]);
  function captureScrollAnchor() {
    if (!resume.current || jumpTarget.current !== null) return;
    const index = pageRef.current;
    const target = reader.current?.querySelector<HTMLElement>(
      '.manga-page[data-page="' +
        index +
        '"], .manga-spacer[data-page="' +
        index +
        '"]',
    );
    if (!target) return;
    const rect = target.getBoundingClientRect();
    if (rect.bottom < 0 || rect.top > viewportHeightNow()) return;
    scrollAnchor.current = { index, top: rect.top, scrollY: scrollTopNow() };
  }
  function restoreScrollAnchor() {
    const snapshot = scrollAnchor.current;
    scrollAnchor.current = null;
    if (!snapshot || !resume.current || jumpTarget.current !== null) return;
    const target = reader.current?.querySelector<HTMLElement>(
      '.manga-page[data-page="' +
        snapshot.index +
        '"], .manga-spacer[data-page="' +
        snapshot.index +
        '"]',
    );
    if (!target) return;
    const delta = target.getBoundingClientRect().top - snapshot.top;
    if (Math.abs(delta) > 0.5 && Math.abs(delta) < viewportHeightNow() * 2)
      scrollByNow(delta);
  }
  useEffect(() => {
    try {
      localStorage.setItem("mochi.manga.reader", JSON.stringify(prefs));
    } catch {}
  }, [prefs]);
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.readerSurface =
      prefs.background === "paper" ? "paper" : "ink";
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta)
      meta.setAttribute(
        "content",
        prefs.background === "paper" ? "#f2ede5" : "#0f0e13",
      );
  }, [prefs.background]);
  useEffect(() => {
    try {
      if (rememberLayout) {
        localStorage.setItem(
          profileStorageKey,
          JSON.stringify({
            mode: prefs.mode,
            autoLayout: prefs.autoLayout,
            direction: prefs.direction,
            fit: prefs.fit,
            spread: !!prefs.spread,
            spreadOffset: !!prefs.spreadOffset,
            width: prefs.width,
            tapZones: prefs.tapZones,
            autoCrop: !!prefs.autoCrop,
            guidedPanels: !!prefs.guidedPanels,
          }),
        );
      } else {
        localStorage.removeItem(profileStorageKey);
      }
    } catch {}
  }, [prefs, rememberLayout, profileStorageKey]);
  useEffect(() => {
    setPageAnalyses({});
  }, [displayChapter, source, id]);
  useEffect(() => {
    const c = new AbortController();
    mangaDetails(source, id, c.signal)
      .then((m) => {
        if (c.signal.aborted) return;
        setMedia(m);
        if (automaticLayout.current) {
          const preset = formatLayoutPreset(m.format);
          setPrefs((p) => ({
            ...p,
            mode: preset.mode,
            direction: preset.direction,
            fit: preset.fit,
          }));
        }
      })
      .catch(() => {});
    return () => c.abort();
  }, [source, id]);
  useEffect(() => {
    const c = new AbortController();
    chapterWindow(source, id, chapter, c.signal)
      .then((d) => {
        if (!c.signal.aborted) setChapters(d.chapters);
      })
      .catch(() => {});
    return () => c.abort();
  }, [source, id, chapter]);
  useEffect(
    () => () => {
      blobUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
      blobUrlsRef.current = [];
    },
    [],
  );
  useEffect(() => {
    const active = Boolean(pendingChapter) || (loading && !pages.length);
    if (!active) {
      setShowBootLoader(false);
      return;
    }
    const timer = window.setTimeout(() => setShowBootLoader(true), 120);
    return () => window.clearTimeout(timer);
  }, [pendingChapter, loading, pages.length]);
  useEffect(() => {
    const c = new AbortController();
    const requestedChapter = chapter;
    setError("");
    if (pagesRef.current.length) setPendingChapter(requestedChapter);
    else setLoading(true);
    resume.current = false;
    jumpTarget.current = null;
    const commit = (
      nextPages: MangaPage[],
      nextBlobs: string[],
      nextSaved: boolean,
      startPage?: number,
    ) => {
      if (c.signal.aborted) {
        nextBlobs.forEach((u) => URL.revokeObjectURL(u));
        return;
      }
      previewsRef.current.clear();
      previewDataRef.current.clear();
      prefetchBrain.current.reset();
      ratioCache.current.clear();
      metaRequested.current.clear();
      const previousBlobs = blobUrlsRef.current;
      blobUrlsRef.current = nextBlobs;
      previousBlobs.forEach((u) => {
        if (!nextBlobs.includes(u)) URL.revokeObjectURL(u);
      });
      let embeddedPreviews = false;
      nextPages.forEach((page, index) => {
        if (
          (page.preview || page.colorPreview) &&
          rememberPreviewToken(index, page)
        )
          embeddedPreviews = true;
      });
      if (embeddedPreviews) setPreviewVersion((version) => version + 1);
      const nextPage = Math.max(
        0,
        Math.min(
          startPage ?? readPosition(source, requestedChapter),
          Math.max(0, nextPages.length - 1),
        ),
      );
      pageRef.current = nextPage;
      setPage(nextPage);
      setPages(nextPages);
      setBlobUrls(nextBlobs);
      setSaved(nextSaved);
      setDisplayChapter(requestedChapter);
      setPendingChapter(null);
      setLoading(false);
      setError("");
      setFailedPages(new Set());
      setPageRetryToken(0);
      if (prefs.mode === "paged") {
        requestAnimationFrame(() => {
          if (c.signal.aborted) return;
          if (document.fullscreenElement === reader.current && reader.current)
            reader.current.scrollTop = 0;
          else window.scrollTo({ top: 0, behavior: "auto" });
        });
      }
    };
    async function resolveStartPage(nextPages: MangaPage[]): Promise<number> {
      const localPage = readPosition(source, requestedChapter);
      const point = mangaResumePoint({
        entries: entriesRef.current,
        history: historyRef.current,
        source,
        mangaId: id,
        chapterId: requestedChapter,
        localPage,
      });
      let nextPage = point.page;
      if (point.anchor?.format === "comic") {
        const anchor = anchorById(point.anchor.id);
        if (anchor?.format === "comic") {
          const resolved = await resolveComicAnchorPage(
            anchor,
            nextPages.length,
            nextPage,
            async (index) => {
              if (c.signal.aborted) return undefined;
              const raw = nextPages[index]?.url;
              if (!raw) return undefined;
              if (source !== "mochi" && !raw.startsWith("blob:")) {
                try {
                  return await mangaImageHash(raw, c.signal);
                } catch {
                  // Fall through to the proxy fingerprint (transcoded pages).
                }
              }
              return fingerprintUrl(pageProxy(raw, source), c.signal);
            },
            { signal: c.signal },
          );
          if (resolved !== null) nextPage = resolved;
        }
      }
      return Math.max(
        0,
        Math.min(nextPages.length - 1, Math.max(0, Math.floor(nextPage))),
      );
    }
    async function load() {
      try {
        const offline =
          source === "mochi"
            ? undefined
            : await cachedJson<DownloadedChapter>(
                chapterKey(source, requestedChapter),
              ).catch(() => undefined);
        if (
          offline &&
          Array.isArray(offline.pages) &&
          offline.pages.length <= 300 &&
          (!offline.mediaId ||
            !mediaRef.current ||
            offline.mediaId === mediaRef.current.id)
        ) {
          const blobs = await getFiles(
            offline.pages.map(
              (_, i) => chapterKey(source, requestedChapter) + ":" + i,
            ),
          ).catch(() => []);
          if (c.signal.aborted) return;
          if (
            blobs.length &&
            blobs.every((b) => b?.size && b.type.startsWith("image/"))
          ) {
            const startPage = await resolveStartPage(offline.pages);
            if (c.signal.aborted) return;
            const nextBlobs = blobs.map((b) => URL.createObjectURL(b!));
            commit(offline.pages, nextBlobs, true, startPage);
            return;
          }
        }
        if (!navigator.onLine && source !== "mochi")
          throw new Error(
            t(
              "This chapter isn’t downloaded on this device. Open a saved chapter from its chapter list.",
            ),
          );
        const d = await mangaPages(
          source,
          requestedChapter,
          prefs.quality,
          c.signal,
        );
        if (!d.pages.length)
          throw new Error(
            t(
              "This edition has no readable pages. Choose another chapter or source.",
            ),
          );
        if (c.signal.aborted) return;
        const startPage = await resolveStartPage(d.pages);
        if (c.signal.aborted) return;
        commit(d.pages, [], source === "mochi", startPage);
      } catch (e) {
        if (!c.signal.aborted) {
          setError((e as Error).message);
          setPendingChapter(null);
          setLoading(false);
        }
      }
    }
    void load();
    return () => {
      c.abort();
      abortDownload.current?.abort();
    };
  }, [source, chapter, prefs.quality, retry]);
  useEffect(() => {
    if (loading || !pages.length) return;
    savePosition(source, displayChapter, page);
  }, [page, source, displayChapter, pages.length, loading]);
  // Ask the server for cached image dimensions only for nearby pages whose
  // ratio we have never measured. The worker queue lives for the chapter and
  // is topped up as the reader moves, so fast page turns do not abort metadata
  // that is already ahead of the current page.
  useEffect(() => {
    if (
      loading ||
      !pages.length ||
      source === "mochi" ||
      blobUrls.length ||
      !navigator.onLine
    ) {
      metaCollect.current = null;
      return;
    }
    const controller = new AbortController();
    const queue: number[] = [];
    const failed = new Set<number>();
    const capacity = adaptive.saveData ? 6 : 16;
    const batchSize = adaptive.saveData ? 2 : adaptive.constrained ? 3 : 4;
    let active = 0;
    let running = false;
    let stopped = false;
    const pump = () => {
      if (stopped || controller.signal.aborted || running || !queue.length)
        return;
      const batch = queue.splice(0, batchSize);
      const urls = batch.map((index) => pages[index]?.url || "");
      active = batch.length;
      running = true;
      void (async () => {
        try {
          const results = await mangaImageMetaBatch(urls, controller.signal);
          if (stopped || controller.signal.aborted) return;
          let updated = false;
          let previewUpdated = false;
          let anchorCaptured = false;
          results.forEach((meta, offset) => {
            const index = batch[offset];
            const p = pages[index];
            if (!p?.url) return;
            if (
              Number.isFinite(meta.width) &&
              Number.isFinite(meta.height) &&
              meta.width! > 0 &&
              meta.height! > 0
            ) {
              if (!anchorCaptured) {
                captureScrollAnchor();
                anchorCaptured = true;
              }
              rememberImageDimensions(p.url, meta.width!, meta.height!);
              ratioCache.current.set(index, meta.width! / meta.height!);
              updated = true;
              if (rememberPreviewToken(index, meta)) previewUpdated = true;
            } else {
              failed.add(index);
              metaRequested.current.delete(index);
            }
          });
          if (updated) setRatioVersion((version) => version + 1);
          if (previewUpdated)
            setPreviewVersion((version) => version + 1);
        } catch {
          if (!stopped && !controller.signal.aborted)
            for (const index of batch) {
              failed.add(index);
              metaRequested.current.delete(index);
            }
        } finally {
          active = 0;
          running = false;
          if (!stopped && !controller.signal.aborted) {
            if (!queue.length) queueMicrotask(collect);
            else pump();
          }
        }
      })();
    };
    const collect = () => {
      if (stopped || controller.signal.aborted) return;
      const current = pageRef.current;
      const radius = Math.max(adaptive.activeRadius, 2);
      const priority: number[] = [];
      const add = (index: number) => {
        if (index >= 0 && index < pages.length && !priority.includes(index))
          priority.push(index);
      };
      for (let offset = 0; offset <= radius; offset++) {
        add(current - offset);
        if (offset) add(current + offset);
      }
      const ahead = adaptive.windowRadius + 6;
      for (
        let i = current + radius + 1;
        i <= Math.min(pages.length - 1, current + ahead);
        i++
      )
        add(i);
      for (const index of priority) {
        if (queue.length + active >= capacity) break;
        if (failed.has(index)) continue;
        const p = pages[index];
        if (!p?.url || (p.width && p.height)) continue;
        if (cachedImageRatio(p.url) || metaRequested.current.has(index))
          continue;
        metaRequested.current.add(index);
        queue.push(index);
      }
      pump();
    };
    metaCollect.current = collect;
    collect();
    return () => {
      stopped = true;
      controller.abort();
      if (metaCollect.current === collect) metaCollect.current = null;
      metaRequested.current.clear();
      queue.length = 0;
    };
  }, [
    loading,
    pages,
    source,
    blobUrls.length,
    adaptive.activeRadius,
    adaptive.windowRadius,
    adaptive.constrained,
    adaptive.saveData,
  ]);
  useEffect(() => {
    metaCollect.current?.();
  }, [page]);
  useLayoutEffect(() => {
    restoreScrollAnchor();
  }, [ratioVersion]);
  const openedWork = useRef(false);
  // Record one work visit per reader mount (including a direct link), never
  // once per chapter switch; chapter progress updates the same history visit.
  useEffect(() => {
    if (loading || !pages.length || !media || openedWork.current) return;
    openedWork.current = true;
    app.visit(media);
  }, [loading, pages.length, media?.id]);
  // Persist truthful work-level progress when the page or chapter changes
  // (not on every image intersection). Chapter one ending never completes a
  // multi-chapter work, re-reading never lowers progress, and the shelf only
  // becomes Completed at the final chapter's final page.
  useEffect(() => {
    if (loading || !pages.length) return;
    const m = mediaRef.current;
    if (!m) return;
    const chapterTotal = orderedChapters.length;
    const chapterPos = orderedChapters.findIndex(
      (c) => c.id === displayChapter,
    );
    const chapterIndex = chapterPos >= 0 ? chapterPos + 1 : 1;
    const chapterFraction = Math.min(
      1,
      Math.max(0, Math.min(pages.length, lastVisible.current) / pages.length),
    );
    const atLastEnd =
      chapterTotal > 0 &&
      chapterPos >= 0 &&
      chapterIndex >= chapterTotal &&
      chapterFraction >= 0.99;
    app.update(m.id, (latest) => {
      const computed =
        chapterTotal > 0
          ? Math.max(
              0,
              Math.min(
                100,
                Math.round(
                  (((chapterIndex - 1) + chapterFraction) / chapterTotal) *
                    100,
                ),
              ),
            )
          : latest.progress || 0;
      const progress = Math.max(latest.progress || 0, computed);
      const shelf = atLastEnd
        ? "Completed"
        : latest.shelf === "Completed"
          ? "Completed"
          : "In progress";
      const readerInfo = {
        ...latest.reader,
        source,
        mangaId: id,
        chapterId: displayChapter,
        page: pageRef.current,
        chapterNumber: chapterIndex,
        chapterTotal: chapterTotal || undefined,
      };
      const chapterProgress: Record<
        string,
        {
          page: number;
          pages: number;
          completed: boolean;
          updatedAt?: string;
        }
      > = {
        ...(latest.chapterProgress || {}),
        [displayChapter]: {
          page: pageRef.current,
          pages: pages.length,
          completed: chapterFraction >= 0.99,
          updatedAt: new Date().toISOString(),
        },
      };
      const chapterKeys = Object.keys(chapterProgress);
      if (chapterKeys.length > 300) {
        chapterKeys
          .sort((a, b) =>
            String(chapterProgress[a].updatedAt || "").localeCompare(
              String(chapterProgress[b].updatedAt || ""),
            ),
          )
          .slice(0, chapterKeys.length - 300)
          .forEach((key) => delete chapterProgress[key]);
      }
      return { progress, shelf, reader: readerInfo, chapterProgress };
    });
  }, [
    page,
    source,
    id,
    displayChapter,
    pages.length,
    loading,
    media?.id,
    orderedChapters,
  ]);
  // Durable comic anchor: best effort fingerprint of the page image on screen,
  // so a re-collected edition can find the page again by content. The scan is
  // deferred to idle time and cancelled when the reader moves on, so it never
  // competes with image decoding or hashes pages the reader only scrolled past.
  // Fingerprints must hash the original bytes, independent of the reader's
  // adaptive width/format, so anchors stay stable across devices and settings.
  const pageRaw = pages[page]?.url;
  const pageUrl =
    source === "mochi" || !pageRaw || pageRaw.startsWith("blob:")
      ? urls[page]
      : pageProxy(pageRaw, source);
  useEffect(() => {
    if (!media || (!pageUrl && !pageRaw)) return;
    let cancelled = false;
    const targetPage = page;
    const abort = new AbortController();
    const idle = window as unknown as {
      requestIdleCallback?: (
        callback: () => void,
        options?: { timeout: number },
      ) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    let idleId: number | undefined;
    let timer: number | undefined;
    const scan = () => {
      idleId = undefined;
      timer = undefined;
      if (cancelled) return;
      const fingerprint = pageRaw && !pageRaw.startsWith("blob:") && source !== "mochi"
        ? mangaImageHash(pageRaw, abort.signal).catch(() =>
            pageUrl ? fingerprintUrl(pageUrl, abort.signal) : undefined,
          )
        : pageUrl
          ? fingerprintUrl(pageUrl, abort.signal)
          : Promise.resolve(undefined);
      void fingerprint.then((hash) => {
        if (cancelled || !hash) return;
        const ref = saveAnchor(
          createComicAnchor({
            mediaId: media.id,
            page: targetPage,
            fingerprint: hash,
          }),
        );
        app.update(media.id, (latest) =>
          latest.reader ? { reader: { ...latest.reader, anchor: ref } } : {},
        );
      });
    };
    if (typeof idle.requestIdleCallback === "function")
      idleId = idle.requestIdleCallback(scan, { timeout: 2500 });
    else timer = window.setTimeout(scan, 350);
    return () => {
      cancelled = true;
      abort.abort();
      if (idleId !== undefined) idle.cancelIdleCallback?.(idleId);
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [pageUrl, pageRaw, media?.id, source]);
  const scrollToVirtualPage = useCallback((target: number) => {
    const strip = stripRef.current;
    if (!strip) return;
    const index = heightIndexRef.current;
    const y = Math.max(
      0,
      strip.getBoundingClientRect().top + scrollTopNow() + index.offsetOf(target) - 68,
    );
    scrollToNow(y);
  }, []);
  // One passive scroll listener owns the reading anchor. Page lookup is an
  // O(log N) binary-lifting query over the height index: no observer teardown,
  // no elementFromPoint hit tests, no O(N) spacer DOM. The reader element is
  // listened to as well because fullscreen makes it the scroll container.
  useEffect(() => {
    if (prefs.mode === "paged" || loading || !urls.length) return;
    let frame = 0;
    const onScroll = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (fullscreenAnchor.current) return;
        const y = scrollTopNow();
        if (Math.abs(y - lastScrollY.current) > 2) {
          const now = performance.now();
          if (scrollProbe.current.time)
            prefetchBrain.current.recordScroll(
              ((y - lastScrollY.current) /
                Math.max(1, now - scrollProbe.current.time)) *
                1000,
            );
          scrollProbe.current.time = now;
          scrollDirection.current = y > lastScrollY.current ? 1 : -1;
          lastScrollY.current = y;
          scrollAnchor.current = null;
        }
        if (!resume.current || jumpTarget.current !== null) {
          lastScrollAnchor.current = captureReadingAnchor();
          return;
        }
        const strip = stripRef.current;
        if (!strip) return;
        const stripTop = strip.getBoundingClientRect().top + y;
        const probe = Math.max(0, y + viewportHeightNow() * 0.2 - stripTop);
        const next = Math.max(
          0,
          Math.min(urls.length - 1, heightIndexRef.current.indexAt(probe)),
        );
        if (next !== pageRef.current) {
          pageRef.current = next;
          setPage(next);
        }
        lastScrollAnchor.current = captureReadingAnchor();
      });
    };
    const element = reader.current;
    window.addEventListener("scroll", onScroll, { passive: true });
    element?.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      element?.removeEventListener("scroll", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [prefs.mode, loading, urls.length]);
  const { current, nextChapter, previousChapter, editions } = useMemo(() => {
    const index = chapters.findIndex((c) => c.id === chapter);
    const current = chapters[index];
    if (!current) return { editions: [] };
    const editions = chapters.filter((c) => !differentChapter(current, c));
    const nextChapter = chapters.find(
      (c, i) => i > index && differentChapter(current, c),
    );
    let previousChapter;
    for (let i = index - 1; i >= 0; i--)
      if (differentChapter(current, chapters[i])) {
        previousChapter = chapters[i];
        break;
      }
    return { current, nextChapter, previousChapter, editions };
  }, [chapter, chapters]);
  const canContinue = Boolean(
    nextChapter && (app.online || nextSaved || source === "mochi"),
  );
  const navigateChapter = useCallback(
    (target?: Chapter) => {
      if (!target) return;
      app.navigate(chapterPath(source, id, target.id), { replace: true });
    },
    [app, source, id],
  );
  // Deliberate end-of-chapter transition. Scrolling to the bottom (for
  // comments or the end card) must never teleport the reader away.
  const PULL_THRESHOLD = 220;
  const edgeNavigateAt = useRef(0);
  const edgePullDistance = useRef(0);
  const edgeResetTimer = useRef<number | undefined>(undefined);
  const resetEdgePull = useCallback(() => {
    if (edgeResetTimer.current !== undefined) {
      window.clearTimeout(edgeResetTimer.current);
      edgeResetTimer.current = undefined;
    }
    edgePullDistance.current = 0;
    setPullProgress(0);
  }, []);
  const armEdgePull = useCallback(
    (distance: number) => {
      const clamped = Math.max(0, Math.min(PULL_THRESHOLD, distance));
      edgePullDistance.current = clamped;
      setPullProgress(clamped / PULL_THRESHOLD);
      if (edgeResetTimer.current !== undefined)
        window.clearTimeout(edgeResetTimer.current);
      edgeResetTimer.current = window.setTimeout(() => {
        edgeResetTimer.current = undefined;
        edgePullDistance.current = 0;
        setPullProgress(0);
      }, 650);
    },
    [PULL_THRESHOLD],
  );
  const commitEdgePull = useCallback(
    (target?: Chapter) => {
      const ready = edgePullDistance.current >= PULL_THRESHOLD;
      resetEdgePull();
      if (!ready || !target) return;
      const now = performance.now();
      if (now - edgeNavigateAt.current < 900) return;
      edgeNavigateAt.current = now;
      navigateChapter(target);
    },
    [PULL_THRESHOLD, navigateChapter, resetEdgePull],
  );
  useEffect(() => {
    if (prefs.mode === "paged" || prefs.chapterEdge !== "pull") resetEdgePull();
  }, [prefs.mode, prefs.chapterEdge, resetEdgePull]);
  useEffect(
    () => () => {
      if (edgeResetTimer.current !== undefined)
        window.clearTimeout(edgeResetTimer.current);
    },
    [],
  );
  const scrollPage = useCallback(
    (target: number) => {
      jumpTarget.current = target;
      requestAnimationFrame(() => {
        if (jumpTarget.current !== target) return;
        scrollToVirtualPage(target);
        requestAnimationFrame(() => {
          if (jumpTarget.current === target) jumpTarget.current = null;
        });
      });
    },
    [scrollToVirtualPage],
  );
  const move = useCallback(
    (delta: number) => {
      if (loading || !pages.length) return;
      if (prefs.mode === "paged") {
        const next =
          delta > 0
            ? nextPagedStep(pageRef.current, step, pages.length, spreads)
            : previousPagedStep(pageRef.current, step, pages.length, spreads);
        if (next === null) {
          if (delta > 0 && canContinue) navigateChapter(nextChapter);
          else if (
            delta < 0 &&
            previousChapter &&
            app.online
          )
            navigateChapter(previousChapter);
          return;
        }
        pageRef.current = next;
        setPage(next);
        return;
      }
      const target = pageAnchor(
        pageRef.current + delta * step,
        pages.length,
        step,
      );
      if (target === pageRef.current) return;
      pageRef.current = target;
      setPage(target);
      scrollPage(target);
    },
    [
      pages.length,
      prefs.mode,
      step,
      spreads,
      app.prefs.reducedMotion,
      loading,
      canContinue,
      navigateChapter,
      nextChapter,
      previousChapter,
      app.online,
      scrollPage,
    ],
  );
  function toggleFullscreen() {
    const releaseFullscreen = () => {
      fullscreenAnchor.current = null;
      fullscreenRestoreToken.current++;
    };
    const anchor = prefs.mode === "paged" ? null : captureReadingAnchor();
    if (anchor) fullscreenAnchor.current = anchor;
    const nativeActive = nativeImmersive && nativeImmersiveActiveRef.current;
    const htmlActive = !nativeImmersive && !!document.fullscreenElement;
    if (!nativeActive && !htmlActive) {
      const active = document.activeElement;
      fullscreenReturnFocus.current =
        active instanceof HTMLElement && active !== document.body
          ? active
          : fullscreenButton.current;
    }
    setSettings(false);
    setChrome(false);
    setCleanMode(true);
    reader.current?.focus({ preventScroll: true });
    if (nativeImmersive) {
      applyNativeImmersive(!nativeActive);
      return;
    }
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(releaseFullscreen);
    } else if (reader.current?.requestFullscreen) {
      void reader.current.requestFullscreen().catch(() => {
        releaseFullscreen();
        app.toast(
          t(
            "Immersive mode is on. Tap the center or press Escape to show controls.",
          ),
        );
      });
    }
  }
  useEffect(() => {
    const editableTarget = (target: EventTarget | null) =>
      target instanceof Element &&
      !!target.closest(
        'input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"],[role="searchbox"],[role="combobox"]',
      );
    const activationTarget = (target: EventTarget | null) =>
      target instanceof Element &&
      !!target.closest(
        'button,a[href],summary,[role="button"],[role="link"],[role="checkbox"],[role="switch"],[role="radio"],[role="tab"]',
      );
    const restoreFullscreenFocus = () => {
      const target = fullscreenReturnFocus.current;
      if (target?.isConnected) target.focus({ preventScroll: true });
      else fullscreenButton.current?.focus({ preventScroll: true });
    };
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const editable = editableTarget(e.target);
      if (e.key === "?") {
        if (
          editable ||
          e.altKey ||
          e.ctrlKey ||
          e.metaKey ||
          settings ||
          chaptersOpen ||
          commentsOpen
        )
          return;
        e.preventDefault();
        e.stopPropagation();
        setShortcutsOpen((v) => !v);
        return;
      }
      if (e.key === "Escape") {
        // Overlays own their own Escape handling (focus scopes and drawers);
        // only act here when no dialog is open so one press closes one layer.
        if (
          settings ||
          chaptersOpen ||
          commentsOpen ||
          shortcutsOpen ||
          hudOpen
        )
          return;
        if (
          document.fullscreenElement ||
          nativeImmersiveActiveRef.current ||
          !chrome ||
          cleanMode
        ) {
          e.preventDefault();
          setChrome(true);
          setCleanMode(false);
          if (nativeImmersiveActiveRef.current) applyNativeImmersive(false);
          if (nativeImmersive) restoreFullscreenFocus();
          else if (document.fullscreenElement) {
            const exit = document.exitFullscreen?.();
            if (exit && typeof exit.then === "function")
              void exit
                .catch(() => {})
                .finally(() => restoreFullscreenFocus());
            else restoreFullscreenFocus();
          } else restoreFullscreenFocus();
        }
        return;
      }
      if (settings || chaptersOpen || commentsOpen || shortcutsOpen) return;
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (editable) return;
      // Space activates a focused button/link natively; consuming it for page
      // navigation here would double-activate the focused control.
      if (e.key === " " && activationTarget(e.target)) return;
      const lower = e.key.toLowerCase();
      if (e.shiftKey && lower === "d") {
        e.preventDefault();
        setHudOpen((value) => !value);
        return;
      }
      if (lower === "f") {
        e.preventDefault();
        toggleFullscreen();
        return;
      }
      if (lower === "s") {
        e.preventDefault();
        setPrefs((v) => ({ ...v, autoLayout: false, spread: !v.spread }));
        return;
      }
      if (lower === "m") {
        e.preventDefault();
        setPrefs((v) => {
          const mode =
            v.mode === "paged"
              ? "vertical"
              : v.mode === "vertical"
                ? "webtoon"
                : "paged";
          return {
            ...v,
            autoLayout: false,
            mode,
            ...(mode === "webtoon" ? { fit: "width", direction: "ltr" } : {}),
          };
        });
        return;
      }
      if (lower === "b") {
        e.preventDefault();
        setPrefs((v) => ({
          ...v,
          background: v.background === "ink" ? "paper" : "ink",
        }));
        return;
      }
      if (lower === "n") {
        if (canContinue) {
          e.preventDefault();
          navigateChapter(nextChapter);
        }
        return;
      }
      if (lower === "p") {
        if (previousChapter && app.online) {
          e.preventDefault();
          navigateChapter(previousChapter);
        }
        return;
      }
      let d = keyboardPagedStep(e.key, prefs.direction);
      if (e.key === "ArrowDown" || e.key === "ArrowUp") d = 0;
      if (e.key === "ArrowDown" || e.key === "PageDown" || e.key === " ") d = 1;
      if (e.key === "ArrowUp" || e.key === "PageUp") d = -1;
      if (d) {
        e.preventDefault();
        move(d);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [
    move,
    prefs.direction,
    canContinue,
    navigateChapter,
    nextChapter,
    previousChapter,
    app.online,
    settings,
    chaptersOpen,
    commentsOpen,
    shortcutsOpen,
    hudOpen,
    chrome,
    cleanMode,
  ]);
  useEffect(() => {
    if (prefs.mode === "paged") {
      resume.current = false;
      return;
    }
    if (!loading && !resume.current && urls.length) {
      const target = pageRef.current;
      jumpTarget.current = target;
      const timer = window.setTimeout(() => {
        if (jumpTarget.current !== target) return;
        scrollToVirtualPage(target);
        resume.current = true;
        requestAnimationFrame(() => {
          if (jumpTarget.current === target) jumpTarget.current = null;
        });
      }, 0);
      return () => window.clearTimeout(timer);
    }
  }, [prefs.mode, loading, urls.length, scrollToVirtualPage, displayChapter]);
  const prefetchImage = useCallback(
    (url?: string, urgent = false, bytes = 0) => {
      if (!url || url.startsWith("blob:")) return;
      const cache = prefetchedImages.current;
      if (cache.has(url)) return;
      const estimated = Math.max(1, Math.round(bytes || 64_000));
      if (cache.size >= 48) {
        cache.clear();
        prefetchedBytes.current.clear();
        prefetchedTotalBytes.current = 0;
      }
      cache.add(url);
      prefetchedBytes.current.set(url, estimated);
      prefetchedTotalBytes.current += estimated;
      const frames = prefetchedFrames.current;
      const evict = (oldest: string) => {
        frames.delete(oldest);
        if (cache.delete(oldest)) {
          prefetchedTotalBytes.current = Math.max(
            0,
            prefetchedTotalBytes.current -
              (prefetchedBytes.current.get(oldest) || 0),
          );
          prefetchedBytes.current.delete(oldest);
        }
      };
      const image = new Image();
      // The immediate next page should win bandwidth over distant look-ahead.
      image.fetchPriority = urgent ? "high" : "low";
      image.src = url;
      frames.delete(url);
      frames.set(url, image);
      while (frames.size > 4) {
        const oldest = frames.keys().next().value;
        if (oldest === undefined) break;
        evict(oldest);
      }
      const limit = Math.max(4_000_000, prefetchBudgetRef.current * 2);
      while (prefetchedTotalBytes.current > limit && frames.size > 1) {
        const oldest = frames.keys().next().value;
        if (oldest === undefined || oldest === url) break;
        evict(oldest);
      }
      image.onerror = () => {
        if (frames.get(url) === image) evict(url);
        else {
          cache.delete(url);
          prefetchedTotalBytes.current = Math.max(
            0,
            prefetchedTotalBytes.current - estimated,
          );
          prefetchedBytes.current.delete(url);
        }
      };
      if (typeof image.decode === "function")
        void image.decode().catch(() => {});
    },
    [],
  );
  // Prefetch next/previous spreads when paged, or the pages just past the
  // mounted window in the current scroll direction for vertical/webtoon.
  useEffect(() => {
    if (loading || !urls.length || adaptive.prefetchDistance <= 0 || scrubbing)
      return;
    const now = performance.now();
    prefetchBrain.current.recordPage(page, now);
    const plan = prefetchBrain.current.recommend(now);
    const constraints = {
      saveData: adaptive.saveData,
      constrained: adaptive.constrained,
    };
    const distance = plannedPrefetchDistance(
      adaptive.prefetchDistance,
      plan,
      constraints,
    );
    const behind = adaptiveBehindDistance(
      adaptive.prefetchDistance,
      plan,
      constraints,
    );
    if (distance <= 0) return;
    const targets =
      prefs.mode === "paged"
        ? spreads
          ? (() => {
              const index = Math.max(
                0,
                spreads.findIndex((group) => group.includes(page)),
              );
              const list: number[] = [];
              const next = spreads[index + 1];
              const nextNext = spreads[index + 2];
              const previous = spreads[index - 1];
              if (next) list.push(...next);
              if (distance >= 3 && nextNext) list.push(...nextNext);
              if (behind > 0 && previous) list.push(...previous);
              return list.slice(0, 4);
            })()
          : (() => {
              const list: number[] = [];
              for (let offset = 1; offset <= distance; offset++) {
                const next = page + offset * step;
                if (next < urls.length) list.push(next);
              }
              for (let offset = 1; offset <= behind; offset++) {
                const previous = page - offset * step;
                if (previous >= 0) list.push(previous);
              }
              return list.slice(0, 4);
            })()
        : verticalPrefetchTargets(
            stripStart,
            stripEnd,
            urls.length,
            scrollDirection.current,
            distance,
          );
    const budget = prefetchByteBudget({
      quality: prefs.quality,
      mode: prefs.mode,
      imageWidth,
      saveData: adaptive.saveData,
      constrained: adaptive.constrained,
    });
    prefetchBudgetRef.current = budget;
    if (budget <= 0) return;
    const picked = selectPrefetchWithinBudget(
      prefetchCandidates(targets, pages, {
        imageWidth,
        quality: prefs.quality,
        ratioFor,
      }),
      budget,
    );
    picked.forEach((candidate, i) =>
      prefetchImage(
        urls[candidate.index],
        i === 0,
        candidate.estimatedBytes,
      ),
    );
  }, [
    page,
    step,
    urls,
    pages,
    imageWidth,
    prefs.mode,
    prefs.quality,
    loading,
    adaptive.prefetchDistance,
    adaptive.saveData,
    adaptive.constrained,
    stripStart,
    stripEnd,
    prefetchImage,
    spreads,
    scrubbing,
    previewVersion,
  ]);
  // Binge-reading warmup: near a chapter edge, prefetch the adjacent chapter's
  // manifest and first page so continuing feels immediate.
  useEffect(() => {
    if (
      loading ||
      !pages.length ||
      !app.online ||
      source === "mochi" ||
      adaptive.prefetchDistance <= 0 ||
      scrubbing
    )
      return;
    const adjacent =
      page + step >= pages.length - 2
        ? nextChapter
        : page <= 1
          ? previousChapter
          : undefined;
    if (!adjacent) return;
    const key = [source, adjacent.id, prefs.quality, imageWidth].join(":");
    if (prefetchedChapters.current.has(key)) return;
    if (prefetchedChapters.current.size >= 24) prefetchedChapters.current.clear();
    prefetchedChapters.current.add(key);
    const chapterBudget = Math.max(
      1,
      Math.floor(
        prefetchByteBudget({
          quality: prefs.quality,
          mode: prefs.mode,
          imageWidth,
          saveData: adaptive.saveData,
          constrained: adaptive.constrained,
        }) * 0.45,
      ),
    );
    void mangaPages(source, adjacent.id, prefs.quality)
      .then((d) => {
        // Warm the first two pages of the adjacent chapter (manifest + bytes)
        // within a bounded slice of the byte budget.
        const picked = selectPrefetchWithinBudget(
          prefetchCandidates([0, 1], d.pages, {
            imageWidth,
            quality: prefs.quality,
            ratioFor,
          }),
          chapterBudget,
        );
        for (const candidate of picked) {
          const target = d.pages[candidate.index];
          if (!target?.url) continue;
          prefetchImage(
            pageProxy(
              target.url,
              source,
              pageImageParams(prefs.quality, imageWidth),
            ),
            false,
            candidate.estimatedBytes,
          );
        }
      })
      .catch(() => {
        prefetchedChapters.current.delete(key);
      });
  }, [
    loading,
    pages.length,
    app.online,
    source,
    page,
    step,
    nextChapter?.id,
    previousChapter?.id,
    prefs.quality,
    prefs.mode,
    imageWidth,
    adaptive.prefetchDistance,
    adaptive.saveData,
    adaptive.constrained,
    prefetchImage,
    scrubbing,
  ]);
  useEffect(() => {
    let active = true;
    if (source === "mochi") {
      setNextSaved(true);
      return;
    }
    setNextSaved(false);
    if (!app.online && nextChapter)
      cachedJson<DownloadedChapter>(chapterKey(source, nextChapter.id))
        .then((d) => {
          if (active) setNextSaved(Boolean(d));
        })
        .catch(() => {});
    return () => {
      active = false;
    };
  }, [app.online, source, nextChapter?.id]);
  function back() {
    app.back(mangaPath(source, id), mangaPath(source, id));
  }
  async function save() {
    const c = new AbortController();
    abortDownload.current = c;
    setDownloading(true);
    setDownloaded(0);
    try {
      await downloadChapter(
        source,
        displayChapter,
        pages,
        media?.title || t("Manga"),
        setDownloaded,
        c.signal,
        media?.id || source + ":" + id,
        id,
        prefs.quality,
        chapters.find((item) => item.id === displayChapter) || current,
      );
      recordChapterDownload(
        media ?? ({ id: source + ":" + id, title: t("Manga") } as Media),
        source,
        displayChapter,
        pages,
      );
      setSaved(true);
      if (media) app.update(media.id, { offline: true });
      app.toast(t("Chapter saved for offline reading ♡"));
    } catch (e) {
      if (!c.signal.aborted) app.toast((e as Error).message);
    } finally {
      setDownloading(false);
    }
  }
  useEffect(() => {
    if (
      !prefs.autoScroll ||
      prefs.mode === "paged" ||
      loading ||
      !pages.length ||
      settings
    )
      return;
    let frame = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(64, now - last);
      last = now;
      if (now >= autoPauseUntil.current && !document.hidden)
        scrollByNow((prefs.autoScroll * dt) / 1000);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [prefs.autoScroll, prefs.mode, loading, pages.length, settings]);
  const toneFilter =
    {
      none: "none",
      warm: "sepia(0.22) saturate(1.08)",
      gray: "grayscale(1)",
      contrast: "contrast(1.18) brightness(1.03)",
      invert: "invert(1) hue-rotate(180deg)",
    }[prefs.tone] || "none";
  const touch = useRef<{ x: number; y: number } | null>(null);
  const swipe = useRef({
    startX: 0,
    startY: 0,
    lastX: 0,
    lastT: 0,
    velocity: 0,
    active: false,
    dx: 0,
  });
  const sliderMax = spreads
    ? spreads.length
    : pageAnchor(pages.length - 1, pages.length, step) + 1;
  const sliderValue = spreads
    ? Math.max(1, spreadIndex + 1)
    : Math.min(page + 1, pages.length || 1);
  const shownPage = scrubPreview ?? page;
  const shownSliderValue =
    scrubbing && scrubPreview !== null
      ? spreads
        ? Math.max(1, spreads.findIndex((group) => group.includes(scrubPreview)) + 1)
        : Math.min(pages.length || 1, scrubPreview + 1)
      : sliderValue;
  const progress = pages.length
    ? Math.min(
        100,
        Math.round((Math.min(pages.length, page + step) / pages.length) * 100),
      )
    : 0;
  const chapterCommentScope = current
    ? chapterScope(
        current.number,
        chapters.some(
          (c) =>
            c.number === current.number &&
            c.volume &&
            current.volume &&
            c.volume !== current.volume,
        )
          ? current.volume
          : undefined,
      )
    : "";
  const chapterNeedle = chapterFilter.trim().toLowerCase();
  const filteredChapters = sortChapters(
    chapterNeedle
      ? chapters.filter((c) =>
          [c.number, c.title || "", c.group || "", c.language || ""]
            .join(" ")
            .toLowerCase()
            .includes(chapterNeedle),
        )
      : chapters,
    chapterOrder,
  );
  const selectChapters = sortChapters(chapters, chapterOrder);
  const chapterSaved = useMemo(() => {
    const entry =
      app.entries.find(
        (e) => e.reader?.source === source && e.reader?.mangaId === id,
      ) ||
      app.entries.find(
        (e) => e.media.mangaSource === source && e.media.sourceId === id,
      );
    return entry?.chapterProgress || {};
  }, [app.entries, source, id]);
  const chapterMarker = (chapterId: string) => {
    if (chapterId === chapter) return t("Now reading");
    const saved = chapterSaved[chapterId];
    if (!saved) return "";
    if (saved.completed) return t("Read");
    if (saved.page > 0) return t("Page {page}", { page: saved.page + 1 });
    return "";
  };
  const guidedActive =
    prefs.mode === "paged" &&
    !!prefs.guidedPanels &&
    !spreads &&
    !!urls[page];
  const chapterLanguage =
    current?.language || media?.languages?.[0] || "en";
  const rtlText = isRtlLanguage(chapterLanguage);
  const errorVerdict = error ? failureVerdict(error) : null;
  const errorRecovery = errorVerdict ? recoverySummary(errorVerdict) : "";
  const pageFailureVerdict = failureVerdict(
    failedPages.size ? { message: "unavailable" } : "",
  );
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className={
        "immersive-reader manga-reader " +
        (!chrome ? "chrome-hidden " : "") +
        (prefs.brightness !== 1 || prefs.tone !== "none" ? "has-tone " : "") +
        prefs.background +
        " mode-" +
        prefs.mode +
        " fit-" +
        prefs.fit
      }
      ref={reader}
      data-native-immersive={nativeImmersiveActive ? "true" : undefined}
      onWheel={(event) => {
        jumpTarget.current = null;
        autoPauseUntil.current = performance.now() + 2500;
        if (event.ctrlKey || event.metaKey) return;
        if (prefs.mode === "paged" || event.deltaY <= 4) return;
        const target = event.target;
        if (
          target instanceof Element &&
          target.closest(
            ".chapter-end, .media-comments, .reader-drawer, [data-reader-drawer]",
          )
        )
          return;
        if (
          !end ||
          !canContinue ||
          !nextChapter ||
          prefs.chapterEdge === "button" ||
          !atScrollEndNow()
        )
          return;
        if (prefs.chapterEdge === "auto") {
          const now = performance.now();
          if (now - edgeNavigateAt.current < 900) return;
          edgeNavigateAt.current = now;
          navigateChapter(nextChapter);
          return;
        }
        armEdgePull(edgePullDistance.current + event.deltaY * 0.55);
        if (edgePullDistance.current >= PULL_THRESHOLD)
          commitEdgePull(nextChapter);
      }}
      onPointerDown={() => {
        autoPauseUntil.current = performance.now() + 2500;
        // Pointer-down speculation: warm the worker decode pool for the next
        // paged turn before the click actually fires.
        if (prefs.mode === "paged" && !loading && urls.length) {
          const next = nextPagedStep(
            pageRef.current,
            step,
            urls.length,
            spreads,
          );
          const targets =
            next === null
              ? []
              : [next, nextPagedStep(next, step, urls.length, spreads)];
          for (const target of targets)
            if (
              target !== null &&
              urls[target] &&
              !urls[target].startsWith("blob:")
            )
              decodePool.prefetch(urls[target], true);
        }
      }}
      onTouchStart={() => {
        jumpTarget.current = null;
        autoPauseUntil.current = performance.now() + 2500;
      }}
      style={
        {
          "--manga-width": prefs.width + "px",
          "--reader-brightness": prefs.brightness,
          "--reader-tone": toneFilter,
        } as React.CSSProperties
      }
    >
      <header
        className={
          "immersive-header " + (!chrome ? "reader-chrome-hidden" : "")
        }
      >
        <button
          className="icon-button"
          aria-label={t("Back to chapters")}
          onClick={back}
        >
          <ArrowLeft size={21} />
        </button>
        <div
          className="reader-title"
          dir={rtlText ? "rtl" : undefined}
          lang={chapterLanguage || undefined}
        >
          <h1>
            {media?.title ||
              (loading ? t("Loading manga…") : t("Manga reader"))}
          </h1>
          <span>
            {current
              ? t("Chapter {number}", { number: current.number }) +
                (current.title ? " · " + current.title : "")
              : t("Manga reader")}{" "}
            ·{" "}
            <bdi dir="ltr">
              {page + 1} / {pages.length || "…"}
            </bdi>
          </span>
        </div>
        <div
          className="layout-quick"
          role="group"
          aria-label={t("Quick reading layout")}
        >
          <button
            aria-pressed={prefs.mode === "paged"}
            onClick={() =>
              setPrefs((v) => ({
                ...v,
                autoLayout: false,
                mode: "paged",
                fit: "height",
              }))
            }
          >
            <BookOpen size={17} />
            {t("Pages")}
          </button>
          <button
            aria-pressed={prefs.mode === "webtoon"}
            onClick={() =>
              setPrefs((v) => ({
                ...v,
                autoLayout: false,
                mode: "webtoon",
                fit: "width",
              }))
            }
          >
            <ScrollText size={17} />
            {t("Long strip")}
          </button>
        </div>
        <select
          className="chapter-select"
          aria-label={t("Choose chapter")}
          value={chapter}
          onChange={(e) =>
            app.navigate(chapterPath(source, id, e.target.value), {
              replace: true,
            })
          }
        >
          {!current && (
            <option value={chapter}>{t("Current chapter")}</option>
          )}
          {selectChapters.map((c) => {
            const marker = chapterMarker(c.id);
            const label = [c.group, c.title, c.language]
              .filter(Boolean)
              .join(" - ");
            return (
              <option key={c.id} value={c.id}>
                {c.volume
                  ? t("Vol. {volume}", { volume: c.volume }) + " "
                  : ""}
                {t("Chapter {number}", { number: c.number })}
                {label ? " - " + label : ""}
                {marker ? " (" + marker + ")" : ""}
              </option>
            );
          })}
        </select>
        <button
          className="icon-button manga-comments-button"
          aria-label={t("Chapter comments")}
          aria-expanded={commentsOpen}
          disabled={!media || !current}
          onClick={() => {
            setSettings(false);
            setCommentsOpen(true);
          }}
        >
          <MessageCircle size={20} />
        </button>
        <button
          ref={settingsButton}
          className="icon-button"
          aria-label={t("Reader settings")}
          aria-expanded={settings}
          aria-haspopup="dialog"
          onClick={() => setSettings((v) => !v)}
        >
          <Settings2 size={21} />
        </button>
        <button
          ref={fullscreenButton}
          className="icon-button fullscreen-button"
          aria-label={t("Fullscreen reader")}
          onClick={toggleFullscreen}
        >
          <Maximize size={20} />
        </button>
        <div className="reader-progress" aria-hidden="true">
          <span style={{ width: progress + "%" }} />
        </div>
      </header>
      {settings && (
        <>
          <div
            className="reader-sheet-backdrop"
            aria-hidden="true"
            onClick={() => setSettings(false)}
          />
          <div
            ref={settingsPanel}
            className="manga-settings"
            role="dialog"
            aria-modal="true"
            aria-label={t("Reader settings panel")}
            tabIndex={-1}
          >
            <div className="sheet-head">
              <div>
                <h2>{t("Reader settings")}</h2>
                <p>{t("Make this corner yours")}</p>
              </div>
              <button
                className="icon-button"
                aria-label={t("Close reader settings")}
                onClick={() => setSettings(false)}
              >
                <X size={20} />
              </button>
            </div>
            <div className="sheet-scroll">
              <section className="settings-group">
                <h3>{t("Layout")}</h3>
                <div className="settings-grid">
                  <label>
                    {t("Reading mode")}
                    <select
                      aria-label={t("Reading mode")}
                      value={prefs.autoLayout ? "auto" : prefs.mode}
                      onChange={(e) => {
                        const preset = formatLayoutPreset(media?.format);
                        setPrefs((v) => ({
                          ...v,
                          autoLayout: e.target.value === "auto",
                          mode:
                            e.target.value === "auto"
                              ? preset.mode
                              : (e.target.value as ReaderPrefs["mode"]),
                          direction:
                            e.target.value === "auto"
                              ? preset.direction
                              : v.direction,
                          fit:
                            e.target.value === "auto" ? preset.fit : v.fit,
                        }));
                      }}
                    >
                      <option value="auto">
                        {t("Automatic · pages or strips")}
                      </option>
                      <option value="paged">{t("One page at a time")}</option>
                      <option value="vertical">
                        {t("Continuous scroll · spaced")}
                      </option>
                      <option value="webtoon">
                        {t("Webtoon · seamless long strip")}
                      </option>
                    </select>
                  </label>
                  <label>
                    {t("Reading direction")}
                    <select
                      aria-label={t("Reading direction")}
                      value={prefs.direction}
                      onChange={(e) =>
                        setPrefs((v) => ({
                          ...v,
                          autoLayout: false,
                          direction: e.target.value as ReaderPrefs["direction"],
                        }))
                      }
                    >
                      <option value="rtl">{t("Right to left · manga")}</option>
                      <option value="ltr">{t("Left to right · comics")}</option>
                    </select>
                  </label>
                  <label>
                    {t("Page fit")}
                    <select
                      aria-label={t("Page fit")}
                      value={prefs.fit}
                      onChange={(e) =>
                        setPrefs((v) => ({
                          ...v,
                          autoLayout: false,
                          fit: e.target.value as ReaderPrefs["fit"],
                        }))
                      }
                    >
                      <option value="height">{t("Fit to screen")}</option>
                      <option value="width">{t("Fit width")}</option>
                    </select>
                  </label>
                  <label>
                    {t("Reading background")}
                    <select
                      aria-label={t("Reading background")}
                      value={prefs.background}
                      onChange={(e) =>
                        setPrefs((v) => ({
                          ...v,
                          background: e.target.value as ReaderPrefs["background"],
                        }))
                      }
                    >
                      <option value="ink">{t("Ink · dark")}</option>
                      <option value="paper">{t("Paper · light")}</option>
                    </select>
                  </label>
                </div>
                <label className="settings-toggle-row">
                  <input
                    type="checkbox"
                    checked={rememberLayout}
                    onChange={(e) => setRememberLayout(e.target.checked)}
                  />
                  <span>{t("Remember layout for this title")}</span>
                </label>
                {editions.length > 1 && (
                  <label className="settings-wide">
                    {t("Translation group")}
                    <select
                      aria-label={t("Translation group")}
                      value={chapter}
                      onChange={(e) =>
                        app.navigate(chapterPath(source, id, e.target.value), {
                          replace: true,
                        })
                      }
                    >
                      {editions.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.group || t("Uncredited")} · {c.language}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <label className="settings-toggle-row">
                  <input
                    type="checkbox"
                    checked={!!prefs.spread}
                    onChange={(e) =>
                      setPrefs((p) => ({ ...p, spread: e.target.checked }))
                    }
                  />
                  <span>{t("Double-page spreads on wide screens")}</span>
                </label>
                <label className="settings-toggle-row">
                  <input
                    type="checkbox"
                    checked={!!prefs.spreadOffset}
                    disabled={!prefs.spread}
                    onChange={(e) =>
                      setPrefs((p) => ({
                        ...p,
                        spreadOffset: e.target.checked,
                      }))
                    }
                  />
                  <span>{t("Keep first page solo as cover")}</span>
                </label>
                <label className="settings-range">
                  <span>
                    {t("Maximum page width")}
                    <output>{prefs.width}px</output>
                  </span>
                  <input
                    type="range"
                    min="400"
                    max="1400"
                    step="50"
                    value={prefs.width}
                    onChange={(e) =>
                      setPrefs((v) => ({ ...v, width: Number(e.target.value) }))
                    }
                  />
                </label>
              </section>
              <section className="settings-group">
                <h3>{t("Quality")}</h3>
                <label>
                  {t("Image quality")}
                  <select
                    aria-label={t("Image quality")}
                    value={prefs.quality}
                    disabled={saved}
                    onChange={(e) =>
                      setPrefs((v) => ({
                        ...v,
                        quality: e.target.value as ReaderPrefs["quality"],
                      }))
                    }
                  >
                    <option value="auto">{t("Auto (recommended)")}</option>
                    <option value="high">{t("High")}</option>
                    <option value="original">{t("Original")}</option>
                    <option value="saver">{t("Data saver")}</option>
                  </select>
                </label>
              </section>
              <section className="settings-group">
                <h3>{t("Reading aids")}</h3>
                <div className="settings-grid">
                  <label>
                    {t("Tap zones")}
                    <select
                      aria-label={t("Tap zones")}
                      value={prefs.tapZones}
                      onChange={(e) =>
                        setPrefs((v) => ({
                          ...v,
                          tapZones: e.target.value as ReaderPrefs["tapZones"],
                        }))
                      }
                    >
                      <option value="edges">
                        {t("Standard edges turn pages")}
                      </option>
                      <option value="reverse">{t("Swapped edges")}</option>
                      <option value="off">
                        {t("Off - tap toggles controls")}
                      </option>
                    </select>
                  </label>
                  <label>
                    {t("End of chapter")}
                    <select
                      aria-label={t("End of chapter behavior")}
                      value={prefs.chapterEdge}
                      onChange={(e) =>
                        setPrefs((v) => ({
                          ...v,
                          chapterEdge: e.target
                            .value as ReaderPrefs["chapterEdge"],
                        }))
                      }
                    >
                      <option value="pull">{t("Pull to continue")}</option>
                      <option value="button">{t("Button only")}</option>
                      <option value="auto">{t("Wheel / swipe advance")}</option>
                    </select>
                  </label>
                  <label>
                    {t("Page tone")}
                    <select
                      aria-label={t("Page tone")}
                      value={prefs.tone}
                      onChange={(e) =>
                        setPrefs((v) => ({
                          ...v,
                          tone: e.target.value as ReaderPrefs["tone"],
                        }))
                      }
                    >
                      <option value="none">{t("Original")}</option>
                      <option value="warm">{t("Warm paper")}</option>
                      <option value="gray">{t("Grayscale")}</option>
                      <option value="contrast">{t("High contrast")}</option>
                      <option value="invert">{t("Smart invert")}</option>
                    </select>
                  </label>
                  <label>
                    {t("Auto-scroll")}
                    <select
                      aria-label={t("Auto-scroll speed")}
                      value={prefs.autoScroll}
                      onChange={(e) =>
                        setPrefs((v) => ({
                          ...v,
                          autoScroll: Number(e.target.value),
                        }))
                      }
                    >
                      <option value={0}>{t("Off")}</option>
                      <option value={30}>{t("Slow")}</option>
                      <option value={60}>{t("Medium")}</option>
                      <option value={120}>{t("Fast")}</option>
                    </select>
                  </label>
                </div>
                <label className="settings-toggle-row">
                  <input
                    type="checkbox"
                    checked={!!prefs.autoCrop}
                    onChange={(e) =>
                      setPrefs((v) => ({ ...v, autoCrop: e.target.checked }))
                    }
                  />
                  <span>{t("Auto-trim scan borders")}</span>
                </label>
                <label className="settings-toggle-row">
                  <input
                    type="checkbox"
                    checked={!!prefs.guidedPanels}
                    onChange={(e) => {
                      const enabled = e.target.checked;
                      setPrefs((v) => ({
                        ...v,
                        guidedPanels: enabled,
                        ...(enabled
                          ? {
                              autoLayout: false,
                              mode: "paged" as const,
                              fit: "height" as const,
                            }
                          : {}),
                      }));
                      if (enabled) setSettings(false);
                    }}
                  />
                  <span>
                    {t("Guided panel view · camera moves panel to panel")}
                  </span>
                </label>
                <label className="settings-toggle-row">
                  <input
                    type="checkbox"
                    checked={hudOpen}
                    onChange={(e) => setHudOpen(e.target.checked)}
                  />
                  <span>{t("Performance HUD · Shift + D")}</span>
                </label>
                <label className="settings-range">
                  <span>
                    {t("Brightness")}
                    <output>{Math.round(prefs.brightness * 100)}%</output>
                  </span>
                  <input
                    type="range"
                    aria-label={t("Page brightness")}
                    min="0.5"
                    max="1.25"
                    step="0.05"
                    value={prefs.brightness}
                    onChange={(e) =>
                      setPrefs((v) => ({
                        ...v,
                        brightness: Number(e.target.value),
                      }))
                    }
                  />
                </label>
              </section>
              {urls.length > 1 && (
                <section className="settings-group">
                  <details className="page-map">
                    <summary>
                      {t("Jump to a page")} ·{" "}
                      <bdi dir="ltr">
                        {page + 1} / {urls.length}
                      </bdi>
                    </summary>
                    <div>
                      {urls.map((url, i) => (
                        <button
                          key={i}
                          aria-label={t("Jump to page {page}", {
                            page: i + 1,
                          })}
                          aria-current={i === page ? "page" : undefined}
                          onClick={() => {
                            const n = spreads
                              ? spreads.find((group) => group.includes(i))?.[0] ?? i
                              : pageAnchor(i, pages.length, step);
                            pageRef.current = n;
                            setPage(n);
                            setSettings(false);
                            if (prefs.mode !== "paged") scrollPage(n);
                          }}
                        >
                          {saved && urls.length <= 120 && (
                            <img
                              src={url}
                              alt=""
                              loading="lazy"
                              decoding="async"
                            />
                          )}
                          {i + 1}
                        </button>
                      ))}
                    </div>
                  </details>
                </section>
              )}
              <section className="settings-group settings-actions-group">
                <div className="settings-actions">
                  <button
                    className="button primary reader-download"
                    disabled={saved || downloading || !pages.length}
                    onClick={() => void save()}
                  >
                    {saved ? (
                      <>
                        <Check size={16} />
                        {t("Saved offline")}
                      </>
                    ) : (
                      <>
                        <Download size={16} />
                        {downloading
                          ? t("Saving {downloaded} / {total}", {
                              downloaded,
                              total: pages.length,
                            })
                          : t("Download chapter")}
                      </>
                    )}
                  </button>
                  {downloading && (
                    <button
                      className="button"
                      onClick={() => abortDownload.current?.abort()}
                    >
                      {t("Cancel download")}
                    </button>
                  )}
                </div>
                <div className="settings-links">
                  <button
                    className="text-link"
                    onClick={() =>
                      app.navigate(
                        "/manga/search/" +
                          encodeURIComponent(media?.title || ""),
                      )
                    }
                  >
                    {t("Find another source / edition")}
                  </button>
                  {!saved && (
                    <button
                      className="text-link"
                      onClick={() => {
                        setRetry((v) => v + 1);
                        setSettings(false);
                      }}
                    >
                      {t("Refresh chapter image links")}
                    </button>
                  )}
                </div>
              </section>
              <p className="settings-hint">
                {t(
                  "Pinch, double-tap or Ctrl+wheel to zoom around the pointer. Drag a zoomed page to pan. Shortcuts: arrows/Space turn pages, F fullscreen, S spreads, M mode, N/P chapters, B background, ? shortcuts.",
                )}
              </p>
            </div>
          </div>
        </>
      )}
      {pendingChapter && showBootLoader && (
        <div className="manga-chapter-pending" role="status" aria-live="polite">
          <span className="reader-spinner" aria-hidden="true" />
          <span>
            {current
              ? t("Loading chapter {number}…", { number: current.number })
              : t("Loading next chapter…")}
          </span>
        </div>
      )}
      {loading && !pages.length && showBootLoader && (
        <div className="reader-loading manga-reader-loading">
          <MediaLoadingScreen
            media={media ?? { title: t("Mochi reader"), cover: "" }}
            label={t("Preparing this chapter’s pages…")}
          />
        </div>
      )}
      {error && (
        <div className="reader-notice manga-error" role="alert">
          <BookOpen size={35} />
          <h2>{t("A pause between chapters")}</h2>
          <p>{error}</p>
          {errorVerdict && (
            <p className="recovery-health">
              {errorRecovery} —{" "}
              {recoverySuggestions({
                error,
                failedCount: failedPages.size,
                sourceName: media?.source,
                hasEditions: Boolean(media?.title),
                online: app.online,
              })[0]?.detail}
            </p>
          )}
          <div className="row reader-recovery-actions">
            <button
              className="button"
              onClick={() => {
                setError("");
                setRetry((v) => v + 1);
              }}
            >
              {t("Retry chapter")}
            </button>
            <button className="button" onClick={back}>
              {t("Choose another chapter")}
            </button>
            <button
              className="button"
              onClick={() =>
                app.navigate(
                  "/manga/search/" + encodeURIComponent(media?.title || ""),
                )
              }
            >
              {t("Find another edition")}
            </button>
            <button
              className="button"
              onClick={() => app.navigate("/workbench")}
            >
              {t("Check source health")}
            </button>
          </div>
        </div>
      )}
      {!loading && !error && failedPages.size > 0 && (
        <div className="manga-page-recovery" role="status">
          <p>
            <strong>
              {failedPages.size === 1
                ? t("{count} page couldn’t load.", { count: failedPages.size })
                : t("{count} pages couldn’t load.", {
                    count: failedPages.size,
                  })}
            </strong>{" "}
            {recoverySummary(pageFailureVerdict)} —{" "}
            {t(
              "retry the batch or switch to another edition if the source stays unhealthy.",
            )}
          </p>
          <div className="row">
            <button
              className="button"
              onClick={() => {
                setFailedPages(new Set());
                setPageRetryToken((value) => value + 1);
              }}
            >
              {t("Retry failed pages ({count})", {
                count: failedPages.size,
              })}
            </button>
            <button
              className="button"
              onClick={() => app.navigate("/workbench")}
            >
              {t("Check source health")}
            </button>
            <button
              className="button"
              onClick={() =>
                app.navigate(
                  "/manga/search/" + encodeURIComponent(media?.title || ""),
                )
              }
            >
              {t("Find a healthy edition")}
            </button>
          </div>
        </div>
      )}
      {!loading && urls.length > 0 && (
        <div
          className="manga-canvas"
          onClick={(e) => {
            if (zoom > 1 || (e.target as HTMLElement).closest("button")) return;
            const rect = e.currentTarget.getBoundingClientRect(),
              x = (e.clientX - rect.left) / rect.width;
            if (
              prefs.mode === "paged" &&
              prefs.tapZones !== "off" &&
              (x < 0.25 || x > 0.75)
            ) {
              const left = x < 0.25;
              const forwardOnLeft =
                prefs.tapZones === "reverse"
                  ? prefs.direction !== "rtl"
                  : prefs.direction === "rtl";
              move(forwardOnLeft === left ? 1 : -1);
            } else {
              if (nativeImmersiveActiveRef.current) applyNativeImmersive(false);
              setChrome((v) => !v);
              setCleanMode(false);
            }
          }}
          onTouchStart={(e) => {
            if (e.touches.length !== 1 || zoom > 1) {
              touch.current = null;
              swipe.current.active = false;
              return;
            }
            if (prefs.mode !== "paged") resetEdgePull();
            const point = e.touches[0];
            touch.current = { x: point.clientX, y: point.clientY };
            swipe.current = {
              startX: point.clientX,
              startY: point.clientY,
              lastX: point.clientX,
              lastT: performance.now(),
              velocity: 0,
              active: prefs.mode === "paged",
              dx: 0,
            };
          }}
          onTouchMove={(e) => {
            if (e.touches.length !== 1 || zoom > 1) return;
            const point = e.touches[0];
            if (prefs.mode !== "paged") {
              if (!touch.current) return;
              if (
                prefs.chapterEdge === "pull" &&
                end &&
                canContinue &&
                nextChapter &&
                atScrollEndNow()
              ) {
                const pull = touch.current.y - point.clientY;
                if (pull > 0) armEdgePull(pull);
                else if (edgePullDistance.current > 0) resetEdgePull();
              }
              return;
            }
            if (!swipe.current.active) return;
            const dx = point.clientX - swipe.current.startX;
            const dy = point.clientY - swipe.current.startY;
            if (Math.abs(dx) <= 6 || Math.abs(dx) <= Math.abs(dy) * 1.1)
              return;
            if (e.cancelable) e.preventDefault();
            const now = performance.now();
            const elapsed = Math.max(1, now - swipe.current.lastT);
            swipe.current.velocity =
              (point.clientX - swipe.current.lastX) / elapsed;
            swipe.current.lastX = point.clientX;
            swipe.current.lastT = now;
            swipe.current.dx = dx;
            setSwipeOffset({
              dx: rubberBand(dx, innerWidth),
              dragging: true,
            });
          }}
          onTouchCancel={() => {
            swipe.current.active = false;
            touch.current = null;
            setSwipeOffset({ dx: 0, dragging: false });
            resetEdgePull();
          }}
          onTouchEnd={(e) => {
            if (!touch.current || zoom > 1) return;
            const dx = e.changedTouches[0].clientX - touch.current.x;
            const dy = e.changedTouches[0].clientY - touch.current.y;
            if (prefs.mode !== "paged") {
              if (prefs.chapterEdge === "pull") commitEdgePull(nextChapter);
              else resetEdgePull();
              touch.current = null;
              return;
            }
            const gesture = swipe.current;
            swipe.current.active = false;
            setSwipeOffset({ dx: 0, dragging: false });
            if (gesture.active && (gesture.dx !== 0 || Math.abs(dx) > 12)) {
              const release = swipeRelease({
                dx: gesture.dx || dx,
                velocity: gesture.velocity,
                viewportWidth: innerWidth,
                direction: prefs.direction,
              });
              if (release.direction !== 0) move(release.direction);
              else if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5)
                move(
                  (dx > 0 ? 1 : -1) * (prefs.direction === "rtl" ? 1 : -1),
                );
              touch.current = null;
              return;
            }
            if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5)
              move((dx > 0 ? 1 : -1) * (prefs.direction === "rtl" ? 1 : -1));
            touch.current = null;
          }}
          style={
            prefs.mode === "paged" && zoom <= 1
              ? {
                  transform:
                    swipeOffset.dx !== 0
                      ? `translate3d(${swipeOffset.dx}px, 0, 0)`
                      : undefined,
                  transition: swipeOffset.dragging
                    ? "none"
                    : "transform 180ms cubic-bezier(0.2, 0.8, 0.2, 1)",
                  willChange: swipeOffset.dx !== 0 ? "transform" : undefined,
                }
              : undefined
          }
        >
          {prefs.mode === "paged" ? (
            guidedActive ? (
              <GuidedPanelStage
                key={displayChapter + ":guided:" + page}
                url={urls[page]}
                page={page}
                totalPages={urls.length}
                direction={prefs.direction}
                onPage={(next) => {
                  pageRef.current = next;
                  setPage(next);
                }}
                onExit={() =>
                  setPrefs((value) => ({ ...value, guidedPanels: false }))
                }
              />
            ) : (
              <ZoomSurface
                pageKey={"zoom:" + zoomKey}
                onZoom={setZoom}
                controls={chrome}
              >
                <PagedSpread
                  chapter={displayChapter}
                  page={page}
                  step={step}
                  urls={urls}
                  direction={prefs.direction}
                  language={app.prefs.language}
                  ratioFor={ratioFor}
                  onRatio={measuredRatio}
                  zoom={zoom}
                  tone={prefs.tone}
                  brightness={prefs.brightness}
                  previewFor={previewFor}
                  autoCrop={prefs.autoCrop}
                  guidedPanels={prefs.guidedPanels}
                  onAnalysis={recordAnalysis}
                  retryToken={pageRetryToken}
                  onFailure={markPageFailed}
                />
              </ZoomSurface>
            )
          ) : (
            <ZoomSurface
              pageKey={"zoom:strip:" + displayChapter}
              onZoom={setZoom}
              controls={chrome}
              className="zoom-surface-strip"
            >
            <div
              className="manga-virtual-strip"
              ref={stripRef}
              data-total-pages={urls.length}
              style={{ height: heightIndex.totalHeight() + "px" }}
            >
              {(() => {
                // O(K) mounted window: never allocate an intermediate array
                // proportional to the chapter's page count.
                const items: React.ReactNode[] = [];
                const end = Math.min(stripEnd, urls.length - 1);
                for (let i = Math.max(0, stripStart); i <= end; i++) {
                  const u = urls[i];
                  if (!u) continue;
                  const gap = i < urls.length - 1 ? verticalGap : 0;
                  items.push(
                    <PageImage
                      key={displayChapter + ":" + i + ":" + u}
                      url={u}
                      index={i}
                      active={Math.abs(page - i) <= adaptive.activeRadius}
                      language={app.prefs.language}
                      priority={i === page}
                      aspect={ratioFor(i)}
                      onRatio={measuredRatio}
                      virtualTop={heightIndex.offsetOf(i)}
                      virtualHeight={Math.max(1, heightIndex.heightOf(i) - gap)}
                      previewUrl={previewFor(i)}
                      autoCrop={prefs.autoCrop}
                      guidedPanels={prefs.guidedPanels}
                      onAnalysis={recordAnalysis}
                      retryToken={pageRetryToken}
                      onFailure={markPageFailed}
                    />,
                  );
                }
                return items;
              })()}
            </div>
            </ZoomSurface>
          )}
        </div>
      )}
      {!loading && !pendingChapter && pages.length > 0 && end && (
        <section className="chapter-end">
          <ReaderEndCard
            kind="chapter"
            media={media}
            title={media?.title}
            heading={t("A chapter well spent")}
            completed={end}
            onComplete={() => {
              if (!media) return;
              app.update(media.id, (latest) => {
                const chapterProgress = {
                  ...(latest.chapterProgress || {}),
                  [displayChapter]: {
                    page: Math.max(0, pages.length - 1),
                    pages: pages.length,
                    completed: true,
                    updatedAt: new Date().toISOString(),
                  },
                };
                return {
                  chapterProgress,
                  ...(nextChapter
                    ? {}
                    : { shelf: "Completed" as const, progress: 100 }),
                };
              });
              app.toast(
                nextChapter
                  ? t("Chapter marked as read.")
                  : t("Marked the series as completed ♡"),
              );
            }}
            primary={
              nextChapter
                ? {
                    label: t("Continue to chapter {number}", {
                      number: nextChapter.number,
                    }),
                    disabled: !app.online && !nextSaved,
                    onClick: () => navigateChapter(nextChapter),
                  }
                : undefined
            }
            secondary={
              !nextChapter
                ? { label: t("Back to all chapters"), onClick: back }
                : undefined
            }
            showCommentsHint
          />
          {media && current && chapterCommentScope && (
            <MediaComments media={media} scope={chapterCommentScope} />
          )}
        </section>
      )}
      {prefs.mode !== "paged" &&
        pullProgress > 0.03 &&
        nextChapter &&
        canContinue && (
          <div
            className={
              "chapter-pull-indicator" +
              (pullProgress >= 1 ? " is-ready" : "")
            }
            style={
              {
                "--pull-progress": Math.min(1, pullProgress),
              } as React.CSSProperties
            }
            aria-hidden="true"
          >
            <span className="chapter-pull-ring" />
            <span>
              {pullProgress >= 1
                ? t("Release for chapter {number}", {
                    number: nextChapter.number,
                  })
                : t("Keep pulling for chapter {number}", {
                    number: nextChapter.number,
                  })}
            </span>
          </div>
        )}
      <footer
        className={
          "immersive-footer " + (!chrome ? "reader-chrome-hidden" : "")
        }
      >
        <button
          className="icon-button chapter-list-button"
          aria-label={t("Chapter list")}
          onClick={() => {
            setSettings(false);
            setChaptersOpen(true);
          }}
        >
          <List size={19} />
        </button>
        {previousChapter && (
          <button
            className="button previous-chapter"
            onClick={() => navigateChapter(previousChapter)}
          >
            {t("Previous chapter")}
          </button>
        )}
        <div className="reader-nav">
          <button
            className="icon-button"
            aria-label={t("Previous page")}
            disabled={loading || !pages.length || page === 0}
            onClick={() => move(-1)}
          >
            {prefs.direction === "rtl" ? (
              <ChevronRight size={22} />
            ) : (
              <ChevronLeft size={22} />
            )}
          </button>
                    <label className="reader-page-slider">
            <span
              className="reader-page-count-label"
              dir={rtlUi ? "rtl" : "ltr"}
            >
              <bdi>
                {t("Page {page}", {
                  page:
                    shownPage +
                    1 +
                    (step === 2 && shownPage + 1 < pages.length
                      ? "–" + (shownPage + 2)
                      : ""),
                })}
              </bdi>{" "}
              <small>
                <bdi>/ {pages.length || "…"}</bdi>
              </small>
            </span>
            {scrubPreview !== null && (
              <span className="reader-scrub-preview" aria-hidden="true">
                {scrubImage?.index === scrubPreview && (
                  <img
                    key={scrubImage.index}
                    src={scrubImage.url}
                    alt=""
                    decoding="async"
                    fetchPriority="low"
                  />
                )}
                <b dir={rtlUi ? "rtl" : "ltr"}>
                  {t("Page {page}", { page: scrubPreview + 1 })}
                </b>
              </span>
            )}
            <input
              aria-label={t("Go to manga page")}
              type="range"
              min="1"
              step={spreads ? 1 : step}
              max={sliderMax}
              value={shownSliderValue}
              style={
                {
                  "--reader-progress":
                    ((Math.min(page + 1, pages.length || 1) - 1) /
                      Math.max(1, pages.length - 1)) *
                      100 +
                    "%",
                } as React.CSSProperties
              }
              disabled={loading || !pages.length}
              onPointerDown={() => {
                if (scrubTimer.current !== undefined) {
                  window.clearTimeout(scrubTimer.current);
                  scrubTimer.current = undefined;
                }
                scrubPointer.current = true;
                scrubPending.current = page;
                setScrubbing(true);
                setScrubPreview(page);
              }}
              onPointerUp={() => {
                scrubPointer.current = false;
                if (scrubTimer.current !== undefined) {
                  window.clearTimeout(scrubTimer.current);
                  scrubTimer.current = undefined;
                }
                const target = scrubPending.current;
                scrubPending.current = null;
                setScrubPreview(null);
                setScrubbing(false);
                if (target !== null && target !== page) {
                  pageRef.current = target;
                  setPage(target);
                  if (prefs.mode !== "paged") scrollPage(target);
                }
              }}
              onPointerCancel={() => {
                scrubPointer.current = false;
                if (scrubTimer.current !== undefined) {
                  window.clearTimeout(scrubTimer.current);
                  scrubTimer.current = undefined;
                }
                scrubPending.current = null;
                setScrubPreview(null);
                setScrubbing(false);
              }}
              onChange={(e) => {
                const value = Number(e.target.value);
                const n = spreads
                  ? spreads[
                      Math.max(0, Math.min(spreads.length - 1, value - 1))
                    ][0]
                  : pageAnchor(value - 1, pages.length, step);
                scrubPending.current = n;
                setScrubPreview(n);
                const commit = () => {
                  pageRef.current = n;
                  setPage(n);
                  if (prefs.mode !== "paged") scrollPage(n);
                };
                if (scrubPointer.current || scrubbing) {
                  if (scrubTimer.current !== undefined)
                    window.clearTimeout(scrubTimer.current);
                  scrubTimer.current = window.setTimeout(() => {
                    scrubTimer.current = undefined;
                    const latest = scrubPending.current;
                    if (latest !== null) {
                      pageRef.current = latest;
                      setPage(latest);
                      if (prefs.mode !== "paged") scrollPage(latest);
                    }
                  }, 140);
                } else commit();
              }}
              onBlur={() => {
                scrubPointer.current = false;
                if (scrubTimer.current !== undefined) {
                  window.clearTimeout(scrubTimer.current);
                  scrubTimer.current = undefined;
                }
                if (scrubbing && scrubPending.current !== null) {
                  const target = scrubPending.current;
                  pageRef.current = target;
                  setPage(target);
                  if (prefs.mode !== "paged") scrollPage(target);
                }
                scrubPending.current = null;
                setScrubPreview(null);
                setScrubbing(false);
              }}
            />
          </label>
          <button
            className="icon-button"
            aria-label={t("Next page")}
            disabled={loading || !pages.length || (end && !canContinue)}
            onClick={() => move(1)}
          >
            {prefs.direction === "rtl" ? (
              <ChevronLeft size={22} />
            ) : (
              <ChevronRight size={22} />
            )}
          </button>
        </div>
        {nextChapter && (
          <button
            className="button next-chapter"
            aria-label={t("Next chapter")}
            disabled={!app.online && !nextSaved}
            title={
              !app.online && !nextSaved
                ? t("Download this chapter while online to read it offline.")
                : undefined
            }
            onClick={() => navigateChapter(nextChapter)}
          >
            <span>{t("Next chapter")}</span>
            {prefs.direction === "rtl" ? (
              <ChevronsLeft size={16} />
            ) : (
              <ChevronsRight size={16} />
            )}
          </button>
        )}
      </footer>
      {commentsOpen && media && current && chapterCommentScope && (
        <ReaderDrawer
          title={t("Chapter {number} comments", { number: current.number })}
          label={t("Chapter comments")}
          onClose={() => setCommentsOpen(false)}
          className="comments-drawer"
        >
          <MediaComments
            embedded
            defaultOpen
            media={media}
            scope={chapterCommentScope}
          />
        </ReaderDrawer>
      )}
      {chaptersOpen && (
        <ReaderDrawer
          title={t("Chapters")}
          label={t("Chapter list")}
          onClose={() => {
            setChaptersOpen(false);
            setChapterFilter("");
          }}
          className="chapters-drawer"
        >
          <input
            className="chapter-search"
            type="search"
            aria-label={t("Search chapters")}
            placeholder={t("Search chapters, groups, languages…")}
            value={chapterFilter}
            maxLength={100}
            onChange={(e) => setChapterFilter(e.target.value)}
          />
          <label className="chapter-drawer-order">
            {t("Order")}{" "}
            <select
              aria-label={t("Chapter order")}
              value={chapterOrder}
              onChange={(e) =>
                changeChapterOrder(e.target.value === "asc" ? "asc" : "desc")
              }
            >
              <option value="desc">{t("Latest first")}</option>
              <option value="asc">{t("Oldest first")}</option>
            </select>
          </label>
          <div className="chapter-drawer-list">
            {filteredChapters.map((c) => {
              const isCurrent = c.id === chapter;
              return (
                <button
                  key={c.id}
                  type="button"
                  className={
                    "chapter-drawer-row" + (isCurrent ? " is-current" : "")
                  }
                  aria-current={isCurrent ? "page" : undefined}
                  onClick={() => {
                    setChaptersOpen(false);
                    setChapterFilter("");
                    if (!isCurrent) navigateChapter(c);
                  }}
                >
                  <span>
                    <strong>
                      {c.volume
                        ? t("Vol. {volume}", { volume: c.volume }) + " · "
                        : ""}
                      {t("Chapter {number}", { number: c.number })}
                    </strong>
                    <small>
                      {[c.title, c.group, c.language]
                        .filter(Boolean)
                        .join(" · ") || t("Untitled")}
                    </small>
                  </span>
                  {(() => {
                    const marker = chapterMarker(c.id);
                    return marker ? (
                      <span className="pill">{marker}</span>
                    ) : null;
                  })()}
                </button>
              );
            })}
            {!filteredChapters.length && (
              <p className="quiet-note">{t("No chapters match that search.")}</p>
            )}
          </div>
          {previousChapter && (
            <button
              className="button"
              onClick={() => {
                setChaptersOpen(false);
                navigateChapter(previousChapter);
              }}
            >
              {t("Previous chapter")}
            </button>
          )}
        </ReaderDrawer>
      )}
      {hudOpen &&
        (() => {
          const plan = prefetchBrain.current.recommend();
          const brain = prefetchBrain.current.stats();
          return (
            <ReaderPerformanceHud
              onClose={() => setHudOpen(false)}
              info={{
                mode:
                  (prefs.mode === "paged"
                    ? t("paged")
                    : prefs.mode === "vertical"
                      ? t("vertical")
                      : t("webtoon")) +
                  (prefs.spread && wide ? " · " + t("spread") : "") +
                  (prefs.autoCrop ? " · " + t("crop") : ""),
                page: page + 1 + " / " + urls.length,
                chapter: current
                  ? t("Ch. {number}", { number: current.number })
                  : undefined,
                brain:
                  plan.mode +
                  " · " +
                  t("ahead") +
                  " " +
                  plan.ahead +
                  " · " +
                  t("dwell") +
                  " " +
                  brain.dwellEma +
                  "ms",
              }}
            />
          );
        })()}
      {shortcutsOpen && (
        <div
          className="reader-shortcuts-backdrop"
          onClick={() => setShortcutsOpen(false)}
        >
          <div
            ref={shortcutsPanel}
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
              <dt>← / → / Space / PageUp / PageDown</dt>
              <dd>{t("Turn pages or scroll")}</dd>
              <dt>F</dt>
              <dd>{t("Fullscreen / immersive mode")}</dd>
              <dt>S</dt>
              <dd>{t("Toggle double-page spreads")}</dd>
              <dt>M</dt>
              <dd>{t("Cycle paged / vertical / webtoon")}</dd>
              <dt>N / P</dt>
              <dd>{t("Next / previous chapter")}</dd>
              <dt>B</dt>
              <dd>{t("Switch ink / paper background")}</dd>
              <dt>Ctrl + wheel / pinch / double-tap</dt>
              <dd>{t("Zoom around pointer")}</dd>
              <dt>Shift + D</dt>
              <dd>{t("Toggle Stats for nerds performance HUD")}</dd>
              <dt>?</dt>
              <dd>{t("Toggle this shortcut sheet")}</dd>
            </dl>
          </div>
        </div>
      )}
      {!chrome && (
        <button
          className={
            "reader-show-controls" + (cleanMode ? " reader-focus-controls" : "")
          }
          aria-label={t("Show reader controls")}
          onClick={() => {
            if (nativeImmersiveActiveRef.current) applyNativeImmersive(false);
            setChrome(true);
            setCleanMode(false);
          }}
        >
          <Settings2 size={19} />
        </button>
      )}
    </main>
  );
}
