import { useEffect, useRef, useState } from "react";
import { useApp } from "../core/Store";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
export function PdfBook({
  url,
  page,
  onPage,
  onTotal,
}: {
  url: string;
  page: number;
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
        if (active)
          setText(data.items.map((i) => ("str" in i ? i.str : "")).join(" "));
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
  return (
    <div className="pdf-book">
      <div className="filter-bar">
        <label>
          PDF page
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
        <span>of {doc?.numPages || "…"}</span>
        <button
          className="button"
          aria-label="Zoom PDF out"
          disabled={scale <= 0.5}
          onClick={() => setScale((s) => Math.max(0.5, s - 0.25))}
        >
          −
        </button>
        <span>{Math.round(scale * 100)}%</span>
        <button
          className="button"
          aria-label="Zoom PDF in"
          disabled={scale >= 3}
          onClick={() => setScale((s) => Math.min(3, s + 0.25))}
        >
          +
        </button>
      </div>
      {loading && <p role="status">Preparing paper… ✿</p>}
      {error && <p role="alert">{error}</p>}
      <div
        className="pdf-canvas-scroll"
        tabIndex={0}
        role="region"
        aria-label="PDF page view"
      >
        <canvas ref={canvas} aria-label={"PDF page " + (page + 1)} />
      </div>
      <details>
        <summary>Selectable page text</summary>
        <p className="pdf-selectable-text">{text}</p>
      </details>
    </div>
  );
}
