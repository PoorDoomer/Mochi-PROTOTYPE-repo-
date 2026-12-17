/**
 * Transactional in-memory vault backend for tests and benchmarks. Each
 * `transaction` snapshots the stores it touches and rolls back if the callback
 * throws, so partial writes never survive — like IndexedDB.
 */
export function memoryBackend(initial = {}) {
  const data = new Map();
  for (const [store, records] of Object.entries(initial))
    data.set(store, new Map(Object.entries(records)));
  const copy = (store) => new Map(data.get(store) || []);
  return {
    data,
    stores: () => new Map([...data].map(([k, v]) => [k, new Map(v)])),
    async transaction(stores, mode, work) {
      const snapshots = new Map(stores.map((store) => [store, copy(store)]));
      for (const store of stores) if (!data.has(store)) data.set(store, new Map());
      const tx = {
        async get(store, key) {
          const value = data.get(store)?.get(key);
          return value === undefined ? undefined : structuredClone(value);
        },
        async put(store, key, value) {
          data.get(store).set(key, structuredClone(value));
        },
        async delete(store, key) {
          data.get(store).delete(key);
        },
        async entries(store) {
          return [...(data.get(store) || new Map())].map(([key, value]) => ({
            key,
            value: structuredClone(value),
          }));
        },
      };
      try {
        return await work(tx);
      } catch (error) {
        if (mode === "readwrite")
          for (const [store, snapshot] of snapshots) data.set(store, snapshot);
        throw error;
      }
    },
  };
}
