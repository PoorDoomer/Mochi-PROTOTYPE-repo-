import { useEffect, useRef, useState, type ReactNode } from "react";
import { Minus, Plus } from "lucide-react";
export function ZoomSurface({
  children,
  pageKey,
  onZoom,
  controls = true,
}: {
  children: ReactNode;
  pageKey: string;
  onZoom?: (n: number) => void;
  controls?: boolean;
}) {
  const [zoom, setZoom] = useState(1),
    [pan, setPan] = useState({ x: 0, y: 0 });
  const points = useRef(new Map<number, { x: number; y: number }>()),
    previous = useRef<{ distance: number; zoom: number } | null>(null),
    moved = useRef(false);
  const change = (n: number) => setZoom(Math.max(1, Math.min(4, n)));
  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    points.current.clear();
  }, [pageKey]);
  useEffect(() => {
    onZoom?.(zoom);
    if (zoom === 1) setPan({ x: 0, y: 0 });
  }, [zoom, onZoom]);
  return (
    <div
      className="zoom-surface"
      style={{ touchAction: zoom === 1 ? "pan-y" : "none" }}
      onDoubleClick={(e) => {
        e.stopPropagation();
        change(zoom === 1 ? 2 : 1);
      }}
      onClickCapture={(e) => {
        if (moved.current) {
          e.stopPropagation();
          moved.current = false;
        }
      }}
      onPointerDown={(e) => {
        points.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        moved.current = false;
        if (zoom > 1) e.currentTarget.setPointerCapture(e.pointerId);
        if (points.current.size === 2) {
          const [a, b] = [...points.current.values()];
          previous.current = {
            distance: Math.hypot(a.x - b.x, a.y - b.y),
            zoom,
          };
        }
      }}
      onPointerMove={(e) => {
        const old = points.current.get(e.pointerId);
        if (!old) return;
        points.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (points.current.size === 2 && previous.current) {
          const [a, b] = [...points.current.values()];
          change(
            (previous.current.zoom * Math.hypot(a.x - b.x, a.y - b.y)) /
              Math.max(1, previous.current.distance),
          );
          moved.current = true;
        } else if (zoom > 1) {
          setPan((p) => ({
            x: Math.max(-1500, Math.min(1500, p.x + e.clientX - old.x)),
            y: Math.max(-1500, Math.min(1500, p.y + e.clientY - old.y)),
          }));
          moved.current = true;
        }
      }}
      onPointerUp={(e) => {
        points.current.delete(e.pointerId);
        previous.current = null;
      }}
      onPointerCancel={(e) => {
        points.current.delete(e.pointerId);
        previous.current = null;
      }}
    >
      {controls && (
        <div
          className={"zoom-controls" + (zoom > 1 ? " is-zoomed" : "")}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            className="icon-button"
            aria-label="Zoom out"
            disabled={zoom <= 1}
            onClick={() => change(zoom - 0.25)}
          >
            <Minus size={15} />
          </button>
          <button
            className="text-button"
            aria-label="Reset zoom"
            onClick={() => change(1)}
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            className="icon-button"
            aria-label="Zoom in"
            disabled={zoom >= 4}
            onClick={() => change(zoom + 0.25)}
          >
            <Plus size={15} />
          </button>
        </div>
      )}
      <div
        className="zoom-layer"
        style={{ transform: `translate(${pan.x}px,${pan.y}px) scale(${zoom})` }}
      >
        {children}
      </div>
    </div>
  );
}
