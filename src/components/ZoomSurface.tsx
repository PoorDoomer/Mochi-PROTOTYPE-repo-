import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Minus, Plus } from "lucide-react";

export function ZoomSurface({
  children,
  pageKey,
  onZoom,
  onStep,
  controls = true,
  className,
}: {
  children: ReactNode;
  pageKey: string;
  onZoom?: (n: number) => void;
  /** Called with +1/-1 for touch edge taps and horizontal swipes at zoom 1. */
  onStep?: (direction: number) => void;
  controls?: boolean;
  className?: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoomState] = useState(1),
    [pan, setPanState] = useState({ x: 0, y: 0 });
  const zoomRef = useRef(1),
    panRef = useRef({ x: 0, y: 0 }),
    points = useRef(new Map<number, { x: number; y: number }>()),
    previous = useRef<{ distance: number; zoom: number } | null>(null),
    moved = useRef(false),
    velocity = useRef({ x: 0, y: 0, t: 0 }),
    momentum = useRef<number | undefined>(undefined),
    lastTap = useRef({ t: 0, x: 0, y: 0 }),
    gesture = useRef<{
      id: number;
      x: number;
      y: number;
      time: number;
    } | null>(null);

  function stopMomentum() {
    if (momentum.current !== undefined) {
      cancelAnimationFrame(momentum.current);
      momentum.current = undefined;
    }
  }
  const clampPan = useCallback((x: number, y: number, nextZoom: number) => {
    const element = containerRef.current;
    const maxX = element ? (element.clientWidth * (nextZoom - 1)) / 2 : 1500;
    const maxY = element ? (element.clientHeight * (nextZoom - 1)) / 2 : 1500;
    return {
      x: Math.max(-maxX, Math.min(maxX, x)),
      y: Math.max(-maxY, Math.min(maxY, y)),
    };
  }, []);
  const applyZoom = useCallback(
    (
      value: number,
      focalX?: number,
      focalY?: number,
      midpoint?: { x: number; y: number },
    ) => {
      const nextZoom = Math.max(1, Math.min(4, value));
      const previousZoom = zoomRef.current;
      let nextPan = panRef.current;
      if (
        midpoint &&
        focalX !== undefined &&
        focalY !== undefined &&
        containerRef.current
      ) {
        const rect = containerRef.current.getBoundingClientRect();
        const focusX = focalX - (rect.left + rect.width / 2);
        const focusY = focalY - (rect.top + rect.height / 2);
        const ratio = previousZoom > 0 ? nextZoom / previousZoom : 1;
        nextPan = {
          x: focusX - (focusX - nextPan.x) * ratio,
          y: focusY - (focusY - nextPan.y) * ratio,
        };
      }
      if (nextZoom === 1) nextPan = { x: 0, y: 0 };
      nextPan = clampPan(nextPan.x, nextPan.y, nextZoom);
      zoomRef.current = nextZoom;
      panRef.current = nextPan;
      setZoomState(nextZoom);
      setPanState(nextPan);
    },
    [clampPan],
  );
  useEffect(() => {
    stopMomentum();
    points.current.clear();
    previous.current = null;
    velocity.current = { x: 0, y: 0, t: 0 };
    lastTap.current = { t: 0, x: 0, y: 0 };
    zoomRef.current = 1;
    panRef.current = { x: 0, y: 0 };
    setZoomState(1);
    setPanState({ x: 0, y: 0 });
  }, [pageKey]);
  useEffect(() => {
    onZoom?.(zoom);
  }, [zoom, onZoom]);
  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      stopMomentum();
      const factor = Math.exp(-event.deltaY * 0.0025);
      applyZoom(
        zoomRef.current * factor,
        event.clientX,
        event.clientY,
        {
          x: event.clientX,
          y: event.clientY,
        },
      );
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, [applyZoom]);
  useEffect(() => () => stopMomentum(), []);

  function startMomentum() {
    stopMomentum();
    const step = () => {
      const current = velocity.current;
      if (Math.hypot(current.x, current.y) < 0.15 || zoomRef.current <= 1) {
        momentum.current = undefined;
        return;
      }
      const next = clampPan(
        panRef.current.x + current.x,
        panRef.current.y + current.y,
        zoomRef.current,
      );
      const blocked =
        next.x === panRef.current.x && next.y === panRef.current.y;
      panRef.current = next;
      setPanState(next);
      velocity.current = {
        x: current.x * 0.9,
        y: current.y * 0.9,
        t: performance.now(),
      };
      if (blocked) {
        momentum.current = undefined;
        return;
      }
      momentum.current = requestAnimationFrame(step);
    };
    momentum.current = requestAnimationFrame(step);
  }

  return (
    <div
      ref={containerRef}
      className={"zoom-surface" + (className ? " " + className : "")}
      style={{ touchAction: zoom === 1 ? "pan-y" : "none" }}
      onDoubleClick={(e) => {
        e.stopPropagation();
        stopMomentum();
        applyZoom(zoomRef.current === 1 ? 2 : 1, e.clientX, e.clientY, {
          x: e.clientX,
          y: e.clientY,
        });
        moved.current = true;
      }}
      onClickCapture={(e) => {
        if (moved.current) {
          e.stopPropagation();
          moved.current = false;
        }
      }}
      onPointerDown={(e) => {
        if (
          (e.target as HTMLElement | null)?.closest?.(
            ".zoom-controls,button,a,input,select,textarea,label",
          )
        )
          return;
        stopMomentum();
        points.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        moved.current = false;
        gesture.current =
          points.current.size === 1
            ? {
                id: e.pointerId,
                x: e.clientX,
                y: e.clientY,
                time: performance.now(),
              }
            : null;
        if (zoomRef.current > 1)
          e.currentTarget.setPointerCapture(e.pointerId);
        if (points.current.size === 2) {
          const [a, b] = [...points.current.values()];
          previous.current = {
            distance: Math.hypot(a.x - b.x, a.y - b.y),
            zoom: zoomRef.current,
          };
        } else if (zoomRef.current > 1) {
          velocity.current = { x: 0, y: 0, t: performance.now() };
        }
      }}
      onPointerMove={(e) => {
        const old = points.current.get(e.pointerId);
        if (!old) return;
        points.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (
          gesture.current?.id === e.pointerId &&
          Math.hypot(e.clientX - gesture.current.x, e.clientY - gesture.current.y) >
            12
        )
          moved.current = true;
        if (points.current.size === 2 && previous.current) {
          const [a, b] = [...points.current.values()];
          const distance = Math.hypot(a.x - b.x, a.y - b.y);
          applyZoom(
            (previous.current.zoom * distance) /
              Math.max(1, previous.current.distance),
            (a.x + b.x) / 2,
            (a.y + b.y) / 2,
            { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
          );
          moved.current = true;
        } else if (zoomRef.current > 1) {
          const dx = e.clientX - old.x,
            dy = e.clientY - old.y;
          const next = clampPan(
            panRef.current.x + dx,
            panRef.current.y + dy,
            zoomRef.current,
          );
          panRef.current = next;
          setPanState(next);
          const now = performance.now();
          const elapsed = Math.max(1, now - velocity.current.t);
          velocity.current = {
            x: (dx / elapsed) * 16,
            y: (dy / elapsed) * 16,
            t: now,
          };
          moved.current = true;
        }
      }}
      onPointerUp={(e) => {
        const start = gesture.current?.id === e.pointerId ? gesture.current : null;
        gesture.current = null;
        points.current.delete(e.pointerId);
        previous.current = null;
        if (points.current.size > 0) return;
        if (zoomRef.current <= 1 && e.pointerType === "touch" && start) {
          const dx = e.clientX - start.x;
          const dy = e.clientY - start.y;
          const elapsed = performance.now() - start.time;
          if (
            onStep &&
            !window.getSelection()?.toString().trim() &&
            Math.abs(dx) > 56 &&
            Math.abs(dx) > Math.abs(dy) * 1.4
          ) {
            onStep(dx < 0 ? 1 : -1);
            return;
          }
          if (!moved.current) {
            const now = performance.now();
            const previousTap = lastTap.current;
            if (
              now - previousTap.t < 300 &&
              Math.hypot(e.clientX - previousTap.x, e.clientY - previousTap.y) <
                32
            ) {
              lastTap.current = { t: 0, x: 0, y: 0 };
              stopMomentum();
              applyZoom(2, e.clientX, e.clientY, {
                x: e.clientX,
                y: e.clientY,
              });
              moved.current = true;
              return;
            }
            lastTap.current = { t: now, x: e.clientX, y: e.clientY };
            if (onStep && elapsed < 450) {
              const rect = containerRef.current?.getBoundingClientRect();
              if (rect && rect.width > 0) {
                const ratio = (e.clientX - rect.left) / rect.width;
                if (ratio < 0.22) {
                  onStep(-1);
                  return;
                }
                if (ratio > 0.78) {
                  onStep(1);
                  return;
                }
              }
            }
          }
        }
        if (zoomRef.current > 1) startMomentum();
      }}
      onPointerCancel={(e) => {
        gesture.current = null;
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
            onClick={() => {
              stopMomentum();
              applyZoom(zoomRef.current - 0.25);
            }}
          >
            <Minus size={15} />
          </button>
          <button
            className="text-button"
            aria-label="Reset zoom"
            onClick={() => {
              stopMomentum();
              applyZoom(1);
            }}
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            className="icon-button"
            aria-label="Zoom in"
            disabled={zoom >= 4}
            onClick={() => {
              stopMomentum();
              applyZoom(zoomRef.current + 0.25);
            }}
          >
            <Plus size={15} />
          </button>
        </div>
      )}
      <div
        className="zoom-layer"
        style={{
          transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
        }}
      >
        {children}
      </div>
    </div>
  );
}
