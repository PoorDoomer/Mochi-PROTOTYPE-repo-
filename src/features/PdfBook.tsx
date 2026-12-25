import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useFocusScope } from "../core/focus";
import { Minus, Plus, Search, X } from "lucide-react";
import { useApp } from "../core/Store";
import { translator } from "../core/i18n";
import { analyzePageLuma, rgbaToLuma, type PageAnalysis } from "../core/reader/panel-detection";
import {
  extractPdfReferences,
  findPdfReferenceTarget,
  type PdfReference,
} from "../core/reader/pdf-references";
import { drawPageToCanvas } from "../core/reader/shader-pipeline";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import {
  hasActiveSelection,
  isInteractiveTarget,
  isTapGesture,
  swipeStep,
  tapZoneStep,
} from "../core/reader/reader-interaction";
import {
  loadPdfSettingsFrom,
  savePdfSettingsTo,
  type PdfReaderSettings,
} from "../core/reader/pdf-settings";
import { TTS_RATES } from "../core/reader/tts";
import { useReaderTts } from "../components/useReaderTts";
import {
  pdfFitScale,
  pdfSearchPages,
  pdfStepZoom,
  pdfTextLayerPosition,
  type PdfFitMode,
} from "../core/reader-formats";
import {
  acceptedPage,
  anchorById,
  createPdfAnchor,
  resolveAnchor,
  saveAnchor,
  type AnchorCandidate,
} from "../core/anchors";

type PdfDocument = import("pdfjs-dist").PDFDocumentProxy;
type PdfTextContent = Awaited<
  ReturnType<import("pdfjs-dist").PDFPageProxy["getTextContent"]>
>;
type PdfLib = typeof import("pdfjs-dist");
type RenderEntry = {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  analysis?: PageAnalysis;
};
type RenderHandle = { promise: Promise<RenderEntry>; cancel: () => void };
type PdfOutlineNode = {
  title: string;
  dest?: unknown;
  items?: PdfOutlineNode[];
};

function flattenOutline(
  nodes: PdfOutlineNode[],
  depth = 0,
  out: { title: string; dest?: unknown; depth: number }[] = [],
) {
  for (const node of nodes || []) {
    if (!node || typeof node.title !== "string") continue;
    out.push({ title: node.title, dest: node.dest, depth });
    if (Array.isArray(node.items) && depth < 3)
      flattenOutline(node.items, depth + 1, out);
  }
  return out;
}

const DEFAULT_DIMS = { width: 612, height: 792 };
const RENDER_CACHE_LIMIT = 8;
const TEXT_CACHE_LIMIT = 24;
const CONTENT_CACHE_LIMIT = 16;
const CONTINUOUS_RADIUS = 2;

export type { PdfReaderSettings } from "../core/reader/pdf-settings";
export function loadPdfSettings(): PdfReaderSettings {
  return loadPdfSettingsFrom();
}
export function savePdfSettings(settings: PdfReaderSettings) {
  return savePdfSettingsTo(settings);
}

function clampPage(index: number, total: number) {
  return Math.max(0, Math.min(Math.max(0, total - 1), index));
}

function PdfCanvasPage({
  doc,
  pdfjs,
  pageIndex,
  scale,
  density,
  render,
  content,
  searchTerm,
  crop = false,
  night = false,
  onReady,
  onError,
  onInternalLink,
}: {
  doc: PdfDocument;
  pdfjs: PdfLib | null;
  pageIndex: number;
  scale: number;
  density: number;
  render: (
    doc: PdfDocument,
    pageIndex: number,
    scale: number,
    density: number,
  ) => RenderHandle;
  content: (doc: PdfDocument, pageIndex: number) => Promise<PdfTextContent>;
  searchTerm: string;
  crop?: boolean;
  night?: boolean;
  onReady: (pageIndex: number) => void;
  onError: (message: string) => void;
  onInternalLink?: (dest: unknown) => void;
}) {
  const app = useApp();
  const t = translator(app.prefs.language);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textRef = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [croppedPage, setCroppedPage] = useState(false);
  const [links, setLinks] = useState<
    {
      id: string;
      left: number;
      top: number;
      width: number;
      height: number;
      url?: string;
      dest?: unknown;
      title: string;
    }[]
  >([]);

  useEffect(() => {
    let active = true;
    setReady(false);
    const handle = render(doc, pageIndex, scale, density);
    handle.promise
      .then((entry) => {
        if (!active || !canvasRef.current) return;
        const target = canvasRef.current;
        const bounds =
          crop && entry.analysis?.cropped
            ? entry.analysis.contentBounds
            : { x: 0, y: 0, width: 1, height: 1 };
        setCroppedPage(bounds.width < 0.999 || bounds.height < 0.999);
        const dstWidth = Math.max(1, Math.floor(entry.width * bounds.width));
        const dstHeight = Math.max(1, Math.floor(entry.height * bounds.height));
        target.width = dstWidth;
        target.height = dstHeight;
        target.style.width = dstWidth / density + "px";
        target.style.height = dstHeight / density + "px";
        // The page canvas always owns a 2D context. Night mode runs the GPU
        // shader on a scratch canvas and blits the result here: mixing WebGL
        // and 2D contexts on one canvas permanently locks it to the first
        // type, which blanked pages when night mode was toggled back off.
        const context = target.getContext("2d");
        if (!context) throw new Error(t("Canvas 2D is unavailable."));
        context.clearRect(0, 0, target.width, target.height);
        let source: HTMLCanvasElement = entry.canvas;
        if (bounds.width < 0.999 || bounds.height < 0.999) {
          source = document.createElement("canvas");
          source.width = dstWidth;
          source.height = dstHeight;
          const sourceContext = source.getContext("2d");
          if (!sourceContext) throw new Error(t("Canvas 2D is unavailable."));
          sourceContext.drawImage(
            entry.canvas,
            bounds.x * entry.width,
            bounds.y * entry.height,
            bounds.width * entry.width,
            bounds.height * entry.height,
            0,
            0,
            dstWidth,
            dstHeight,
          );
        }
        if (night) {
          const shaded = document.createElement("canvas");
          shaded.width = dstWidth;
          shaded.height = dstHeight;
          drawPageToCanvas(shaded, source, "invert", 1, true);
          context.drawImage(shaded, 0, 0);
        } else {
          context.drawImage(source, 0, 0, dstWidth, dstHeight);
        }
        setReady(true);
        onReady(pageIndex);
      })
      .catch((error) => {
        if (
          active &&
          error?.name !== "RenderingCancelledException" &&
          error?.name !== "AbortError"
        ) {
          onError(error?.message || t("This PDF page could not be drawn."));
        }
      });
    return () => {
      active = false;
      handle.cancel();
    };
  }, [doc, pageIndex, scale, density, render, onReady, onError, crop, night]);

  // Clickable PDF link annotations (internal destinations + external URLs).
  useEffect(() => {
    if (!ready || crop || night) {
      setLinks([]);
      return;
    }
    let active = true;
    void doc
      .getPage(pageIndex + 1)
      .then(async (page) => {
        const viewport = page.getViewport({ scale });
        const annotations = await page.getAnnotations();
        if (!active) return;
        const next: typeof links = [];
        for (let index = 0; index < annotations.length; index++) {
          const annotation = annotations[index] as {
            subtype?: string;
            url?: string;
            unsafeUrl?: string;
            dest?: unknown;
            rect?: number[];
            title?: string;
          };
          if (annotation.subtype !== "Link" || !annotation.rect) continue;
          const url = annotation.url || annotation.unsafeUrl;
          if (!url && annotation.dest === undefined) continue;
          const [rx1, ry1, rx2, ry2] = annotation.rect as [
            number,
            number,
            number,
            number,
          ];
          const p1 = viewport.convertToViewportPoint(rx1, ry1) as number[];
          const p2 = viewport.convertToViewportPoint(rx2, ry2) as number[];
          const left = Math.max(0, Math.min(p1[0], p2[0]));
          const top = Math.max(0, Math.min(p1[1], p2[1]));
          const width = Math.abs(p2[0] - p1[0]);
          const height = Math.abs(p2[1] - p1[1]);
          if (width <= 0 || height <= 0) continue;
          next.push({
            id: "link-" + index,
            left: left / Math.max(1, viewport.width),
            top: top / Math.max(1, viewport.height),
            width: width / Math.max(1, viewport.width),
            height: height / Math.max(1, viewport.height),
            ...(url ? { url } : {}),
            ...(annotation.dest !== undefined ? { dest: annotation.dest } : {}),
            title: annotation.title || url || t("PDF link"),
          });
        }
        setLinks(next);
      })
      .catch(() => {
        if (active) setLinks([]);
      });
    return () => {
      active = false;
    };
  }, [ready, doc, pageIndex, scale, crop, night]);

  // Selectable text layer, deferred until the page bitmap is on screen.
  useEffect(() => {
    if (!ready || !pdfjs || !textRef.current || croppedPage) {
      textRef.current?.replaceChildren();
      return;
    }
    let active = true;
    const container = textRef.current;
    void (async () => {
      try {
        const textContent = await content(doc, pageIndex);
        if (!active) return;
        const page = await doc.getPage(pageIndex + 1);
        if (!active) return;
        const viewport = page.getViewport({ scale });
        container.replaceChildren();
        container.style.width = Math.max(1, Math.round(viewport.width)) + "px";
        container.style.height =
          Math.max(1, Math.round(viewport.height)) + "px";
        const styles = textContent.styles as Record<
          string,
          { ascent?: number; fontFamily?: string }
        >;
        const needle = searchTerm.trim().toLowerCase();
        for (const item of textContent.items) {
          if (!("str" in item) || !item.str.trim()) continue;
          const style = styles?.[item.fontName];
          const ascent =
            Number.isFinite(style?.ascent) && (style?.ascent || 0) > 0
              ? style!.ascent!
              : 0.8;
          const position = pdfTextLayerPosition(
            viewport.transform as number[],
            item.transform as number[],
            ascent,
          );
          const span = document.createElement("span");
          span.textContent = item.str;
          span.style.left = position.left.toFixed(2) + "px";
          span.style.top = position.top.toFixed(2) + "px";
          span.style.fontSize = position.fontSize.toFixed(2) + "px";
          if (style?.fontFamily) span.style.fontFamily = style.fontFamily;
          if (position.angle)
            span.style.transform = "rotate(" + position.angle + "rad)";
          if (needle && item.str.toLowerCase().includes(needle))
            span.classList.add("pdf-search-hit");
          container.appendChild(span);
        }
      } catch {
        // The canvas stays readable even if a text layer cannot be decoded.
      }
    })();
    return () => {
      active = false;
      container.replaceChildren();
    };
  }, [ready, pdfjs, doc, pageIndex, scale, content, searchTerm, croppedPage]);

  return (
    <div
      className={"pdf-page-slot" + (ready ? " is-ready" : "")}
      data-pdf-page={pageIndex}
      data-cropped={croppedPage ? "1" : "0"}
      data-night={night ? "1" : "0"}
    >
      <canvas
        ref={canvasRef}
        role="img"
        aria-label={t("PDF page {page}", { page: pageIndex + 1 })}
      />
      {/* The text layer stays in the accessibility tree so PDF text is
          reachable by assistive tech and remains selectable. */}
      <div
        className="pdf-text-layer"
        ref={textRef}
        role="group"
        aria-label={t("PDF page {page} text", { page: pageIndex + 1 })}
      />
      {links.map((link) =>
        link.url && /^https?:\/\//i.test(link.url) ? (
          <a
            key={link.id}
            className="pdf-link-annotation"
            href={link.url}
            title={link.title}
            target="_blank"
            rel="noreferrer"
            style={{
              left: link.left * 100 + "%",
              top: link.top * 100 + "%",
              width: link.width * 100 + "%",
              height: link.height * 100 + "%",
            }}
          />
        ) : (
          <button
            key={link.id}
            type="button"
            className="pdf-link-annotation"
            aria-label={link.title}
            title={link.title}
            onClick={() => onInternalLink?.(link.dest)}
            style={{
              left: link.left * 100 + "%",
              top: link.top * 100 + "%",
              width: link.width * 100 + "%",
              height: link.height * 100 + "%",
            }}
          />
        ),
      )}
      {!ready && (
        <div className="pdf-page-placeholder" role="status">
          <span className="page-skeleton" aria-hidden="true" />
        </div>
      )}
    </div>
  );
}

function PdfPortalPreview({
  doc,
  pageIndex,
  reference,
  render,
  onClose,
}: {
  doc: PdfDocument;
  pageIndex: number;
  reference: PdfReference;
  render: (
    doc: PdfDocument,
    pageIndex: number,
    scale: number,
    density: number,
  ) => RenderHandle;
  onClose: () => void;
}) {
  const app = useApp();
  const t = translator(app.prefs.language);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  useFocusScope(dialogRef, true, onClose);
  useEffect(() => {
    let active = true;
    const handle = render(doc, pageIndex, 0.5, 1);
    handle.promise
      .then((entry) => {
        if (!active || !canvasRef.current) return;
        const canvas = canvasRef.current;
        const width = Math.min(360, Math.max(120, entry.width));
        const height = Math.max(
          1,
          Math.round(entry.height * (width / Math.max(1, entry.width))),
        );
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext("2d");
        context?.drawImage(entry.canvas, 0, 0, width, height);
        setState("ready");
      })
      .catch(() => {
        if (active) setState("error");
      });
    return () => {
      active = false;
      handle.cancel();
    };
  }, [doc, pageIndex, render]);
  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      className="pdf-reference-portal"
      role="dialog"
      aria-modal="true"
      aria-label={t("Reference portal {label}", { label: reference.label })}
    >
      <header>
        <strong>
          {t("{label} · page {page}", {
            label: reference.label,
            page: pageIndex + 1,
          })}
        </strong>
        <button
          className="icon-button"
          aria-label={t("Close reference portal")}
          onClick={onClose}
        >
          <X size={15} />
        </button>
      </header>
      {state === "loading" && <p role="status">{t("Loading preview…")}</p>}
      {state === "error" && <p role="alert">{t("Preview unavailable.")}</p>}
      <canvas
        ref={canvasRef}
        role="img"
        aria-label={t("Preview for {label}", { label: reference.label })}
      />
    </div>
  );
}

export function PdfBook({
  url,
  data,
  page,
  mediaId,
  onPage,
  onTotal,
}: {
  /** Remote PDF URL (streamed by pdf.js with range requests). */
  url?: string;
  /** Locally fetched/imported PDF bytes; avoids a second blob copy. */
  data?: ArrayBuffer | Uint8Array | null;
  page: number;
  mediaId?: string;
  onPage: (n: number) => void;
  onTotal: (n: number) => void;
}) {
  const app = useApp(),
    t = translator(app.prefs.language),
    scrollRef = useRef<HTMLDivElement>(null),
    [doc, setDoc] = useState<PdfDocument | null>(null),
    [pdfjs, setPdfjs] = useState<PdfLib | null>(null),
    [error, setError] = useState(""),
    [text, setText] = useState(""),
    [textLoading, setTextLoading] = useState(false),
    [loading, setLoading] = useState(true),
    [docProgress, setDocProgress] = useState<{
      loaded: number;
      total: number;
    } | null>(null),
    [initialSettings] = useState(loadPdfSettings),
    [fit, setFit] = useState<PdfFitMode>(initialSettings.fit),
    [layout, setLayout] = useState<"single" | "continuous">(
      initialSettings.layout,
    ),
    [zoom, setZoom] = useState(initialSettings.zoom),
    [viewport, setViewport] = useState({ width: 880, height: 560 }),
    [pageDims, setPageDims] = useState<
      Record<number, { width: number; height: number }>
    >({}),
    [query, setQuery] = useState(""),
    [searchResults, setSearchResults] = useState<
      { page: number; count: number }[] | null
    >(null),
    [searchIndex, setSearchIndex] = useState(0),
    [searching, setSearching] = useState(false),
    [autoCrop, setAutoCrop] = useState(initialSettings.autoCrop),
    [night, setNight] = useState(initialSettings.night),
    [outline, setOutline] = useState<PdfOutlineNode[]>([]),
    [outlineOpen, setOutlineOpen] = useState(false);
  useEffect(() => {
    savePdfSettings({ fit, layout, zoom, autoCrop, night });
  }, [fit, layout, zoom, autoCrop, night]);
  const [portal, setPortal] = useState<{
    reference: PdfReference;
    loading: boolean;
    target?: { page: number; index: number };
    error?: string;
  } | null>(null);
  const [pending, setPending] = useState<{
    candidates: AnchorCandidate[];
    reason: string;
  } | null>(null);
  const cacheRef = useRef(new Map<string, RenderEntry>());
  const inflightRef = useRef(new Map<string, RenderHandle>());
  const dimsRef = useRef(new Map<number, { width: number; height: number }>());
  const textCacheRef = useRef(new Map<number, string>());
  const contentCacheRef = useRef(new Map<number, PdfTextContent>());
  const contentInflightRef = useRef(new Map<number, Promise<PdfTextContent>>());
  const searchRun = useRef(0);
  const reportLock = useRef(0);
  const pointerStart = useRef<{
    id: number;
    x: number;
    y: number;
    time: number;
    target: EventTarget | null;
  } | null>(null);
  const entry = app.entries.find((e) => e.media.id === mediaId);

  useEffect(() => {
    let active = true,
      task: import("pdfjs-dist").PDFDocumentLoadingTask | undefined;
    for (const handle of inflightRef.current.values()) handle.cancel();
    inflightRef.current.clear();
    cacheRef.current.clear();
    dimsRef.current.clear();
    textCacheRef.current.clear();
    contentCacheRef.current.clear();
    contentInflightRef.current.clear();
    searchRun.current++;
    setDoc(null);
    setPdfjs(null);
    setError("");
    setLoading(true);
    setDocProgress(null);
    setText("");
    setTextLoading(false);
    setPageDims({});
    setPending(null);
    setSearchResults(null);
    setQuery("");
    setSearchIndex(0);
    setSearching(false);
    void import("pdfjs-dist")
      .then(async (pdf) => {
        pdf.GlobalWorkerOptions.workerSrc = workerUrl;
        let input: { data: Uint8Array } | { url: string };
        if (data) {
          // Pass bytes straight to pdf.js (they transfer to the worker)
          // instead of fetching an object URL back into a second copy.
          input = {
            data:
              data instanceof Uint8Array ? data : new Uint8Array(data),
          };
        } else if (url?.startsWith("blob:")) {
          input = {
            data: new Uint8Array(await (await fetch(url)).arrayBuffer()),
          };
        } else if (url) {
          input = { url };
        } else {
          throw new Error(t("No PDF source was provided."));
        }
        if (!active) return;
        task = pdf.getDocument({
          ...input,
          enableXfa: false,
          disableAutoFetch: true,
          rangeChunkSize: 65536,
        });
        try {
          task.onProgress = (progress: { loaded: number; total: number }) => {
            if (!active) return;
            if (progress.total > 0)
              setDocProgress({
                loaded: progress.loaded,
                total: progress.total,
              });
          };
        } catch {}
        const d = await task.promise;
        if (!active) {
          await task.destroy();
          return;
        }
        setDocProgress(null);
        setPdfjs(pdf);
        setDoc(d);
        setPortal(null);
        setOutlineOpen(false);
        onTotal(d.numPages);
      })
      .catch((e) => {
        if (active) {
          setError(e.message);
          setLoading(false);
        }
      });
    return () => {
      active = false;
      for (const handle of inflightRef.current.values()) handle.cancel();
      inflightRef.current.clear();
      void task?.destroy();
    };
  }, [url, data]);

  useEffect(() => {
    const node = scrollRef.current;
    if (!node) return;
    const measure = () => {
      const width = node.clientWidth;
      const height = node.clientHeight;
      if (width <= 0 || height <= 0) return;
      setViewport((previous) =>
        Math.abs(previous.width - width) < 2 &&
        Math.abs(previous.height - height) < 2
          ? previous
          : { width, height },
      );
    };
    measure();
    const observer =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(measure)
        : null;
    observer?.observe(node);
    window.addEventListener("resize", measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [layout]);

  const loadDims = useCallback(async (d: PdfDocument, index: number) => {
    const known = dimsRef.current.get(index);
    if (known) return known;
    const p = await d.getPage(index + 1);
    const base = p.getViewport({ scale: 1 });
    const dims = { width: base.width, height: base.height };
    dimsRef.current.set(index, dims);
    setPageDims((previous) =>
      previous[index]?.width === dims.width &&
      previous[index]?.height === dims.height
        ? previous
        : { ...previous, [index]: dims },
    );
    return dims;
  }, []);

  const renderPage = useCallback(
    (
      d: PdfDocument,
      index: number,
      scale: number,
      density: number,
    ): RenderHandle => {
      const key = index + "|" + scale.toFixed(3) + "|" + density;
      const cached = cacheRef.current.get(key);
      if (cached) {
        cacheRef.current.delete(key);
        cacheRef.current.set(key, cached);
        return { promise: Promise.resolve(cached), cancel() {} };
      }
      const existing = inflightRef.current.get(key);
      if (existing) return existing;
      let task: import("pdfjs-dist").RenderTask | undefined;
      let cancelled = false;
      const handle: RenderHandle = {
        promise: Promise.resolve({} as RenderEntry),
        cancel: () => {},
      };
      const run = (async () => {
        const p = await d.getPage(index + 1);
        if (cancelled) throw new DOMException("Cancelled", "AbortError");
        const viewport = p.getViewport({ scale });
        const off = document.createElement("canvas");
        off.width = Math.max(1, Math.floor(viewport.width * density));
        off.height = Math.max(1, Math.floor(viewport.height * density));
        const context = off.getContext("2d");
        if (!context) throw new Error(t("Canvas 2D is unavailable."));
        task = p.render({
          canvas: off,
          viewport,
          transform: [density, 0, 0, density, 0, 0],
        });
        await task.promise;
        if (cancelled) throw new DOMException("Cancelled", "AbortError");
        let analysis: PageAnalysis | undefined;
        try {
          const small = document.createElement("canvas");
          const sampleScale = Math.min(
            1,
            72 / Math.max(1, off.width),
            96 / Math.max(1, off.height),
          );
          small.width = Math.max(1, Math.round(off.width * sampleScale));
          small.height = Math.max(1, Math.round(off.height * sampleScale));
          const sampleContext = small.getContext("2d", {
            willReadFrequently: true,
          });
          if (sampleContext) {
            sampleContext.drawImage(off, 0, 0, small.width, small.height);
            const pixels = sampleContext.getImageData(
              0,
              0,
              small.width,
              small.height,
            ).data;
            analysis = analyzePageLuma(
              rgbaToLuma(pixels, small.width, small.height),
              small.width,
              small.height,
            );
          }
        } catch {}
        const entry = {
          canvas: off,
          width: off.width,
          height: off.height,
          analysis,
        };
        cacheRef.current.set(key, entry);
        while (cacheRef.current.size > RENDER_CACHE_LIMIT)
          cacheRef.current.delete(cacheRef.current.keys().next().value!);
        return entry;
      })();
      handle.promise = run.finally(() => {
        if (inflightRef.current.get(key) === handle)
          inflightRef.current.delete(key);
      });
      handle.cancel = () => {
        if (cancelled) return;
        cancelled = true;
        try {
          task?.cancel();
        } catch {}
        if (inflightRef.current.get(key) === handle)
          inflightRef.current.delete(key);
      };
      inflightRef.current.set(key, handle);
      return handle;
    },
    [],
  );

  const loadContent = useCallback(
    (d: PdfDocument, index: number): Promise<PdfTextContent> => {
      const cached = contentCacheRef.current.get(index);
      if (cached) return Promise.resolve(cached);
      const inflight = contentInflightRef.current.get(index);
      if (inflight) return inflight;
      const promise = d
        .getPage(index + 1)
        .then((p) => p.getTextContent())
        .then((content) => {
          contentCacheRef.current.set(index, content);
          while (contentCacheRef.current.size > CONTENT_CACHE_LIMIT)
            contentCacheRef.current.delete(
              contentCacheRef.current.keys().next().value!,
            );
          return content;
        });
      contentInflightRef.current.set(index, promise);
      void promise
        .finally(() => {
          if (contentInflightRef.current.get(index) === promise)
            contentInflightRef.current.delete(index);
        })
        .catch(() => {});
      return promise;
    },
    [],
  );

  const pageText = useCallback(
    async (d: PdfDocument, index: number) => {
      const cached = textCacheRef.current.get(index);
      if (cached !== undefined) return cached;
      const content = await loadContent(d, index);
      const value = content.items
        .map((item) => ("str" in item ? item.str : ""))
        .join(" ");
      textCacheRef.current.set(index, value);
      while (textCacheRef.current.size > TEXT_CACHE_LIMIT)
        textCacheRef.current.delete(textCacheRef.current.keys().next().value!);
      return value;
    },
    [loadContent],
  );

  const totalPages = doc?.numPages || 0;
  const safePage = totalPages ? clampPage(page, totalPages) : Math.max(0, page);
  const currentDims = pageDims[safePage] || DEFAULT_DIMS;
  const effectiveScale = pdfFitScale({
    fit,
    pageWidth: currentDims.width,
    pageHeight: currentDims.height,
    viewportWidth: Math.max(160, viewport.width - 36),
    viewportHeight: Math.max(160, viewport.height - 36),
    zoom,
  });
  const density = Math.min(
    typeof devicePixelRatio === "number" ? devicePixelRatio || 1 : 1,
    3,
  );
  const autoPdfNextRef = useRef<number | null>(null);
  const tts = useReaderTts({
    lang: "en",
    autoAdvance: () => {
      if (doc && safePage + 1 < doc.numPages) {
        autoPdfNextRef.current = safePage + 1;
        onPage(safePage + 1);
      }
    },
  });
  const ttsStateRef = useRef(tts.state);
  ttsStateRef.current = tts.state;
  const ttsSpeakRef = useRef(tts.speak);
  ttsSpeakRef.current = tts.speak;
  const ttsStopRef = useRef(tts.stop);
  ttsStopRef.current = tts.stop;
  const startPdfSpeech = useCallback(
    async (index: number) => {
      if (!doc) return;
      try {
        const value = await pageText(doc, index);
        if (value.trim()) ttsSpeakRef.current(value, { lang: "en" });
      } catch {
        // A page with no extractable text simply stays silent.
      }
    },
    [doc, pageText],
  );
  useEffect(() => {
    if (autoPdfNextRef.current === safePage) {
      autoPdfNextRef.current = null;
      void startPdfSpeech(safePage);
      return;
    }
    if (ttsStateRef.current === "playing" || ttsStateRef.current === "paused")
      ttsStopRef.current();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [safePage, doc]);
  async function togglePdfSpeech() {
    if (!tts.supported) return;
    if (tts.state === "playing") {
      tts.pause();
      return;
    }
    if (tts.state === "paused") {
      tts.resume();
      return;
    }
    if (!doc) return;
    try {
      const value = await pageText(doc, safePage);
      if (value.trim()) tts.speak(value, { lang: "en" });
    } catch {
      // Nothing readable on this page.
    }
  }

  useEffect(() => {
    if (!doc) return;
    void loadDims(doc, safePage).catch(() => {});
  }, [doc, safePage, loadDims]);

  useEffect(() => {
    if (!doc) {
      setOutline([]);
      return;
    }
    let active = true;
    void doc
      .getOutline?.()
      .then((items) => {
        if (active) setOutline(Array.isArray(items) ? (items as PdfOutlineNode[]) : []);
      })
      .catch(() => {
        if (active) setOutline([]);
      });
    return () => {
      active = false;
    };
  }, [doc]);

  const outlineEntries = useMemo(() => flattenOutline(outline), [outline]);
  const references = useMemo(() => extractPdfReferences(text), [text]);

  const jumpToDest = useCallback(
    async (dest: unknown) => {
      if (!doc || dest === undefined || dest === null) return;
      try {
        let explicit: unknown = dest;
        if (typeof explicit === "string")
          explicit = await doc.getDestination(explicit);
        if (!Array.isArray(explicit) || !explicit.length) return;
        const ref = explicit[0];
        const index =
          typeof ref === "number"
            ? ref
            : await doc.getPageIndex(ref as Parameters<PdfDocument["getPageIndex"]>[0]);
        if (index >= 0 && index < doc.numPages) onPage(index);
      } catch {}
    },
    [doc, onPage],
  );

  const handleInternalLink = useCallback(
    (dest: unknown) => {
      void jumpToDest(dest);
    },
    [jumpToDest],
  );

  const openReference = useCallback(
    async (reference: PdfReference) => {
      const d = doc;
      if (!d) return;
      setPortal({ reference, loading: true });
      try {
        const pages: string[] = [];
        for (let index = 0; index < d.numPages; index++)
          pages.push(await pageText(d, index));
        const target = findPdfReferenceTarget(pages, reference, {
          excludePage: safePage,
        });
        setPortal({
          reference,
          loading: false,
          target: target || undefined,
          error: target
            ? undefined
            : t("No target page was found in this PDF."),
        });
      } catch {
        setPortal({
          reference,
          loading: false,
          error: t("This reference could not be resolved."),
        });
      }
    },
    [doc, pageText, safePage],
  );

  useEffect(() => {
    if (!doc) return;
    // Page/scale/layout changes render their own per-page placeholder. Keeping
    // the document-level loading line in normal flow here resized the canvas
    // region, which re-triggered the resize observer and made fit zoom oscillate.
    setError("");
  }, [doc, safePage, effectiveScale, layout, fit]);

  const handleReady = useCallback(() => {
    setLoading(false);
  }, []);
  const handleError = useCallback((message: string) => {
    setError(message);
    setLoading(false);
  }, []);

  // Defer text extraction until after the page bitmap has painted. Anchors are
  // refreshed once the text arrives, off the critical path.
  useEffect(() => {
    if (!doc) return;
    let active = true;
    let cancel: (() => void) | undefined;
    setText("");
    setTextLoading(true);
    const run = () => {
      void pageText(doc, safePage)
        .then((value) => {
          if (!active) return;
          setText(value);
          setTextLoading(false);
          if (mediaId) {
            const ref = saveAnchor(
              createPdfAnchor({ mediaId, page: safePage, text: value }),
            );
            app.update(mediaId, (latest) => ({
              position: { ...latest.position, kind: "file", page: safePage, anchor: ref },
            }));
          }
        })
        .catch(() => {
          if (active) setTextLoading(false);
        });
    };
    const idle = (
      window as unknown as {
        requestIdleCallback?: (
          callback: () => void,
          options?: { timeout: number },
        ) => number;
        cancelIdleCallback?: (id: number) => void;
      }
    ).requestIdleCallback;
    if (typeof idle === "function") {
      const id = idle(run, { timeout: 300 });
      cancel = () =>
        (
          window as unknown as { cancelIdleCallback?: (id: number) => void }
        ).cancelIdleCallback?.(id);
    } else {
      const id = window.setTimeout(run, 0);
      cancel = () => window.clearTimeout(id);
    }
    return () => {
      active = false;
      cancel?.();
    };
    // Store updates from app.update must not retrigger this deferred extraction.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, safePage, mediaId, pageText]);

  // Offscreen pre-render of the next page in single-page mode.
  useEffect(() => {
    if (!doc || layout !== "single" || totalPages <= 1) return;
    let active = true;
    let handle: RenderHandle | null = null;
    const timer = window.setTimeout(() => {
      if (!active) return;
      const neighbour =
        safePage + 1 < totalPages ? safePage + 1 : safePage - 1;
      if (neighbour < 0) return;
      void loadDims(doc, neighbour)
        .then((dims) => {
          if (!active) return;
          const scale = pdfFitScale({
            fit,
            pageWidth: dims.width,
            pageHeight: dims.height,
            viewportWidth: Math.max(160, viewport.width - 36),
            viewportHeight: Math.max(160, viewport.height - 36),
            zoom,
          });
          handle = renderPage(doc, neighbour, scale, density);
          handle.promise.catch(() => {});
        })
        .catch(() => {});
    }, 140);
    return () => {
      active = false;
      window.clearTimeout(timer);
      handle?.cancel();
    };
  }, [
    doc,
    layout,
    safePage,
    totalPages,
    fit,
    zoom,
    viewport.width,
    viewport.height,
    density,
    loadDims,
    renderPage,
  ]);

  // Opening a PDF resolves its durable anchor by reading only the bounded
  // neighborhood around the saved page, then falls back to the saved number.
  const anchorRef = entry?.position?.anchor;
  const savedPage = entry?.position?.page ?? page;
  useEffect(() => {
    if (!doc || !anchorRef) return;
    const anchor = anchorById(anchorRef.id);
    if (!anchor || anchor.format !== "pdf") return;
    let active = true;
    const timer = window.setTimeout(() => {
      void (async () => {
        const radius = 3;
        const from = Math.max(0, savedPage - radius);
        const to = Math.min(doc.numPages - 1, savedPage + radius);
        const pages: string[] = new Array(doc.numPages).fill("");
        for (let index = from; index <= to; index++)
          pages[index] = await pageText(doc, index);
        if (!active) return;
        const resolution = resolveAnchor(anchor, {
          format: "pdf",
          pages,
          page: savedPage,
        });
        if (resolution.needsApproval) {
          setPending({
            candidates: resolution.candidates,
            reason: resolution.reason,
          });
          return;
        }
        const next = acceptedPage(resolution, savedPage);
        if (next !== savedPage && next >= 0 && next < doc.numPages)
          onPage(next);
      })().catch(() => {});
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [doc, anchorRef?.id, mediaId, pageText]);

  const visibleContinuousPage = useCallback(() => {
    const node = scrollRef.current;
    if (!node) return safePage;
    const slots = Array.from(
      node.querySelectorAll<HTMLElement>("[data-pdf-page]"),
    );
    if (!slots.length) return safePage;
    const marker = node.scrollTop + node.clientHeight * 0.35;
    let best = safePage;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const slot of slots) {
      const top = slot.offsetTop;
      const bottom = top + slot.offsetHeight;
      const distance =
        marker < top ? top - marker : marker > bottom ? marker - bottom : 0;
      if (distance < bestDistance) {
        bestDistance = distance;
        best = Number(slot.dataset.pdfPage || 0);
      }
    }
    return clampPage(best, totalPages);
  }, [safePage, totalPages]);

  useEffect(() => {
    if (!doc || layout !== "continuous") return;
    const node = scrollRef.current;
    if (!node) return;
    let frame = 0;
    const onScroll = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (Date.now() < reportLock.current) return;
        const next = visibleContinuousPage();
        if (next !== safePage) onPage(next);
      });
    };
    node.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      node.removeEventListener("scroll", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [doc, layout, safePage, onPage, visibleContinuousPage]);

  useEffect(() => {
    if (!doc || layout !== "continuous") return;
    const node = scrollRef.current;
    if (!node) return;
    const slot = node.querySelector<HTMLElement>(
      '[data-pdf-page="' + safePage + '"]',
    );
    if (!slot) return;
    const marker = node.scrollTop + node.clientHeight * 0.35;
    const top = slot.offsetTop;
    const bottom = top + slot.offsetHeight;
    if (marker < top || marker > bottom) {
      reportLock.current = Date.now() + 160;
      node.scrollTo({ top: Math.max(0, top - 12) });
    }
  }, [doc, layout, safePage]);

  const searchTerm = searchResults?.length ? query.trim() : "";
  const activeSearchPage = searchResults?.[searchIndex]?.page;

  async function runSearch(event: React.FormEvent) {
    event.preventDefault();
    const needle = query.trim();
    const d = doc;
    if (!needle || !d) return;
    const run = ++searchRun.current;
    setSearching(true);
    setSearchResults(null);
    try {
      const texts: string[] = [];
      for (let index = 0; index < d.numPages; index++) {
        if (searchRun.current !== run) return;
        texts.push(await pageText(d, index));
      }
      if (searchRun.current !== run) return;
      const results = pdfSearchPages(texts, needle);
      setSearchResults(results);
      setSearchIndex(0);
      if (results[0] && results[0].page !== safePage)
        onPage(results[0].page);
    } catch {
      if (searchRun.current === run) setSearchResults([]);
    } finally {
      if (searchRun.current === run) setSearching(false);
    }
  }

  function selectSearchResult(index: number) {
    if (!searchResults?.length) return;
    const next =
      (index + searchResults.length) % searchResults.length;
    setSearchIndex(next);
    const target = searchResults[next].page;
    if (target !== safePage) onPage(target);
  }

  const fitScale = (dims: { width: number; height: number }) =>
    pdfFitScale({
      fit,
      pageWidth: dims.width,
      pageHeight: dims.height,
      viewportWidth: Math.max(160, viewport.width - 36),
      viewportHeight: Math.max(160, viewport.height - 36),
      zoom,
    });

  const stepPage = (direction: number) => {
    if (!doc || doc.numPages <= 1) return;
    const next = clampPage(safePage + direction, doc.numPages);
    if (next !== safePage) onPage(next);
  };

  // Touch/pen page turns in single-page layout only. Continuous scroll keeps
  // native vertical scrolling untouched, and selections/controls are ignored.
  const onPagePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (layout !== "single" || event.pointerType === "mouse") return;
    if (isInteractiveTarget(event.target)) {
      pointerStart.current = null;
      return;
    }
    pointerStart.current = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      time: performance.now(),
      target: event.target,
    };
  };
  const onPagePointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    const start = pointerStart.current;
    if (!start || start.id !== event.pointerId) return;
    pointerStart.current = null;
    if (layout !== "single" || event.pointerType === "mouse") return;
    if (hasActiveSelection(window.getSelection())) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    const elapsed = performance.now() - start.time;
    const swipe = swipeStep({ dx, dy, elapsedMs: elapsed, direction: "ltr" });
    if (swipe) {
      stepPage(swipe);
      return;
    }
    if (isTapGesture({ dx, dy, elapsedMs: elapsed })) {
      const rect = event.currentTarget.getBoundingClientRect();
      const ratio = (event.clientX - rect.left) / Math.max(1, rect.width);
      const step = tapZoneStep({ xRatio: ratio, direction: "ltr" });
      if (step) stepPage(step);
    }
  };

  return (
    <div className="pdf-book">
      {pending && (
        <div
          className="reader-notice"
          role="alertdialog"
          aria-label={t("Choose where to continue")}
        >
          <p>{t(pending.reason)}</p>
          <div className="row">
            {pending.candidates.map((candidate) => (
              <button
                key={candidate.page}
                className="button primary"
                onClick={() => {
                  setPending(null);
                  onPage(candidate.page);
                }}
              >
                {t("Page {page}", { page: candidate.page + 1 })}
              </button>
            ))}
            <button className="button" onClick={() => setPending(null)}>
              {t("Stay at saved position")}
            </button>
          </div>
        </div>
      )}
      <div className="filter-bar pdf-toolbar">
        <label className="pdf-page-field">
          <span>{t("PDF page")}</span>
          <input
            aria-label={t("PDF page")}
            type="number"
            min="1"
            max={totalPages || 1}
            disabled={!doc}
            value={safePage + 1}
            onChange={(e) =>
              onPage(
                Math.max(
                  0,
                  Math.min(
                    (totalPages || 1) - 1,
                    Number(e.target.value) - 1,
                  ),
                ),
              )
            }
          />
        </label>
        <span className="pdf-page-total">
          {t("of {total}", { total: totalPages || "…" })}
        </span>
        <label className="pdf-fit-field">
          <span>{t("Fit")}</span>
          <select
            aria-label={t("PDF fit")}
            value={fit}
            disabled={!doc}
            onChange={(e) => setFit(e.target.value as PdfFitMode)}
          >
            <option value="page">{t("Fit page")}</option>
            <option value="width">{t("Fit width")}</option>
            <option value="actual">{t("Actual size")}</option>
            <option value="custom">{t("Custom zoom")}</option>
          </select>
        </label>
        <label className="pdf-layout-field">
          <span>{t("Layout")}</span>
          <select
            aria-label={t("PDF layout")}
            value={layout}
            disabled={!doc}
            onChange={(e) =>
              setLayout(e.target.value as "single" | "continuous")
            }
          >
            <option value="single">{t("Single page")}</option>
            <option value="continuous">{t("Continuous scroll")}</option>
          </select>
        </label>
        <div className="pdf-zoom" role="group" aria-label={t("PDF zoom")}>
          <button
            className="icon-button"
            aria-label={t("Zoom PDF out")}
            disabled={effectiveScale <= 0.25}
            onClick={() => {
              setFit("custom");
              setZoom(pdfStepZoom(effectiveScale, -1));
            }}
          >
            <Minus size={16} />
          </button>
          <span>{Math.round(effectiveScale * 100)}%</span>
          <button
            className="icon-button"
            aria-label={t("Zoom PDF in")}
            disabled={effectiveScale >= 5}
            onClick={() => {
              setFit("custom");
              setZoom(pdfStepZoom(effectiveScale, 1));
            }}
          >
            <Plus size={16} />
          </button>
        </div>
        <form
          className="pdf-search"
          role="search"
          onSubmit={(event) => void runSearch(event)}
        >
          <input
            type="search"
            aria-label={t("Search PDF")}
            placeholder={t("Search PDF")}
            maxLength={80}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              searchRun.current++;
              setSearching(false);
              setSearchResults(null);
            }}
          />
          <button
            className="button"
            type="submit"
            disabled={!doc || !query.trim() || searching}
          >
            <Search size={15} />
            {searching ? t("Searching…") : t("Find")}
          </button>
        </form>
        {searchResults && searchResults.length > 1 && (
          <div className="pdf-search-nav">
            <button
              className="button"
              aria-label={t("Previous PDF match")}
              onClick={() => selectSearchResult(searchIndex - 1)}
            >
              {t("Previous")}
            </button>
            <button
              className="button"
              aria-label={t("Next PDF match")}
              onClick={() => selectSearchResult(searchIndex + 1)}
            >
              {t("Next match")}
            </button>
          </div>
        )}
        {searchResults && (
          <span className="pdf-search-status" role="status">
            {searchResults.length
              ? t("Page {page} · match {match} of {total}", {
                  page: (activeSearchPage ?? searchResults[0].page) + 1,
                  match: searchIndex + 1,
                  total: searchResults.length,
                })
              : t("No PDF matches")}
          </span>
        )}
        <div className="pdf-toolbar-toggles">
          <button
            className="button"
            aria-pressed={autoCrop}
            aria-label={t("Crop PDF margins")}
            onClick={() => setAutoCrop((value) => !value)}
          >
            {autoCrop ? t("Margins cropped") : t("Crop margins")}
          </button>
          <button
            className="button"
            aria-pressed={night}
            aria-label={t("PDF night mode")}
            onClick={() => setNight((value) => !value)}
          >
            {night ? t("Night on") : t("Night")}
          </button>
          {outlineEntries.length > 0 && (
            <button
              className="button"
              aria-expanded={outlineOpen}
              aria-label={t("PDF outline")}
              onClick={() => setOutlineOpen((value) => !value)}
            >
              {t("Outline")}
            </button>
          )}
        </div>
        {tts.supported ? (
          <div
            className="tts-controls pdf-tts-controls"
            role="group"
            aria-label={t("PDF read aloud controls")}
          >
            <button
              className="button"
              aria-label={
                tts.state === "playing"
                  ? t("Pause reading aloud")
                  : tts.state === "paused"
                    ? t("Resume reading aloud")
                    : t("Read PDF page aloud")
              }
              disabled={!doc || searching}
              onClick={() => void togglePdfSpeech()}
            >
              {tts.state === "playing"
                ? t("Pause")
                : tts.state === "paused"
                  ? t("Resume")
                  : t("Read aloud")}
            </button>
            {tts.state !== "idle" && (
              <button
                className="button"
                aria-label={t("Stop reading aloud")}
                onClick={() => tts.stop()}
              >
                {t("Stop")}
              </button>
            )}
            <label className="tts-field">
              <span>{t("Voice")}</span>
              <select
                aria-label={t("PDF reading voice")}
                value={tts.settings.voiceURI}
                onChange={(e) => tts.update({ voiceURI: e.target.value })}
              >
                <option value="">{t("Device default")}</option>
                {tts.voices.map((voice) => (
                  <option key={voice.voiceURI} value={voice.voiceURI}>
                    {voice.name}
                    {voice.lang ? " · " + voice.lang : ""}
                  </option>
                ))}
              </select>
            </label>
            <label className="tts-field">
              <span>{t("Speed")}</span>
              <select
                aria-label={t("PDF reading speed")}
                value={tts.settings.rate}
                onChange={(e) => tts.update({ rate: Number(e.target.value) })}
              >
                {TTS_RATES.map((rate) => (
                  <option key={rate} value={rate}>
                    {rate}×
                  </option>
                ))}
              </select>
            </label>
            <label className="tts-auto">
              <input
                type="checkbox"
                aria-label={t("Auto-advance PDF pages")}
                checked={tts.settings.autoAdvance}
                onChange={(e) =>
                  tts.update({ autoAdvance: e.target.checked })
                }
              />
              <span>{t("Auto-advance pages")}</span>
            </label>
          </div>
        ) : (
          <span className="tts-unsupported" role="status">
            {t("Read aloud isn’t supported in this browser.")}
          </span>
        )}
        {tts.error && (
          <span className="tts-error" role="alert">
            {tts.error}
          </span>
        )}
      </div>
      {references.length > 0 && (
        <div className="pdf-reference-bar" aria-label={t("Page references")}>
          {references.map((reference) => (
            <button
              key={reference.key}
              className="button"
              aria-label={t("Open reference {label}", {
                label: reference.label,
              })}
              onClick={() => void openReference(reference)}
            >
              {reference.kind === "citation"
                ? reference.label
                : reference.label}
            </button>
          ))}
        </div>
      )}
      {outlineOpen && outlineEntries.length > 0 && (
        <aside className="pdf-outline-panel" aria-label={t("PDF outline")}>
          <header>
            <strong>{t("Outline")}</strong>
            <button
              className="icon-button"
              aria-label={t("Close PDF outline")}
              onClick={() => setOutlineOpen(false)}
            >
              <X size={15} />
            </button>
          </header>
          {outlineEntries.map((entry, index) => (
            <button
              key={index}
              className="pdf-outline-item"
              style={{ paddingLeft: 10 + entry.depth * 14 + "px" }}
              onClick={() => {
                void jumpToDest(entry.dest);
                setOutlineOpen(false);
              }}
            >
              {entry.title}
            </button>
          ))}
        </aside>
      )}
      {portal && (
        <div className="pdf-portal-layer">
          {portal.loading && (
            <p className="pdf-search-status" role="status">
              {t("Finding {label}…", { label: portal.reference.label })}
            </p>
          )}
          {portal.error && (
            <p className="pdf-error" role="alert">
              {portal.error}
            </p>
          )}
          {portal.target && doc && (
            <PdfPortalPreview
              doc={doc}
              pageIndex={portal.target.page}
              reference={portal.reference}
              render={renderPage}
              onClose={() => setPortal(null)}
            />
          )}
          {portal.error && (
            <button className="button" onClick={() => setPortal(null)}>
              {t("Close")}
            </button>
          )}
        </div>
      )}
      {loading && !error && (
        <p className="pdf-loading" role="status">
          {docProgress && docProgress.total > 0
            ? t("Preparing paper… {progress}%", {
                progress: Math.round(
                  Math.max(
                    0,
                    Math.min(1, docProgress.loaded / docProgress.total),
                  ) * 100,
                ),
              })
            : t("Preparing paper…")}
        </p>
      )}
      {error && (
        <p className="pdf-error" role="alert">
          {error}
        </p>
      )}
      <div
        className={
          "pdf-canvas-scroll" + (layout === "continuous" ? " pdf-continuous" : "")
        }
        ref={scrollRef}
        tabIndex={0}
        role="region"
        onPointerDown={onPagePointerDown}
        onPointerUp={onPagePointerUp}
        onPointerCancel={() => {
          pointerStart.current = null;
        }}
        aria-label={
          layout === "continuous"
            ? t("PDF continuous pages")
            : t("PDF page view")
        }
      >
        {doc &&
          (layout === "continuous" ? (
            <div className="pdf-continuous-track">
              {Array.from({ length: doc.numPages }, (_, index) => {
                const dims =
                  pageDims[index] || dimsRef.current.get(index) || DEFAULT_DIMS;
                const scale = fitScale(dims);
                if (Math.abs(index - safePage) > CONTINUOUS_RADIUS) {
                  return (
                    <div
                      key={index}
                      className="pdf-page-placeholder-slot"
                      data-pdf-page={index}
                      aria-hidden="true"
                      style={{
                        height:
                          Math.round(dims.height * scale) + 18 + "px",
                      }}
                    />
                  );
                }
                return (
                  <PdfCanvasPage
                    key={index}
                    doc={doc}
                    pdfjs={pdfjs}
                    pageIndex={index}
                    scale={scale}
                    density={density}
                    render={renderPage}
                    content={loadContent}
                    searchTerm={searchTerm}
                    crop={autoCrop}
                    night={night}
                    onReady={handleReady}
                    onError={handleError}
                    onInternalLink={handleInternalLink}
                  />
                );
              })}
            </div>
          ) : (
            <PdfCanvasPage
              key={safePage + ":" + effectiveScale.toFixed(3)}
              doc={doc}
              pdfjs={pdfjs}
              pageIndex={safePage}
              scale={effectiveScale}
              density={density}
              render={renderPage}
              content={loadContent}
              searchTerm={searchTerm}
              crop={autoCrop}
              night={night}
              onReady={handleReady}
              onError={handleError}
              onInternalLink={handleInternalLink}
            />
          ))}
      </div>
      <details className="pdf-text-details">
        <summary>{t("Selectable page text")}</summary>
        <p
          className="pdf-selectable-text"
          aria-busy={textLoading}
        >
          {text || (textLoading ? t("Reading page text…") : "")}
        </p>
      </details>
    </div>
  );
}
