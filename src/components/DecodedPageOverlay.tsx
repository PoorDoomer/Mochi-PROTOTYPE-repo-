import { useEffect, useRef, useState } from "react";
import { decodePool } from "../core/reader/decode-pool";
import { fitBitmapToBudget } from "../core/reader/tiled-canvas";
import { drawPageToCanvas } from "../core/reader/shader-pipeline";

/**
 * High-DPI zoom overlay backed by the Worker decode pool + bounded ImageBitmap
 * cache. It sits over the semantic <img> inside the same transformed spread so
 * 200-400% zoom stays crisp instead of stretching CSS-scaled pixels.
 */
export function DecodedPageOverlay({
  url,
  enabled,
  tone,
  brightness,
}: {
  url: string;
  enabled: boolean;
  tone: string;
  brightness: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [backend, setBackend] = useState<"" | "webgl2" | "2d">("");
  useEffect(() => {
    if (!enabled || !url) {
      setBackend("");
      return;
    }
    let active = true;
    const controller = new AbortController();
    void decodePool
      .request(url, { signal: controller.signal })
      .then((bitmap) => {
        if (!active || !canvasRef.current) return;
        const budget = fitBitmapToBudget(bitmap.width, bitmap.height);
        const canvas = canvasRef.current;
        if (canvas.width !== budget.width) canvas.width = budget.width;
        if (canvas.height !== budget.height) canvas.height = budget.height;
        const result = drawPageToCanvas(
          canvas,
          bitmap,
          tone,
          brightness,
          true,
          url,
        );
        setBackend(result);
      })
      .catch(() => {
        if (active) setBackend("");
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [url, enabled, tone, brightness]);
  if (!enabled) return null;
  return (
    <canvas
      ref={canvasRef}
      className={"manga-page-gpu" + (backend ? " is-ready" : "")}
      data-decoded={backend || "pending"}
      aria-hidden="true"
    />
  );
}
