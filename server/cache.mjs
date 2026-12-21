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
