import type { PageAnalysis } from "./panel-detection.ts";

export interface DecodeRequestOptions {
  width?: number;
  signal?: AbortSignal;
}

export interface DecodeStats {
  requests: number;
  workerDecoded: number;
  fallbackDecoded: number;
  cacheHits: number;
  cacheEntries: number;
  cacheBytes: number;
  evicted: number;
  cancelled: number;
  workerAvailable: boolean;
}

interface CacheEntry {
  bitmap: ImageBitmap;
  bytes: number;
  width: number;
  height: number;
  analysis?: PageAnalysis;
}

interface Waiter {
  resolve: (value: ImageBitmap) => void;
  reject: (reason?: unknown) => void;
  cleanup: () => void;
}

interface PendingEntry {
  id: number;
  url: string;
  waiters: Waiter[];
  controller?: AbortController;
}

const DEFAULT_MAX_BYTES = 96 * 1024 * 1024;
const DEFAULT_MAX_ENTRIES = 12;

function abortReason(signal?: AbortSignal) {
  if (signal?.reason !== undefined) return signal.reason;
  if (typeof DOMException === "function")
    return new DOMException("The operation was aborted.", "AbortError");
  const error = new Error("The operation was aborted.");
  error.name = "AbortError";
  return error;
}

/**
 * Main-thread facade for the decode worker. Fetches and createImageBitmap run
 * off the main thread, decoded bitmaps transfer zero-copy, and a bounded LRU
 * explicitly closes evicted ImageBitmaps to release GPU memory.
 */
export class DecodePool {
  private worker: Worker | null = null;
  private workerFailed = false;
  private nextId = 1;
  private readonly pending = new Map<number, PendingEntry>();
  private readonly inflightByUrl = new Map<string, number>();
  private readonly cache = new Map<string, CacheEntry>();
  private readonly analysisByUrl = new Map<string, PageAnalysis>();
  private cacheBytes = 0;
  private readonly maxBytes: number;
  private readonly maxEntries: number;
  private readonly statsData = {
    requests: 0,
    workerDecoded: 0,
    fallbackDecoded: 0,
    cacheHits: 0,
    evicted: 0,
    cancelled: 0,
  };

  constructor(
    options: {
      maxBytes?: number;
      maxEntries?: number;
      worker?: Worker | null;
    } = {},
  ) {
    this.maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
    this.maxEntries = options.maxEntries ?? DEFAULT_MAX_ENTRIES;
    if (options.worker !== undefined) {
      this.worker = options.worker;
    } else if (typeof Worker !== "undefined") {
      try {
        this.worker = new Worker(
          new URL("../../workers/decode.worker.ts", import.meta.url),
          { type: "module" },
        );
      } catch {
        this.worker = null;
      }
    }
    if (this.worker) {
      this.worker.onmessage = (event) => this.onWorkerMessage(event);
      this.worker.onerror = () => this.onWorkerFailure();
    }
  }

  private onWorkerMessage(event: MessageEvent) {
    const data = event.data as {
      id: number;
      bitmap?: ImageBitmap;
      analysis?: PageAnalysis | null;
      error?: string;
      aborted?: boolean;
    };
    const entry = this.pending.get(data.id);
    if (!entry) {
      data.bitmap?.close();
      return;
    }
    if (data.bitmap) {
      this.statsData.workerDecoded++;
      if (data.analysis) this.analysisByUrl.set(entry.url, data.analysis);
      this.finishEntry(entry, data.bitmap);
      return;
    }
    if (data.aborted) {
      this.statsData.cancelled++;
      this.rejectEntry(entry, abortReason());
      return;
    }
    this.rejectEntry(
      entry,
      new Error(data.error || "Page image could not decode."),
    );
  }

  private onWorkerFailure() {
    this.workerFailed = true;
    this.worker = null;
    const entries = [...this.pending.values()];
    this.pending.clear();
    this.inflightByUrl.clear();
    for (const entry of entries) {
      const controller = new AbortController();
      entry.controller = controller;
      void this.decodeOnMain(entry.url, controller.signal)
        .then((bitmap) => {
          this.statsData.fallbackDecoded++;
          this.finishEntry(entry, bitmap);
        })
        .catch((error) => this.rejectEntry(entry, error));
    }
  }

  private finishEntry(entry: PendingEntry, bitmap: ImageBitmap) {
    this.pending.delete(entry.id);
    if (this.inflightByUrl.get(entry.url) === entry.id)
      this.inflightByUrl.delete(entry.url);
    this.remember(entry.url, bitmap);
    const waiters = entry.waiters.splice(0);
    for (const waiter of waiters) {
      waiter.cleanup();
      waiter.resolve(bitmap);
    }
  }

  private rejectEntry(entry: PendingEntry, reason: unknown) {
    this.pending.delete(entry.id);
    if (this.inflightByUrl.get(entry.url) === entry.id)
      this.inflightByUrl.delete(entry.url);
    const waiters = entry.waiters.splice(0);
    for (const waiter of waiters) {
      waiter.cleanup();
      waiter.reject(reason);
    }
  }

  private cancelEntry(entry: PendingEntry) {
    this.pending.delete(entry.id);
    if (this.inflightByUrl.get(entry.url) === entry.id)
      this.inflightByUrl.delete(entry.url);
    entry.controller?.abort(abortReason());
    if (this.worker && !this.workerFailed)
      this.worker.postMessage({ type: "cancel", id: entry.id });
  }

  private remember(url: string, bitmap: ImageBitmap) {
    const previous = this.cache.get(url);
    if (previous) {
      if (previous.bitmap !== bitmap) previous.bitmap.close();
      this.cacheBytes -= previous.bytes;
      this.cache.delete(url);
    }
    const bytes = Math.max(1, bitmap.width * bitmap.height * 4);
    this.cache.set(url, {
      bitmap,
      bytes,
      width: bitmap.width,
      height: bitmap.height,
    });
    this.cacheBytes += bytes;
    while (
      this.cache.size > this.maxEntries ||
      (this.cacheBytes > this.maxBytes && this.cache.size > 1)
    ) {
      const oldest = this.cache.entries().next().value;
      if (!oldest) break;
      const [oldUrl, entry] = oldest;
      if (oldUrl === url && this.cache.size > 1) {
        this.cache.delete(oldUrl);
        this.cache.set(oldUrl, entry);
        continue;
      }
      this.cache.delete(oldUrl);
      this.cacheBytes -= entry.bytes;
      entry.bitmap.close();
      this.statsData.evicted++;
    }
  }

  private async decodeOnMain(url: string, signal?: AbortSignal) {
    const response = await fetch(url, { signal });
    if (!response.ok)
      throw new Error("Page image request failed with " + response.status);
    const blob = await response.blob();
    return createImageBitmap(blob);
  }

  private addWaiter(entry: PendingEntry, signal?: AbortSignal) {
    return new Promise<ImageBitmap>((resolve, reject) => {
      if (signal?.aborted) {
        reject(abortReason(signal));
        return;
      }
      let waiter: Waiter;
      const onAbort = () => {
        const index = entry.waiters.indexOf(waiter);
        if (index >= 0) entry.waiters.splice(index, 1);
        waiter.cleanup();
        this.statsData.cancelled++;
        reject(abortReason(signal));
        if (!entry.waiters.length) this.cancelEntry(entry);
      };
      waiter = {
        resolve,
        reject,
        cleanup: () => signal?.removeEventListener("abort", onAbort),
      };
      entry.waiters.push(waiter);
      signal?.addEventListener("abort", onAbort, { once: true });
    });
  }

  request(
    url: string,
    options: DecodeRequestOptions = {},
  ): Promise<ImageBitmap> {
    if (!url)
      return Promise.reject(new Error("A page image URL is required."));
    if (options.signal?.aborted)
      return Promise.reject(abortReason(options.signal));
    this.statsData.requests++;
    const hit = this.cache.get(url);
    if (hit) {
      this.cache.delete(url);
      this.cache.set(url, hit);
      this.statsData.cacheHits++;
      return Promise.resolve(hit.bitmap);
    }
    const existingId = this.inflightByUrl.get(url);
    if (existingId !== undefined) {
      const existing = this.pending.get(existingId);
      if (existing) return this.addWaiter(existing, options.signal);
    }
    const id = this.nextId++;
    const entry: PendingEntry = { id, url, waiters: [] };
    this.pending.set(id, entry);
    this.inflightByUrl.set(url, id);
    const promise = this.addWaiter(entry, options.signal);
    if (
      options.signal?.aborted &&
      this.pending.get(id) === entry &&
      !entry.waiters.length
    ) {
      this.pending.delete(id);
      if (this.inflightByUrl.get(url) === id) this.inflightByUrl.delete(url);
      return promise;
    }
    if (this.worker && !this.workerFailed) {
      this.worker.postMessage({ id, url, width: options.width });
    } else {
      const controller = new AbortController();
      entry.controller = controller;
      void this.decodeOnMain(url, controller.signal)
        .then((bitmap) => {
          if (this.pending.get(id) !== entry) {
            bitmap.close();
            return;
          }
          this.statsData.fallbackDecoded++;
          this.finishEntry(entry, bitmap);
        })
        .catch((error) => {
          if (this.pending.get(id) === entry) this.rejectEntry(entry, error);
        });
    }
    return promise;
  }

  /** Fire-and-forget warmup used by the reader prefetch brain. */
  prefetch(url: string, urgent = false) {
    if (!url) return;
    if (this.cache.has(url) || this.inflightByUrl.has(url)) return;
    void this.request(url).catch(() => {});
    void urgent;
  }

  peek(url: string) {
    const entry = this.cache.get(url);
    if (!entry) return undefined;
    this.cache.delete(url);
    this.cache.set(url, entry);
    return entry.bitmap;
  }

  /** Panel boxes / auto-crop bounds produced by the decode worker, if any. */
  analysisFor(url: string) {
    return this.analysisByUrl.get(url);
  }

  clear() {
    for (const entry of this.cache.values()) entry.bitmap.close();
    this.cache.clear();
    this.cacheBytes = 0;
    for (const entry of [...this.pending.values()]) {
      this.cancelEntry(entry);
      this.rejectEntry(entry, abortReason());
    }
    this.analysisByUrl.clear();
    this.inflightByUrl.clear();
  }

  stats(): DecodeStats {
    return {
      ...this.statsData,
      cacheEntries: this.cache.size,
      cacheBytes: this.cacheBytes,
      workerAvailable: Boolean(this.worker) && !this.workerFailed,
    };
  }
}

export const decodePool = new DecodePool();
