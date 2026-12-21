import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, LayoutGrid } from "lucide-react";
import { decodePool } from "../core/reader/decode-pool";
import type {
  PageAnalysis,
  PanelBox,
} from "../core/reader/panel-detection";

function orderedPanels(panels: PanelBox[], direction: "rtl" | "ltr") {
  const rows: PanelBox[][] = [];
  for (const panel of [...panels].sort((a, b) => a.y - b.y)) {
    const row = rows.find(
      (group) =>
        Math.abs(group[0].y - panel.y) <
        Math.min(0.055, Math.max(0.025, panel.height * 0.55)),
    );
    if (row) row.push(panel);
    else rows.push([panel]);
  }
  return rows.flatMap((row) =>
    row.sort((a, b) => (direction === "rtl" ? b.x - a.x : a.x - b.x)),
  );
}

/**
 * Panel-by-panel guided camera. Uses the worker's model-free panel boxes and
 * scales one box at a time inside the stage, like a camera moving over the page.
 */
export function GuidedPanelStage({
  url,
  page,
  totalPages,
  direction,
  onPage,
  onExit,
}: {
  url: string;
  page: number;
  totalPages: number;
  direction: "rtl" | "ltr";
  onPage: (page: number) => void;
  onExit: () => void;
}) {
  const [analysis, setAnalysis] = useState<PageAnalysis | undefined>(() =>
    decodePool.analysisFor(url),
  );
  const [panelIndex, setPanelIndex] = useState(0);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    setPanelIndex(0);
    setReady(false);
    const cached = decodePool.analysisFor(url);
    if (cached) {
      setAnalysis(cached);
      return;
    }
    setAnalysis(undefined);
    if (!url || url.startsWith("blob:")) return;
    let active = true;
    void decodePool
      .request(url)
      .then(() => {
        if (!active) return;
        const found = decodePool.analysisFor(url);
        if (found) setAnalysis(found);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [url]);
  const panels = useMemo(
    () =>
      analysis && analysis.panels.length > 1
        ? orderedPanels(analysis.panels, direction)
        : [],
    [analysis, direction],
  );
  const count = panels.length || 1;
  const safeIndex = Math.min(panelIndex, count - 1);
  const panel = panels[safeIndex] || { x: 0, y: 0, width: 1, height: 1 };
  const next = useCallback(() => {
    if (safeIndex + 1 < count) {
      setPanelIndex(safeIndex + 1);
      return;
    }
    if (page + 1 < totalPages) onPage(page + 1);
    else onExit();
  }, [safeIndex, count, page, totalPages, onPage, onExit]);
  const previous = useCallback(() => {
    if (safeIndex > 0) {
      setPanelIndex(safeIndex - 1);
      return;
    }
    if (page > 0) onPage(page - 1);
  }, [safeIndex, page, onPage]);
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        onExit();
        return;
      }
      if (
        event.target instanceof HTMLElement &&
        event.target.closest("input,select,textarea,button")
      )
        return;
      if (
        event.key === "ArrowRight" ||
        event.key === "PageDown" ||
        event.key === " "
      ) {
        event.preventDefault();
        event.stopImmediatePropagation();
        next();
      } else if (event.key === "ArrowLeft" || event.key === "PageUp") {
        event.preventDefault();
        event.stopImmediatePropagation();
        previous();
      }
    };
    window.addEventListener("keydown", handler, true);
    return () => window.removeEventListener("keydown", handler, true);
  }, [next, previous, onExit]);
  const scale = Math.min(
    1 / Math.max(0.05, panel.width),
    1 / Math.max(0.05, panel.height),
  );
  const centerX = panel.x + panel.width / 2;
  const centerY = panel.y + panel.height / 2;
  const style: React.CSSProperties | undefined =
    panels.length > 1
      ? {
          position: "absolute",
          width: scale * 100 + "%",
          height: scale * 100 + "%",
          left: (0.5 - centerX * scale) * 100 + "%",
          top: (0.5 - centerY * scale) * 100 + "%",
          maxWidth: "none",
          objectFit: "fill",
        }
      : undefined;
  return (
    <div className="guided-panel-stage" role="group" aria-label="Guided panel view">
      <button
        type="button"
        className="guided-panel-zone left"
        aria-label="Previous panel zone"
        onClick={previous}
      />
      <div className="guided-panel-frame">
        <img
          key={url}
          src={url}
          alt={
            "Manga page " +
            (page + 1) +
            (count > 1 ? " panel " + (safeIndex + 1) : "")
          }
          className={ready ? "is-ready" : ""}
          style={style}
          decoding="async"
          fetchPriority="high"
          onLoad={() => setReady(true)}
        />
      </div>
      <button
        type="button"
        className="guided-panel-zone right"
        aria-label="Next panel zone"
        onClick={next}
      />
      <div className="guided-panel-bar">
        <button className="button" onClick={onExit}>
          <LayoutGrid size={15} /> Page view
        </button>
        <span role="status">
          {count > 1
            ? `Panel ${safeIndex + 1} / ${count} · Page ${page + 1} / ${totalPages}`
            : `Page ${page + 1} / ${totalPages}`}
        </span>
        <div className="row">
          <button
            className="icon-button"
            aria-label="Previous panel"
            onClick={previous}
            disabled={safeIndex === 0 && page === 0}
          >
            <ChevronLeft size={18} />
          </button>
          <button
            className="icon-button primary"
            aria-label="Next panel"
            onClick={next}
          >
            <ChevronRight size={18} />
          </button>
        </div>
      </div>
    </div>
  );
}
