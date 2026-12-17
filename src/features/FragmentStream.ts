/** FFmpeg provides fMP4; the browser owns parsing/decoding. This adapter only
 * schedules appends and eviction. It never buffers a whole film in JavaScript. */
export async function attachFragmentStream(
  video: HTMLVideoElement,
  source: string,
  mime: string,
  duration: number,
  signal: AbortSignal,
) {
  if (!window.MediaSource || !MediaSource.isTypeSupported(mime))
    throw Error(
      "This video codec is unsupported by Mochi on this device. Choose an H.264 stream or open VLC/mpv.",
    );
  const media = new MediaSource();
  const url = URL.createObjectURL(media);
  const aborted = () => new DOMException("Playback cancelled", "AbortError");
  const event = (target: EventTarget, name: string) =>
    new Promise<void>((resolve, reject) => {
      if (signal.aborted) return reject(aborted());
      const clean = () => {
        target.removeEventListener(name, done);
        target.removeEventListener("error", error);
        signal.removeEventListener("abort", cancel);
      };
      const done = () => {
        clean();
        resolve();
      };
      const error = () => {
        clean();
        reject(Error("The compatibility stream could not be decoded."));
      };
      const cancel = () => {
        clean();
        reject(aborted());
      };
      target.addEventListener(name, done, { once: true });
      target.addEventListener("error", error, { once: true });
      signal.addEventListener("abort", cancel, { once: true });
    });
  const movement = () =>
    new Promise<void>((resolve, reject) => {
      if (signal.aborted) return reject(aborted());
      const names = ["timeupdate", "seeking", "play"];
      const clean = () => {
        names.forEach((name) => video.removeEventListener(name, done));
        signal.removeEventListener("abort", cancel);
      };
      const done = () => {
        clean();
        resolve();
      };
      const cancel = () => {
        clean();
        reject(aborted());
      };
      names.forEach((name) =>
        video.addEventListener(name, done, { once: true }),
      );
      signal.addEventListener("abort", cancel, { once: true });
    });
  try {
    const opened = event(media, "sourceopen");
    video.src = url;
    await opened;
    if (signal.aborted) throw aborted();
    const buffer = media.addSourceBuffer(mime);
    media.duration = duration;
    const response = await fetch(source, { signal, cache: "no-store" });
    if (!response.ok || !response.body)
      throw Error("Audio stream could not connect. Retry playback.");
    const reader = response.body.getReader();
    try {
      for (;;) {
        if (signal.aborted) throw aborted();
        // Pause network reads rather than allocating a growing pending queue.
        while (
          buffer.buffered.length &&
          buffer.buffered.end(buffer.buffered.length - 1) - video.currentTime >
            20
        )
          await movement();
        const chunk = await reader.read();
        if (chunk.done) break;
        if (
          buffer.buffered.length &&
          video.currentTime > 30 &&
          buffer.buffered.start(0) < video.currentTime - 30
        ) {
          buffer.remove(0, video.currentTime - 30);
          await event(buffer, "updateend");
        }
        buffer.appendBuffer(chunk.value as Uint8Array<ArrayBuffer>);
        await event(buffer, "updateend");
      }
      if (!signal.aborted && media.readyState === "open") {
        const end = buffer.buffered.length
          ? buffer.buffered.end(buffer.buffered.length - 1)
          : 0;
        if (end < duration - 0.5)
          throw Error(
            "The source stopped before the movie finished. Retry playback to reconnect.",
          );
        media.endOfStream();
      }
    } finally {
      await reader.cancel().catch(() => {});
      reader.releaseLock();
    }
  } finally {
    URL.revokeObjectURL(url);
  }
}
