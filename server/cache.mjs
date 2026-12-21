export class QueueFullError extends Error {
  constructor() {
    super("Work queue is full.");
    this.name = "QueueFullError";
  }
}

/**
 * Small bounded concurrency limiter. Work beyond maxQueue is rejected instead
 * of accumulating memory or saturating CPU indefinitely.
 */
function abortedError(signal) {
  if (signal?.reason !== undefined) return signal.reason;
  if (typeof DOMException === "function")
    return new DOMException("The operation was aborted.", "AbortError");
  const error = new Error("The operation was aborted.");
  error.name = "AbortError";
  return error;
}

export function createConcurrencyLimiter({ concurrency = 1, maxQueue = 0 } = {}) {
  const limit = Math.max(1, Math.floor(concurrency) || 1);
  const queueLimit = Math.max(0, Math.floor(maxQueue) || 0);
  const queue = [];
  const stats = {
    active: 0,
    queued: 0,
    completed: 0,
    rejected: 0,
    cancelled: 0,
    maxActive: 0,
  };
  const cleanup = (job) => {
    if (job.signal && job.onAbort)
      job.signal.removeEventListener("abort", job.onAbort);
  };
  const start = (job) => {
    cleanup(job);
    if (job.signal?.aborted) {
      stats.cancelled++;
      job.reject(abortedError(job.signal));
      return;
    }
    stats.active++;
    stats.maxActive = Math.max(stats.maxActive, stats.active);
    Promise.resolve()
      .then(job.task)
      .then(job.resolve, job.reject)
      .finally(() => {
        stats.active--;
        stats.completed++;
        while (queue.length) {
          const next = queue.shift();
          stats.queued = queue.length;
          if (next.signal?.aborted) {
            cleanup(next);
            stats.cancelled++;
            next.reject(abortedError(next.signal));
            continue;
          }
          start(next);
          break;
        }
        stats.queued = queue.length;
      });
  };
  const enqueue = (job) => {
    // Higher priority work runs first; equal priority stays FIFO.
    const index = queue.findIndex((queued) => queued.priority < job.priority);
    if (index < 0) queue.push(job);
    else queue.splice(index, 0, job);
    stats.queued = queue.length;
  };
  return {
    run(task, signal, options = {}) {
      const requested =
        typeof options === "number" ? options : Number(options?.priority);
      const priority = Number.isFinite(requested) ? requested : 0;
      return new Promise((resolve, reject) => {
        if (signal?.aborted) {
          stats.cancelled++;
          reject(abortedError(signal));
          return;
        }
        const job = { task, resolve, reject, signal, onAbort: null, priority };
        if (signal) {
          job.onAbort = () => {
            const index = queue.indexOf(job);
            if (index < 0) return;
            queue.splice(index, 1);
            stats.queued = queue.length;
            stats.cancelled++;
            cleanup(job);
            reject(abortedError(signal));
          };
        }
        if (stats.active < limit && queue.length === 0) start(job);
        else if (queue.length < queueLimit) {
          enqueue(job);
          if (signal)
            signal.addEventListener("abort", job.onAbort, { once: true });
        } else if (
          queue.length &&
          priority > queue[queue.length - 1].priority
        ) {
          // A low-priority prefetch is a better candidate to drop than an
          // urgent page visible in the reader.
          const evicted = queue.pop();
          cleanup(evicted);
          stats.rejected++;
          evicted.reject(new QueueFullError());
          enqueue(job);
          if (signal)
            signal.addEventListener("abort", job.onAbort, { once: true });
        } else {
          stats.rejected++;
          reject(new QueueFullError());
        }
      });
    },
    stats() {
      return {
        ...stats,
        concurrency: limit,
        maxQueue: queueLimit,
        queued: queue.length,
      };
    },
  };
}

/** Bounded TTL cache with single-flight de-duplication for provider calls. */
export function createSingleFlightCache({
  ttlMs = 2 * 60 * 1000,
  limit = 128,
} = {}) {
  const cache = new Map();
  const inflight = new Map();
  return {
    async get(key, loader) {
      const now = Date.now();
      const hit = cache.get(key);
      if (hit) {
        if (hit.expires > now) {
          cache.delete(key);
          cache.set(key, hit);
          return hit.value;
        }
        cache.delete(key);
      }
      const pending = inflight.get(key);
      if (pending) return pending;
      const task = (async () => {
        const value = await loader();
        if (value !== undefined && value !== null) {
          cache.delete(key);
          cache.set(key, { value, expires: Date.now() + ttlMs });
          while (cache.size > limit) cache.delete(cache.keys().next().value);
        }
        return value;
      })();
      inflight.set(key, task);
      try {
        return await task;
      } finally {
        if (inflight.get(key) === task) inflight.delete(key);
      }
    },
    clear() {
      cache.clear();
      inflight.clear();
    },
  };
}
