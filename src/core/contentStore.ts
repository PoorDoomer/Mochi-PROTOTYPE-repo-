/**
 * Content-addressed offline vault.
 *
 * Identical blobs (repeated imports, the same chapter page in two editions) are
 * stored once under their SHA-256 digest; edition/file ids point at content via
 * ref records. Reference counts are always recomputed from refs inside the same
 * transaction, so a crash can never leave a live ref without its bytes and the
 * last reference to a blob is only dropped when that ref is removed.
 *
 * The vault is device-local: nothing here deduplicates across users or servers.
 * Storage lives behind a small backend interface so IndexedDB serves browsers
 * and tests can drive a transactional in-memory backend.
 */
export const VAULT_FLAG_KEY = "mochi.vault.enabled";
/**
 * The vault is opt-in: a library with no repeated files or pages saves nothing
 * (see docs/audits/offline-dedup.md), so existing per-file storage stays the
 * default and both stores are read together once the flag is on.
 */
export function vaultEnabled(): boolean {
  try {
    return (
      typeof localStorage !== "undefined" &&
      localStorage.getItem(VAULT_FLAG_KEY) === "1"
    );
  } catch {
    return false;
  }
}
export function setVaultEnabled(enabled: boolean) {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(VAULT_FLAG_KEY, enabled ? "1" : "");
  } catch {}
}
export type Digest = string;
export interface ContentRef {
  id: string;
  digest: Digest;
  size: number;
  type: string;
  updatedAt: string;
}
export interface BlobRecord {
  format: "mochi-content-v1";
  bytes: ArrayBuffer;
  type: string;
  size: number;
  digest: Digest;
  refcount: number;
  createdAt: string;
}
export interface VaultEntry {
  key: string;
  value: unknown;
}
export interface VaultTransaction {
  get(store: string, key: string): Promise<unknown>;
  put(store: string, key: string, value: unknown): Promise<void>;
  delete(store: string, key: string): Promise<void>;
  entries(store: string): Promise<VaultEntry[]>;
}
export interface VaultBackend {
  transaction<T>(
    stores: string[],
    mode: "readonly" | "readwrite",
    work: (tx: VaultTransaction) => Promise<T>,
  ): Promise<T>;
}
export type Hasher = (bytes: ArrayBuffer) => Promise<Digest>;
const BLOBS = "blobs",
  REFS = "refs",
  META = "meta",
  SWEEP_KEY = "sweep",
  MIGRATION_KEY = "migration";
export const VAULT_STORES = [BLOBS, REFS, META];
export const MAX_OFFLINE_BLOB = 100 * 1024 * 1024;
const hex = (buffer: ArrayBuffer) =>
  Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, "0")).join(
    "",
  );
/** SHA-256 of bytes already read from a blob, so a large blob is read once. */
export const digestBytes: Hasher = async (bytes) => {
  if (typeof crypto === "undefined" || !crypto.subtle)
    throw new Error("This device cannot hash files safely (Web Crypto missing).");
  return hex(await crypto.subtle.digest("SHA-256", bytes));
};
export interface PutResult {
  digest: Digest;
  size: number;
  refcount: number;
  /** The bytes already existed under this digest and were not written again. */
  deduplicated: boolean;
  /** False when the id already pointed at exactly these bytes. */
  changed: boolean;
}
export interface MigrationState {
  cursor: string | null;
  done: boolean;
  migrated: number;
  updatedAt: string;
}
export interface LegacySource {
  keys(): Promise<string[]>;
  get(key: string): Promise<Blob | undefined>;
  remove?(key: string): Promise<void>;
}
export interface MigrationOptions {
  mode?: "copy" | "move";
  signal?: AbortSignal;
  onProgress?: (progress: { done: number; total: number }) => void;
}
export interface MigrationReport {
  migrated: number;
  unchanged: number;
  skipped: string[];
  failed: { key: string; error: string }[];
  done: boolean;
  remaining: number;
  resumed: boolean;
}
export interface VaultStats {
  refs: number;
  blobs: number;
  logicalBytes: number;
  physicalBytes: number;
  savedBytes: number;
  shareRatio: number;
  orphanBytes: number;
  missingRefs: string[];
}
export interface ReconcileReport {
  repaired: number;
  deletedOrphans: number;
  missingRefs: string[];
  sweptBytes: number;
  resumed: boolean;
}
export interface ContentStore {
  put(
    id: string,
    blob: Blob,
    options?: { digest?: Digest },
  ): Promise<PutResult>;
  get(id: string): Promise<Blob | undefined>;
  has(id: string): Promise<boolean>;
  ref(id: string): Promise<ContentRef | undefined>;
  remove(id: string): Promise<boolean>;
  keys(): Promise<string[]>;
  stats(): Promise<VaultStats>;
  reconcile(): Promise<ReconcileReport>;
  migrate(
    source: LegacySource,
    options?: MigrationOptions,
  ): Promise<MigrationReport>;
}
/** Recount a digest from the ref store. Deletes bytes only with zero refs. */
async function recount(tx: VaultTransaction, digest: Digest) {
  const record = (await tx.get(BLOBS, digest)) as BlobRecord | undefined;
  if (!record) return 0;
  const live = (await tx.entries(REFS)).filter(
    (entry) => (entry.value as ContentRef | undefined)?.digest === digest,
  ).length;
  if (!live) {
    await tx.delete(BLOBS, digest);
    return 0;
  }
  if (record.refcount !== live)
    await tx.put(BLOBS, digest, { ...record, refcount: live });
  return live;
}
export function createContentStore(
  backend: VaultBackend,
  options: { hash?: Hasher } = {},
): ContentStore {
  const hash = options.hash || digestBytes;
  const store: ContentStore = {
    async put(id, blob, putOptions = {}) {
      if (!id) throw new Error("A vault reference needs an id.");
      if (blob.size > MAX_OFFLINE_BLOB)
        throw new Error("This download is over the 100 MB web limit.");
      const buffer = await blob.arrayBuffer();
      const digest = putOptions.digest || (await hash(buffer));
      const type = blob.type || "";
      const now = new Date().toISOString();
      return backend.transaction<PutResult>(
        [REFS, BLOBS],
        "readwrite",
        async (tx) => {
          const previous = (await tx.get(REFS, id)) as ContentRef | undefined;
          const existing = (await tx.get(BLOBS, digest)) as
            | BlobRecord
            | undefined;
          if (previous?.digest === digest && existing) {
            await recount(tx, digest);
            return {
              digest,
              size: buffer.byteLength,
              refcount: existing.refcount,
              deduplicated: true,
              changed: false,
            };
          }
          if (!existing)
            await tx.put(BLOBS, digest, {
              format: "mochi-content-v1",
              bytes: buffer,
              type,
              size: buffer.byteLength,
              digest,
              refcount: 0,
              createdAt: now,
            } satisfies BlobRecord);
          await tx.put(REFS, id, {
            id,
            digest,
            size: buffer.byteLength,
            type,
            updatedAt: now,
          } satisfies ContentRef);
          const refcount = await recount(tx, digest);
          if (previous && previous.digest !== digest)
            await recount(tx, previous.digest);
          return {
            digest,
            size: buffer.byteLength,
            refcount,
            deduplicated: !!existing,
            changed: true,
          };
        },
      );
    },
    async ref(id) {
      return (await backend.transaction([REFS], "readonly", (tx) =>
        tx.get(REFS, id),
      )) as ContentRef | undefined;
    },
    async get(id) {
      return backend.transaction([REFS, BLOBS], "readonly", async (tx) => {
        const ref = (await tx.get(REFS, id)) as ContentRef | undefined;
        if (!ref) return undefined;
        const record = (await tx.get(BLOBS, ref.digest)) as
          | BlobRecord
          | undefined;
        // A ref whose bytes are gone is reported missing, never offline.
        if (!record) return undefined;
        return new Blob([record.bytes], { type: record.type || ref.type });
      });
    },
    async has(id) {
      return !!(await store.get(id));
    },
    async remove(id) {
      return backend.transaction([REFS, BLOBS], "readwrite", async (tx) => {
        const previous = (await tx.get(REFS, id)) as ContentRef | undefined;
        if (!previous) return false;
        await tx.delete(REFS, id);
        await recount(tx, previous.digest);
        return true;
      });
    },
    async keys() {
      return backend.transaction([REFS], "readonly", async (tx) =>
        (await tx.entries(REFS)).map((entry) => entry.key),
      );
    },
    async stats() {
      return backend.transaction([REFS, BLOBS], "readonly", async (tx) => {
        const refs = (await tx.entries(REFS)).map(
          (entry) => entry.value as ContentRef,
        );
        const blobs = (await tx.entries(BLOBS)).map(
          (entry) => entry.value as BlobRecord,
        );
        const byDigest = new Map(blobs.map((b) => [b.digest, b]));
        const logicalBytes = refs.reduce((sum, r) => sum + (r.size || 0), 0);
        const referenced = new Set(refs.map((r) => r.digest));
        const physicalBytes = blobs.reduce((sum, b) => sum + (b.size || 0), 0);
        const referencedBytes = blobs
          .filter((b) => referenced.has(b.digest))
          .reduce((sum, b) => sum + (b.size || 0), 0);
        const orphanBytes = blobs
          .filter((b) => !referenced.has(b.digest))
          .reduce((sum, b) => sum + (b.size || 0), 0);
        const savedBytes = Math.max(0, logicalBytes - referencedBytes);
        return {
          refs: refs.length,
          blobs: blobs.length,
          logicalBytes,
          physicalBytes,
          savedBytes,
          shareRatio: logicalBytes ? savedBytes / logicalBytes : 0,
          orphanBytes,
          missingRefs: refs
            .filter((r) => !byDigest.has(r.digest))
            .map((r) => r.id),
        };
      });
    },
    async reconcile() {
      const journal = (await backend.transaction(
        [META],
        "readonly",
        (tx) => tx.get(META, SWEEP_KEY),
      )) as { digests: Digest[] } | undefined;
      const resumed = !!journal;
      const candidates = new Set(journal?.digests || []);
      const missingRefs: string[] = [];
      let repaired = 0,
        deletedOrphans = 0,
        sweptBytes = 0;
      await backend.transaction([REFS, BLOBS], "readonly", async (tx) => {
        const refs = (await tx.entries(REFS)).map(
          (entry) => entry.value as ContentRef,
        );
        const blobs = (await tx.entries(BLOBS)).map(
          (entry) => entry.value as BlobRecord,
        );
        const live = new Set(refs.map((r) => r.digest));
        const present = new Map(blobs.map((b) => [b.digest, b]));
        for (const ref of refs)
          if (!present.has(ref.digest)) missingRefs.push(ref.id);
        for (const blob of blobs)
          if (!live.has(blob.digest)) candidates.add(blob.digest);
      });
      // Journal the sweep first: a crash leaves resumable candidates, never a
      // half-recorded deletion.
      if (candidates.size)
        await backend.transaction([META], "readwrite", (tx) =>
          tx.put(META, SWEEP_KEY, {
            digests: [...candidates],
            startedAt: new Date().toISOString(),
          }),
        );
      for (const digest of candidates) {
        await backend.transaction([REFS, BLOBS, META], "readwrite", async (tx) => {
          const refs = (await tx.entries(REFS)).filter(
            (entry) => (entry.value as ContentRef)?.digest === digest,
          );
          const record = (await tx.get(BLOBS, digest)) as
            | BlobRecord
            | undefined;
          if (refs.length) {
            // Re-checked inside the deleting transaction: a ref added after the
            // mark pass keeps its bytes.
            if (record && record.refcount !== refs.length) {
              await tx.put(BLOBS, digest, { ...record, refcount: refs.length });
              repaired++;
            }
          } else {
            if (record) {
              sweptBytes += record.size || 0;
              deletedOrphans++;
              await tx.delete(BLOBS, digest);
            }
          }
          const remaining = ((await tx.get(META, SWEEP_KEY)) as
            | { digests: Digest[] }
            | undefined)?.digests.filter((d) => d !== digest);
          if (remaining?.length)
            await tx.put(META, SWEEP_KEY, {
              digests: remaining,
              startedAt: new Date().toISOString(),
            });
          else await tx.delete(META, SWEEP_KEY);
        });
        }
        await backend.transaction([REFS, BLOBS], "readwrite", async (tx) => {
          const digests = new Set(
          (await tx.entries(REFS)).map(
            (entry) => (entry.value as ContentRef).digest,
          ),
        );
        const orphans = (await tx.entries(BLOBS))
          .map((entry) => entry.value as BlobRecord)
          .filter((blob) => blob.refcount === 0 && !digests.has(blob.digest))
          .map((blob) => blob.digest);
        for (const digest of digests) {
          const before = (await tx.get(BLOBS, digest)) as
            | BlobRecord
            | undefined;
          if (!before) continue;
          const live = await recount(tx, digest);
          if (live !== before.refcount) repaired++;
        }
        for (const digest of orphans) {
          const record = (await tx.get(BLOBS, digest)) as
            | BlobRecord
            | undefined;
          if (!record) continue;
          sweptBytes += record.size || 0;
          deletedOrphans++;
          await tx.delete(BLOBS, digest);
        }
      });
      if (candidates.size === 0)
        await backend.transaction([META], "readwrite", (tx) =>
          tx.delete(META, SWEEP_KEY),
        );
      return { repaired, deletedOrphans, missingRefs, sweptBytes, resumed };
    },
    async migrate(source, migrateOptions = {}) {
      const mode = migrateOptions.mode || "move";
      const state = ((await backend.transaction([META], "readonly", (tx) =>
        tx.get(META, MIGRATION_KEY),
      )) as MigrationState | undefined) || {
        cursor: null,
        done: false,
        migrated: 0,
        updatedAt: new Date().toISOString(),
      };
      const resumed = !!state.cursor || state.migrated > 0 || state.done;
      const all = (await source.keys()).slice().sort();
      const pending = all.filter((key) => !state.cursor || key > state.cursor);
      const report: MigrationReport = {
        migrated: 0,
        unchanged: 0,
        skipped: [],
        failed: [],
        done: false,
        remaining: pending.length,
        resumed,
      };
      let cursor = state.cursor,
        migrated = state.migrated,
        processed = 0;
      const persist = (done: boolean) =>
        backend.transaction([META], "readwrite", (tx) =>
          tx.put(META, MIGRATION_KEY, {
            cursor,
            done,
            migrated,
            updatedAt: new Date().toISOString(),
          } satisfies MigrationState),
        );
      for (const key of pending) {
        if (migrateOptions.signal?.aborted) break;
        try {
          const blob = await source.get(key);
          if (blob) {
            const result = await store.put(key, blob);
            if (result.changed) report.migrated++;
            else report.unchanged++;
          } else {
            // An unavailable file is never claimed offline.
            report.skipped.push(key);
          }
          migrated++;
          // The legacy key is removed only after the vault commit, so a crash
          // in between leaves the bytes in both places and re-runs are no-ops.
          if (blob && mode === "move" && source.remove)
            await source.remove(key);
          cursor = key;
          processed++;
        } catch (error) {
          // Stop on the failing key: the next run resumes exactly there.
          report.failed.push({ key, error: (error as Error).message });
          await persist(false);
          report.remaining = pending.length - processed;
          migrateOptions.onProgress?.({
            done: processed,
            total: pending.length,
          });
          return report;
        }
        await persist(false);
        migrateOptions.onProgress?.({ done: processed, total: pending.length });
      }
      report.done = processed === pending.length && !report.failed.length;
      report.remaining = pending.length - processed;
      await persist(report.done);
      return report;
    },
  };
  return store;
}

/**
 * IndexedDB backend over its own database so the existing `mochi-files` store
 * and every caller of storage.ts keep working unchanged. Each callback runs
 * inside one transaction; requests are awaited through promise wrappers.
 */
export function indexedDbVaultBackend(name = "mochi-vault"): VaultBackend {
  let connection: Promise<IDBDatabase> | undefined;
  const open = () => {
    if (connection) return connection;
    connection = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(name, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        for (const store of VAULT_STORES)
          if (!db.objectStoreNames.contains(store)) db.createObjectStore(store);
      };
      request.onsuccess = () => {
        request.result.onversionchange = () => {
          request.result.close();
          connection = undefined;
        };
        resolve(request.result);
      };
      request.onerror = () => {
        connection = undefined;
        reject(request.error);
      };
    });
    return connection;
  };
  return {
    async transaction(stores, mode, work) {
      const db = await open();
      const tx = db.transaction(stores, mode);
      const request = <T>(r: IDBRequest<T>) =>
        new Promise<T>((resolve, reject) => {
          r.onsuccess = () => resolve(r.result);
          r.onerror = () => reject(r.error);
        });
      const handle: VaultTransaction = {
        get: (store, key) => request(tx.objectStore(store).get(key)),
        put: (store, key, value) =>
          request(tx.objectStore(store).put(value, key)).then(() => undefined),
        delete: (store, key) =>
          request(tx.objectStore(store).delete(key)).then(() => undefined),
        entries: async (store) => {
          const keys = await request(tx.objectStore(store).getAllKeys());
          const values = await Promise.all(
            keys.map((key) =>
              request(tx.objectStore(store).get(key)).then((value) => ({
                key: String(key),
                value,
              })),
            ),
          );
          return values;
        },
      };
      const settled = new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        // Request errors surface through onabort; some WebKit versions leave
        // transaction.error unset until then.
        tx.onerror = () => {};
        tx.onabort = () =>
          reject(tx.error || new Error("Vault transaction aborted."));
      });
      try {
        const result = await work(handle);
        await settled;
        return result;
      } catch (error) {
        try {
          tx.abort();
        } catch {}
        throw error;
      }
    },
  };
}
let shared: ContentStore | undefined;
/** The app-wide vault, created lazily on first use. */
export function vault(options?: { hash?: Hasher }): ContentStore {
  if (!shared) shared = createContentStore(indexedDbVaultBackend(), options);
  return shared;
}
export function resetVaultForTests() {
  shared = undefined;
}
/**
 * Hash off the main thread. The caller reads each blob once and posts those
 * bytes; the worker never re-reads the blob from storage.
 */
export function workerHasher(): Hasher {
  let worker: Worker | undefined,
    serial = 0;
  const pending = new Map<
    number,
    { resolve: (digest: Digest) => void; reject: (error: unknown) => void }
  >();
  const fail = (error: unknown) => {
    for (const entry of pending.values()) entry.reject(error);
    pending.clear();
  };
  const start = () => {
    if (worker) return worker;
    if (typeof Worker === "undefined")
      throw new Error("This device cannot run the hashing worker.");
    worker = new Worker(new URL("./hashWorker.ts", import.meta.url), {
      type: "module",
    });
    worker.onmessage = (
      event: MessageEvent<{ id: number; digest?: Digest; error?: string }>,
    ) => {
      const entry = pending.get(event.data.id);
      if (!entry) return;
      pending.delete(event.data.id);
      if (event.data.digest) entry.resolve(event.data.digest);
      else entry.reject(new Error(event.data.error || "Hashing failed."));
    };
    worker.onerror = () => {
      worker = undefined;
      fail(new Error("The hashing worker stopped."));
    };
    return worker;
  };
  return (bytes) =>
    new Promise<Digest>((resolve, reject) => {
      let active: Worker;
      try {
        active = start();
      } catch (error) {
        reject(error);
        return;
      }
      const id = ++serial;
      pending.set(id, { resolve, reject });
      active.postMessage({ id, bytes });
    });
}
