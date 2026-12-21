import { useEffect, useState } from "react";
import { Activity, X } from "lucide-react";
import { decodePool } from "../core/reader/decode-pool";
import { gpuPipelineStats } from "../core/reader/shader-pipeline";

/** Shift+D live telemetry overlay for reader performance nerds. */
export function ReaderPerformanceHud({
  onClose,
  info,
}: {
  onClose: () => void;
  info?: {
    mode?: string;
    page?: string;
    brain?: string;
    chapter?: string;
  };
}) {
  const [frames, setFrames] = useState<number[]>([]);
  const [, refresh] = useState(0);
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let bucket: number[] = [];
    let lastUi = 0;
    const step = (now: number) => {
      const dt = now - last;
      last = now;
      if (dt > 0 && dt < 500) bucket.push(dt);
      if (now - lastUi > 400 && bucket.length) {
        setFrames(bucket.slice(-60));
        bucket = [];
        lastUi = now;
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    const timer = window.setInterval(() => refresh((v) => v + 1), 500);
    return () => {
      cancelAnimationFrame(raf);
      window.clearInterval(timer);
    };
  }, []);
  const recent = frames.slice(-40);
  const avg = recent.length
    ? recent.reduce((total, value) => total + value, 0) / recent.length
    : 0;
  const fps = avg > 0 ? 1000 / avg : 0;
  const sorted = [...recent].sort((a, b) => a - b);
  const p95 = sorted[Math.floor(sorted.length * 0.95)] || 0;
  const decode = decodePool.stats();
  const gpu = gpuPipelineStats();
  const memory = (
    performance as unknown as { memory?: { usedJSHeapSize?: number } }
  ).memory?.usedJSHeapSize;
  return (
    <aside className="reader-hud" aria-label="Performance HUD" role="region">
      <header>
        <strong>
          <Activity size={14} /> Stats for nerds
        </strong>
        <button
          className="icon-button"
          aria-label="Close performance HUD"
          onClick={onClose}
        >
          <X size={14} />
        </button>
      </header>
      <div className="reader-hud-grid">
        <span>FPS</span>
        <strong>
          {fps ? fps.toFixed(0) : "—"}{" "}
          <small>· p95 {p95 ? p95.toFixed(1) + " ms" : "—"}</small>
        </strong>
        <span>Frame bars</span>
        <span className="hud-spark" aria-hidden="true">
          {recent.map((ms, index) => (
            <i
              key={index}
              style={{ height: Math.min(24, Math.max(2, ms / 2)) + "px" }}
            />
          ))}
        </span>
        <span>GPU</span>
        <strong>
          {gpu.webgl2Canvases > 0 ? "WebGL2 persistent" : "2D fallback"} ·{" "}
          {gpu.shaderCompiles} shader compiles · {gpu.draws} draws · ring{" "}
          {Math.min(gpu.maxTextureSlots, gpu.textureUploads)}/
          {gpu.maxTextureSlots} · {gpu.textureEvictions} evicted
        </strong>
        <span>Decode pool</span>
        <strong>
          {decode.workerAvailable ? "Worker" : "Main thread"} ·{" "}
          {decode.cacheEntries} bitmaps ·{" "}
          {(decode.cacheBytes / 1048576).toFixed(1)} MB · {decode.cacheHits}{" "}
          hits · {decode.evicted} evicted
        </strong>
        <span>Prefetch</span>
        <strong>{info?.brain || "balanced"}</strong>
        <span>Reader</span>
        <strong>
          {info?.mode || "manga"}
          {info?.page ? " · page " + info.page : ""}
          {info?.chapter ? " · " + info.chapter : ""}
        </strong>
        {memory !== undefined && (
          <>
            <span>JS heap</span>
            <strong>{(memory / 1048576).toFixed(1)} MB</strong>
          </>
        )}
      </div>
    </aside>
  );
}
