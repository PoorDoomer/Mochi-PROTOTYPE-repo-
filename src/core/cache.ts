export function abortError(signal?: AbortSignal) {
  if (signal?.reason !== undefined) return signal.reason;
  if (typeof DOMException === "function")
    return new DOMException("The operation was aborted.", "AbortError");
  const error = new Error("The operation was aborted.");
  error.name = "AbortError";
  return error;
}

export interface BoundedCacheOptions {
  ttlMs?: number;
  limit?: number;
}

/**
 * Bounded TTL cache with single-flight loading. Multiple callers asking for
 * the same key share one request; each caller can still abort independently.
 * The shared request is cancelled only once every waiter has aborted, and
 * failures are never cached.
 */
export function createBoundedCache<T>({
  ttlMs = 2 * 60 * 1000,
  limit = 64,
}: BoundedCacheOptions = {}) {
  const entries = new Map<string, { value: T; expires: number }>();
  type Shared = {
    controller: AbortController;
    waiters: number;
    settled: boolean;
    promise: Promise<T>;
  };
  const inflight = new Map<string, Shared>();

  function get(key: string): T | undefined {
    const hit = entries.get(key);
    if (!hit) return undefined;
    if (hit.expires > Date.now()) {
      entries.delete(key);
      entries.set(key, hit);
      return hit.value;
    }
    entries.delete(key);
    return undefined;
  }

  function set(key: string, value: T) {
    entries.delete(key);
    entries.set(key, { value, expires: Date.now() + ttlMs });
    while (entries.size > limit) {
      const oldest = entries.keys().next().value;
      if (oldest === undefined) break;
      entries.delete(oldest);
    }
  }

  async function load(
    key: string,
    loader: (signal: AbortSignal) => Promise<T>,
    signal?: AbortSignal,
  ): Promise<T> {
    const hit = get(key);
    if (hit !== undefined) return hit;
    if (signal?.aborted) throw abortError(signal);
    let shared = inflight.get(key);
    if (!shared) {
      const controller = new AbortController();
      const record: Shared = {
        controller,
        waiters: 0,
        settled: false,
        promise: Promise.resolve() as unknown as Promise<T>,
      };
      record.promise = (async () => {
        try {
          const value = await loader(controller.signal);
          if (!controller.signal.aborted) set(key, value);
          return value;
        } finally {
          record.settled = true;
          if (inflight.get(key) === record) inflight.delete(key);
        }
      })();
      record.promise.catch(() => {});
      inflight.set(key, record);
      shared = record;
    }
    const current = shared;
    current.waiters++;
    if (!signal) {
      return current.promise.then(
        (value) => {
          current.waiters--;
          return value;
        },
        (error) => {
          current.waiters--;
          throw error;
        },
      );
    }
    return new Promise<T>((resolve, reject) => {
      let finished = false;
      const cleanup = () => signal.removeEventListener("abort", onAbort);
      const onAbort = () => {
        if (finished) return;
        finished = true;
        cleanup();
        current.waiters--;
        if (current.waiters <= 0 && !current.settled) {
          current.controller.abort();
          if (inflight.get(key) === current) inflight.delete(key);
        }
        reject(abortError(signal));
      };
      signal.addEventListener("abort", onAbort, { once: true });
      current.promise.then(
        (value) => {
          if (finished) return;
          finished = true;
          cleanup();
          current.waiters--;
          resolve(value);
        },
        (error) => {
          if (finished) return;
          finished = true;
          cleanup();
          current.waiters--;
          reject(error);
        },
      );
    });
  }

  return {
    load,
    get,
    set,
    delete(key: string) {
      entries.delete(key);
    },
    clear() {
      entries.clear();
      for (const shared of inflight.values()) shared.controller.abort();
      inflight.clear();
    },
    size: () => entries.size,
  };
}
