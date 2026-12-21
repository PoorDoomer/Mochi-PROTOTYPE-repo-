/**
 * OPFS primary offline blob tier with content-addressed deduplication.
 *
 * Stores blobs in the Origin Private File System under their SHA-256 digest so
 * repeated imports/downloads share physical bytes, while a small index maps
 * logical file ids -> digest/type/size/updatedAt. Falls back transparently to
 * IndexedDB (callers handle `false`/`undefined` results) on browsers without
 * writable OPFS.
 */

const ROOT = "mochi-files-v1";
const INDEX_FILE = "_index.json";
const MAX_INDEX_ENTRIES = 12000;
const MAX_STORE_BYTES = 2 * 1024 * 1024 * 1024;

interface StoredEntry {
  digest: string;
  type: string;
  size: number;
  updatedAt: number;
}

interface OpfsIndex {
  version: 1;
  entries: Record<string, StoredEntry>;
}

let supportsCache: boolean | undefined;

function digestHex(buffer: ArrayBuffer) {
  return crypto.subtle.digest("SHA-256", buffer).then((digest) =>
    Array.from(new Uint8Array(digest), (value) =>
      value.toString(16).padStart(2, "0"),
    ).join(""),
  );
}

export function opfsAvailable(): boolean {
  if (supportsCache !== undefined) return supportsCache;
  try {
    const navigatorOk =
      typeof navigator !== "undefined" &&
      !!navigator.storage &&
      typeof navigator.storage.getDirectory === "function" &&
      typeof crypto !== "undefined" &&
      !!crypto.subtle &&
      typeof FileSystemFileHandle !== "undefined" &&
      "createWritable" in FileSystemFileHandle.prototype;
    supportsCache = navigatorOk;
  } catch {
    supportsCache = false;
  }
  return supportsCache;
}

async function rootDirectory(create = true) {
  const storage = navigator.storage;
  if (typeof storage.getDirectory !== "function") return null;
  const root = await storage.getDirectory();
  return root.getDirectoryHandle(ROOT, { create });
}

async function readIndex(dir: FileSystemDirectoryHandle): Promise<OpfsIndex> {
  try {
    const handle = await dir.getFileHandle(INDEX_FILE);
    const file = await handle.getFile();
    const parsed = JSON.parse(await file.text()) as OpfsIndex;
    if (parsed && parsed.version === 1 && parsed.entries && typeof parsed.entries === "object") {
      return parsed;
    }
  } catch {}
  return { version: 1, entries: {} };
}

async function writeIndex(dir: FileSystemDirectoryHandle, index: OpfsIndex) {
  const handle = await dir.getFileHandle(INDEX_FILE, { create: true });
  const writable = await handle.createWritable();
  await writable.write(JSON.stringify(index));
  await writable.close();
}

async function removeBlobIfUnused(
  dir: FileSystemDirectoryHandle,
  index: OpfsIndex,
  digest: string,
) {
  const stillUsed = Object.values(index.entries).some(
    (entry) => entry.digest === digest,
  );
  if (stillUsed) return;
  try {
    await dir.removeEntry(digest + ".bin");
  } catch {}
}

async function prune(dir: FileSystemDirectoryHandle, index: OpfsIndex) {
  const entries = Object.entries(index.entries);
  if (entries.length <= MAX_INDEX_ENTRIES) {
    const total = entries.reduce((sum, [, entry]) => sum + entry.size, 0);
    if (total <= MAX_STORE_BYTES) return;
  }
  entries.sort((a, b) => a[1].updatedAt - b[1].updatedAt);
  let total = entries.reduce((sum, [, entry]) => sum + entry.size, 0);
  let removed = false;
  for (const [id, entry] of entries) {
    if (
      Object.keys(index.entries).length <= MAX_INDEX_ENTRIES &&
      total <= MAX_STORE_BYTES
    )
      break;
    delete index.entries[id];
    total -= entry.size;
    removed = true;
    await removeBlobIfUnused(dir, index, entry.digest);
  }
  if (removed) await writeIndex(dir, index);
}

/** Batch-write blobs with digest deduplication. Returns false if OPFS unavailable. */
async function saveUnlocked(
  files: { id: string; blob: Blob }[],
): Promise<boolean> {
  if (!files.length) return true;
  if (!opfsAvailable()) return false;
  let dir: FileSystemDirectoryHandle | null = null;
  try {
    dir = await rootDirectory(true);
    if (!dir) return false;
    const index = await readIndex(dir);
    const now = Date.now();
    for (const file of files) {
      const buffer = await file.blob.arrayBuffer();
      const digest = await digestHex(buffer);
      const existingBlob = index.entries[file.id];
      const blobName = digest + ".bin";
      if (!existingBlob || existingBlob.digest !== digest) {
        let exists = false;
        try {
          await dir.getFileHandle(blobName);
          exists = true;
        } catch {}
        if (!exists) {
          const handle = await dir.getFileHandle(blobName, { create: true });
          const writable = await handle.createWritable();
          await writable.write(file.blob);
          await writable.close();
        }
      }
      index.entries[file.id] = {
        digest,
        type: file.blob.type || "",
        size: file.blob.size,
        updatedAt: now,
      };
      const previous = existingBlob?.digest;
      if (previous && previous !== digest)
        await removeBlobIfUnused(dir, index, previous);
    }
    await writeIndex(dir, index);
    await prune(dir, index);
    return true;
  } catch {
    return false;
  }
}

/** Read blobs by logical id. Missing ids return undefined entries. */
async function readUnlocked(
  ids: string[],
): Promise<Array<Blob | undefined> | false> {
  if (!opfsAvailable()) return false;
  try {
    const dir = await rootDirectory(false);
    if (!dir) return false;
    const index = await readIndex(dir);
    return Promise.all(
      ids.map(async (id) => {
        const entry = index.entries[id];
        if (!entry) return undefined;
        try {
          const handle = await dir.getFileHandle(entry.digest + ".bin");
          const file = await handle.getFile();
          return file.slice(0, file.size, entry.type);
        } catch {
          return undefined;
        }
      }),
    );
  } catch {
    return false;
  }
}

async function removeUnlocked(id: string): Promise<boolean> {
  if (!opfsAvailable()) return false;
  try {
    const dir = await rootDirectory(false);
    if (!dir) return false;
    const index = await readIndex(dir);
    const entry = index.entries[id];
    if (!entry) return true;
    delete index.entries[id];
    await removeBlobIfUnused(dir, index, entry.digest);
    await writeIndex(dir, index);
    return true;
  } catch {
    return false;
  }
}

async function removePrefixUnlocked(prefix: string): Promise<boolean> {
  if (!opfsAvailable()) return false;
  try {
    const dir = await rootDirectory(false);
    if (!dir) return false;
    const index = await readIndex(dir);
    const removed = Object.keys(index.entries).filter((key) =>
      key.startsWith(prefix),
    );
    if (!removed.length) return true;
    const digests = removed.map((key) => index.entries[key].digest);
    for (const key of removed) delete index.entries[key];
    await writeIndex(dir, index);
    const live = new Set(
      Object.values(index.entries).map((entry) => entry.digest),
    );
    for (const digest of new Set(digests)) {
      if (live.has(digest)) continue;
      try {
        await dir.removeEntry(digest + ".bin");
      } catch {}
    }
    return true;
  } catch {
    return false;
  }
}

async function keysUnlocked(prefix = ""): Promise<string[] | false> {
  if (!opfsAvailable()) return false;
  try {
    const dir = await rootDirectory(false);
    if (!dir) return false;
    const index = await readIndex(dir);
    return Object.keys(index.entries).filter(
      (key) => !prefix || key.startsWith(prefix),
    );
  } catch {
    return false;
  }
}

async function statsUnlocked(): Promise<
  | { entries: number; uniqueBlobs: number; logicalBytes: number; physicalBytes: number; savedBytes: number }
  | false
> {
  if (!opfsAvailable()) return false;
  try {
    const dir = await rootDirectory(false);
    if (!dir) return false;
    const index = await readIndex(dir);
    const entries = Object.values(index.entries);
    const unique = new Map<string, number>();
    let logicalBytes = 0;
    for (const entry of entries) {
      logicalBytes += entry.size;
      unique.set(entry.digest, entry.size);
    }
    const physicalBytes = [...unique.values()].reduce((a, b) => a + b, 0);
    return {
      entries: entries.length,
      uniqueBlobs: unique.size,
      logicalBytes,
      physicalBytes,
      savedBytes: Math.max(0, logicalBytes - physicalBytes),
    };
  } catch {
    return false;
  }
}

async function clearUnlocked(): Promise<boolean> {
  if (!opfsAvailable()) return false;
  try {
    const dir = await rootDirectory(false);
    if (!dir) return true;
    const index = await readIndex(dir);
    const digests = new Set(Object.values(index.entries).map((e) => e.digest));
    await writeIndex(dir, { version: 1, entries: {} });
    for (const digest of digests) {
      try {
        await dir.removeEntry(digest + ".bin");
      } catch {}
    }
    return true;
  } catch {
    return false;
  }
}

// OPFS has no transactions; serialize index read-modify-write operations so
// concurrent page downloads (two-at-a-time) cannot clobber each other's keys.
let operationTail: Promise<unknown> = Promise.resolve();
function serialized<T>(task: () => Promise<T>): Promise<T> {
  const next = operationTail.then(task, task);
  operationTail = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

export function opfsSave(files: { id: string; blob: Blob }[]) {
  return serialized(() => saveUnlocked(files));
}
export function opfsRead(ids: string[]) {
  return serialized(() => readUnlocked(ids));
}
export function opfsRemove(id: string) {
  return serialized(() => removeUnlocked(id));
}
export function opfsRemovePrefix(prefix: string) {
  return serialized(() => removePrefixUnlocked(prefix));
}
export function opfsKeys(prefix = "") {
  return serialized(() => keysUnlocked(prefix));
}
export function opfsStats() {
  return serialized(() => statsUnlocked());
}
export function opfsClear() {
  return serialized(() => clearUnlocked());
}

/** Store an entire offline chapter as one `.mochipack` blob in OPFS. */
export function opfsSaveChapterPack(
  id: string,
  pack: Uint8Array | ArrayBuffer,
) {
  const source = pack instanceof Uint8Array ? pack : new Uint8Array(pack);
  const copy = new ArrayBuffer(source.byteLength);
  new Uint8Array(copy).set(source);
  return opfsSave([
    {
      id: "pack:" + id,
      blob: new Blob([copy], { type: "application/x-mochi-pack" }),
    },
  ]);
}

/** Read a `.mochipack` blob via a single OPFS handle open + arrayBuffer. */
export async function opfsReadChapterPack(id: string) {
  const result = await opfsRead(["pack:" + id]);
  if (!Array.isArray(result) || !result[0]) return null;
  return new Uint8Array(await result[0].arrayBuffer());
}
