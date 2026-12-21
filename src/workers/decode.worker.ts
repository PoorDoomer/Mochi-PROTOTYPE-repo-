/// <reference lib="webworker" />

type DecodeRequest = {
  id: number;
  url: string;
  width?: number;
};

type CancelMessage = { type: "cancel"; id: number };

const controllers = new Map<number, AbortController>();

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
    controllers.delete(id);
    (self as unknown as DedicatedWorkerGlobalScope).postMessage(
      { id, bitmap, width: bitmap.width, height: bitmap.height },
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
