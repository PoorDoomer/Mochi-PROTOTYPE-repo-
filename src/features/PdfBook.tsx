import { useEffect, useRef, useState } from "react";
import { Minus, Plus } from "lucide-react";
import { useApp } from "../core/Store";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import {
  acceptedPage,
  anchorById,
  createPdfAnchor,
  resolveAnchor,
  saveAnchor,
  type AnchorCandidate,
} from "../core/anchors";
export function PdfBook({
  url,
  page,
  mediaId,
  onPage,
  onTotal,
}: {
  url: string;
  page: number;
  mediaId?: string;
  onPage: (n: number) => void;
  onTotal: (n: number) => void;
}) {
  const app = useApp(),
    canvas = useRef<HTMLCanvasElement>(null),
    [doc, setDoc] = useState<import("pdfjs-dist").PDFDocumentProxy | null>(
      null,
    ),
    [error, setError] = useState(""),
    [text, setText] = useState(""),
    [loading, setLoading] = useState(true),
    [scale, setScale] = useState(1);
  const [pending, setPending] = useState<{
    candidates: AnchorCandidate[];
    reason: string;
  } | null>(null);
  const entry = app.entries.find((e) => e.media.id === mediaId);
  useEffect(() => {
    let active = true,
      task: import("pdfjs-dist").PDFDocumentLoadingTask | undefined;
    setError("");
    setLoading(true);
    void import("pdfjs-dist")
      .then(async (pdf) => {
        pdf.GlobalWorkerOptions.workerSrc = workerUrl;
        const input = url.startsWith("blob:")
          ? { data: new Uint8Array(await (await fetch(url)).arrayBuffer()) }
          : { url };
        if (!active) return;
        task = pdf.getDocument({
          ...input,
          enableXfa: false,
          disableAutoFetch: true,
          rangeChunkSize: 65536,
        });
        const d = await task.promise;
        if (!active) {
          await task.destroy();
          return;
        }
        setDoc(d);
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
      void task?.destroy();
    };
  }, [url]);
  useEffect(() => {
    if (!doc || !canvas.current) return;
    let active = true,
      render: import("pdfjs-dist").RenderTask | undefined;
    setLoading(true);
    void doc
      .getPage(Math.max(1, Math.min(doc.numPages, page + 1)))
      .then(async (p) => {
        if (!active || !canvas.current) return;
        const c = canvas.current,
          viewport = p.getViewport({ scale }),
          density = Math.min(devicePixelRatio || 1, 2);
        c.width = Math.floor(viewport.width * density);
        c.height = Math.floor(viewport.height * density);
        c.style.width = viewport.width + "px";
        render = p.render({
          canvas: c,
          viewport,
          transform: [density, 0, 0, density, 0, 0],
        });
        const data = await p.getTextContent();
        const pageText = data.items
          .map((i) => ("str" in i ? i.str : ""))
            .join(" ");
        if (active) {
          setText(pageText);
          if (mediaId) {
            const ref = saveAnchor(
              createPdfAnchor({ mediaId, page, text: pageText }),
            );
            app.update(mediaId, (latest) => ({
              position: { ...latest.position, kind: "file", page, anchor: ref },
            }));
          }
        }
        await render.promise;
        if (active) setLoading(false);
      })
      .catch((e) => {
        if (active && e.name !== "RenderingCancelledException") {
          setError(e.message);
          setLoading(false);
        }
      });
    return () => {
      active = false;
      render?.cancel();
    };
  }, [doc, page, scale]);
  // Opening a PDF resolves its durable anchor by reading only the bounded
  // neighborhood around the saved page, then falls back to the saved number.
  const anchorRef = entry?.position?.anchor;
  const savedPage = entry?.position?.page ?? page;
  useEffect(() => {
    if (!doc || !anchorRef) return;
    const anchor = anchorById(anchorRef.id);
    if (!anchor || anchor.format !== "pdf") return;
    let active = true;
    void (async () => {
      const radius = 3;
      const from = Math.max(0, savedPage - radius);
      const to = Math.min(doc.numPages - 1, savedPage + radius);
      const pages: string[] = new Array(doc.numPages).fill("");
      for (let index = from; index <= to; index++) {
        const content = await (await doc.getPage(index + 1)).getTextContent();
        pages[index] = content.items
          .map((i) => ("str" in i ? i.str : ""))
          .join(" ");
      }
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
      if (next !== savedPage && next >= 0 && next < doc.numPages) onPage(next);
    })();
    return () => {
      active = false;
    };
  }, [doc, anchorRef?.id, mediaId]);
  return (
    <div className="pdf-book">
      {pending && (
        <div
          className="reader-notice"
          role="alertdialog"
          aria-label="Choose where to continue"
        >
          <p>{pending.reason}</p>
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
                Page {candidate.page + 1}
              </button>
            ))}
            <button className="button" onClick={() => setPending(null)}>
              Stay at saved position
            </button>
          </div>
        </div>
      )}
      <div className="filter-bar pdf-toolbar">
        <label className="pdf-page-field">
          <span>PDF page</span>
          <input
            aria-label="PDF page"
            type="number"
            min="1"
            max={doc?.numPages || 1}
            disabled={!doc}
            value={page + 1}
            onChange={(e) =>
              onPage(
                Math.max(
                  0,
                  Math.min(
                    (doc?.numPages || 1) - 1,
                    Number(e.target.value) - 1,
                  ),
                ),
              )
            }
          />
        </label>
        <span className="pdf-page-total">of {doc?.numPages || "…"}</span>
        <div className="pdf-zoom" role="group" aria-label="PDF zoom">
          <button
            className="icon-button"
            aria-label="Zoom PDF out"
            disabled={scale <= 0.5}
            onClick={() => setScale((s) => Math.max(0.5, s - 0.25))}
          >
            <Minus size={16} />
          </button>
          <span>{Math.round(scale * 100)}%</span>
          <button
            className="icon-button"
            aria-label="Zoom PDF in"
            disabled={scale >= 3}
            onClick={() => setScale((s) => Math.min(3, s + 0.25))}
          >
            <Plus size={16} />
          </button>
        </div>
      </div>
      {loading && (
        <p className="pdf-loading" role="status">
          Preparing paper…
        </p>
      )}
      {error && (
        <p className="pdf-error" role="alert">
          {error}
        </p>
      )}
      <div
        className="pdf-canvas-scroll"
        tabIndex={0}
        role="region"
        aria-label="PDF page view"
      >
        <canvas ref={canvas} aria-label={"PDF page " + (page + 1)} />
      </div>
      <details className="pdf-text-details">
        <summary>Selectable page text</summary>
        <p className="pdf-selectable-text">{text}</p>
      </details>
    </div>
  );
}
