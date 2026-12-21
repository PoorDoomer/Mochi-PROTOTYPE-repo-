/// <reference lib="webworker" />
import {
  analyzePageLuma,
  rgbaToLuma,
  type PageAnalysis,
} from "../core/reader/panel-detection.ts";
import {
  loadReaderKernel,
  type ReaderKernel,
} from "../core/reader/reader-kernel.ts";

type DecodeRequest = {
  id: number;
  url: string;
  width?: number;
};

type CancelMessage = { type: "cancel"; id: number };

const controllers = new Map<number, AbortController>();
const kernelReady: Promise<ReaderKernel | null> = loadReaderKernel().catch(
  () => null,
);

self.onmessage = async (
  event: MessageEvent<DecodeRequest | CancelMessage>,
) => {
  const data = event.data;
  if ("type" in data && data.type === "cancel") {
    const cancel = data as CancelMessage;
    controllers.get(cancel.id)?.abort();
    controllers.delete(cancel.id);
    return;
  }
  const { id, url, width } = data as DecodeRequest;
  const controller = new AbortController();
  controllers.set(id, controller);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok)
      throw new Error("Page image request failed with " + response.status);
    const blob = await response.blob();
    const options: ImageBitmapOptions | undefined = width
      ? { resizeWidth: Math.max(1, Math.round(width)), resizeQuality: "high" }
      : undefined;
    const bitmap = options
      ? await createImageBitmap(blob, options)
      : await createImageBitmap(blob);
    let analysis: PageAnalysis | null = null;
    try {
      if (typeof OffscreenCanvas !== "undefined") {
        const scale = Math.min(
          1,
          72 / Math.max(1, bitmap.width),
          96 / Math.max(1, bitmap.height),
        );
        const width = Math.max(1, Math.round(bitmap.width * scale));
        const height = Math.max(1, Math.round(bitmap.height * scale));
        const canvas = new OffscreenCanvas(width, height);
        const context = canvas.getContext("2d", { willReadFrequently: true });
        if (context) {
          context.drawImage(bitmap, 0, 0, width, height);
          const pixels = context.getImageData(0, 0, width, height).data;
          const luma = rgbaToLuma(pixels, width, height);
          const kernel = await kernelReady;
          const bounds = kernel?.contentBounds(luma, width, height) || undefined;
          analysis = analyzePageLuma(luma, width, height, "rtl", bounds);
        }
      }
    } catch {}
    controllers.delete(id);
    (self as unknown as DedicatedWorkerGlobalScope).postMessage(
      { id, bitmap, width: bitmap.width, height: bitmap.height, analysis },
      [bitmap],
    );
  } catch (error) {
    controllers.delete(id);
    (self as unknown as DedicatedWorkerGlobalScope).postMessage({
      id,
      error:
        error instanceof Error ? error.message : "Page image could not decode.",
      aborted: controller.signal.aborted,
    });
  }
};
