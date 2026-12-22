import type { Entry, Preferences, Addon } from "./types";
import { normalizeHistory, type HistoryItem } from "./history";
import { catalog } from "./catalog";
import { apiOrigin } from "./platform";
import { vault, vaultEnabled } from "./contentStore";
import {
  opfsAvailable,
  opfsKeys,
  opfsRead,
  opfsRemove,
  opfsRemovePrefix,
  opfsSave,
} from "./reader/opfs-store";
import bundled from "../providers/bundled.json";
import { TORRENTIO_ID } from "../providers/stremio";
const read = <T>(key: string, fallback: T): T => {
  try {
    return JSON.parse(localStorage.getItem(key) || "null") ?? fallback;
  } catch {
    return fallback;
  }
};
export const defaults: Preferences = {
  language: "en",
  theme: "sakura",
  density: "comfortable",
  layout: "grid",
  reducedMotion: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  hero: true,
  mascot: true,
  fontSize: 16,
  accent: "",
  roundness: 22,
  player: "mochi",
  cardSize: "medium",
  comicSpreads: false,
  homeOrder: ["continue", "picks", "community", "sources"],
  hiddenHome: [],
  mascotStyle: "cat",
  readingFont: "serif",
  readingSize: 19,
  readingLineHeight: 1.9,
  readingWidth: 780,
  videoVolume: 1,
  videoSpeed: 1,
  subtitleOffset: 0,
  videoQuality: "auto",
};
export const storage = {
  entries: () => read<Entry[]>("mochi.library", []),
  /** Device-local visit history. Never synced as credentials; bounded on read. */
  history: () => normalizeHistory(read<HistoryItem[]>("mochi.history", [])),
  prefs: () => ({
    ...defaults,
    ...read<Partial<Preferences>>("mochi.preferences", {}),
  }),
  addons: () => {
    const defaults = bundled.map((a) => ({
      ...a,
      endpoint:
        a.endpoint === "@mochi"
          ? apiOrigin() + "/addons/mochi/manifest.json"
          : a.endpoint,
    })) as Addon[];
    const saved = read<Addon[]>("mochi.addons", []);
    if (localStorage.getItem("mochi.bundled.v3")) return saved;
    // Existing users receive only the new addon. Never resurrect removed
    // older addons, overwrite a configured URL, or reset a disabled addon.
    const additions = localStorage.getItem("mochi.bundled.v2")
      ? defaults.filter((a) => a.id === TORRENTIO_ID)
      : defaults;
    const result = [
      ...saved,
      ...additions.filter((a) => !saved.some((s) => s.id === a.id)),
    ];
    try {
      localStorage.setItem("mochi.addons", JSON.stringify(result));
      localStorage.setItem("mochi.bundled.v2", "1");
      localStorage.setItem("mochi.bundled.v3", "1");
    } catch {}
    return result;
  },
  save: (key: string, value: unknown) => {
    try {
      localStorage.setItem("mochi." + key, JSON.stringify(value));
    } catch {
      throw new Error(
        "Browser storage is full or unavailable. Export your library and free some space.",
      );
    }
  },
};
export const starterEntries = () =>
  [0, 2, 4, 8].map((i, index) => ({
    media: catalog[i],
    progress: [7, 120, 4, 15][index],
    shelf: "In progress" as const,
    favorite: false,
    addedAt: new Date().toISOString(),
  }));
let connection: Promise<IDBDatabase> | undefined;
export function database(): Promise<IDBDatabase> {
  if (connection) return connection;
  connection = new Promise((resolve, reject) => {
    const request = indexedDB.open("mochi-files", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("files");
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
}
let binaryRecords = false;
export function storedBlob(value: unknown): Blob | undefined {
  if (value === undefined || value instanceof Blob) return value;
  const record = value as {
    format?: string;
    bytes?: ArrayBuffer;
    type?: string;
  };
  if (
    record?.format === "mochi-binary-v1" &&
    record.bytes instanceof ArrayBuffer &&
    typeof record.type === "string"
  )
    return new Blob([record.bytes], { type: record.type });
  throw new Error(
    "This stored file is unreadable. Restore a backup or import it again.",
  );
}
export async function saveFiles(files: { id: string; blob: Blob }[]) {
  if (!files.length) return;
  // Opt-in content-addressed vault: identical blobs share bytes. Without the
  // flag the original per-file store below runs unchanged.
  if (vaultEnabled()) {
    const store = vault();
    for (const file of files) await store.put(file.id, file.blob);
    return;
  }
  // Primary offline tier: OPFS content-addressed blobs (deduplicated and
  // random-access) with IndexedDB as the transparent fallback. Remove any
  // legacy IndexedDB copy for the same id so an old blob can never shadow the
  // freshly saved OPFS bytes.
  if (opfsAvailable() && (await opfsSave(files))) {
    await deleteLegacyFiles(files.map((file) => file.id));
    return;
  }
  const db = await database();
  const write = (records: { id: string; value: unknown }[]) =>
    new Promise<void>((resolve, reject) => {
      const tx = db.transaction("files", "readwrite");
      tx.oncomplete = () => resolve();
      // Request errors bubble before WebKit assigns transaction.error.
      // Wait for the abort outcome instead of rejecting with a null error.
      tx.onerror = () => {};
      tx.onabort = () => reject(tx.error);
      try {
        for (const record of records)
          tx.objectStore("files").put(record.value, record.id);
      } catch (error) {
        tx.abort();
        reject(error);
      }
    });
  if (!binaryRecords) {
    try {
      await write(files.map(({ id, blob }) => ({ id, value: blob })));
      return;
    } catch (error) {
      // Some WebKit data stores reject Blob/File persistence. Retry the same
      // atomic write as bytes; other failures (including quota) still surface.
      if (
        !(error instanceof DOMException) ||
        !["UnknownError", "DataCloneError"].includes(error.name)
      )
        throw error;
      binaryRecords = true;
    }
  }
  const records = [];
  for (const file of files)
    records.push({
      id: file.id,
      value: {
        format: "mochi-binary-v1",
        bytes: await file.blob.arrayBuffer(),
        type: file.blob.type,
      },
    });
  await write(records);
}
export async function saveFile(id: string, file: Blob) {
  await saveFiles([{ id, blob: file }]);
}
async function deleteLegacyFiles(ids: string[]) {
  if (!ids.length) return;
  try {
    const db = await database();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("files", "readwrite");
      tx.oncomplete = () => resolve();
      tx.onerror = () => {};
      tx.onabort = () => reject(tx.error);
      try {
        for (const id of ids) tx.objectStore("files").delete(id);
      } catch (error) {
        tx.abort();
        reject(error);
      }
    });
  } catch {}
}
// Issue every read before yielding. One readonly transaction gives a consistent
// snapshot and avoids opening hundreds of IndexedDB transactions per chapter.
async function readLegacyFiles(
  ids: string[],
): Promise<Array<Blob | undefined>> {
  const db = await database();
  return new Promise<Array<Blob | undefined>>((resolve, reject) => {
    const tx = db.transaction("files");
    const store = tx.objectStore("files");
    const requests = ids.map((id) => store.get(id));
    tx.onabort = () => reject(tx.error || Error("File read interrupted."));
    tx.oncomplete = () => {
      try {
        resolve(requests.map((request) => storedBlob(request.result)));
      } catch (error) {
        reject(error);
      }
    };
  });
}
export async function getFiles(
  ids: string[],
): Promise<Array<Blob | undefined>> {
  if (!ids.length) return [];
  // OPFS is the primary tier. Only fall back to IndexedDB for ids that are
  // missing there (e.g. blobs saved before OPFS existed).
  const opfs = opfsAvailable() ? await opfsRead(ids) : false;
  const legacy =
    opfs && ids.every((_, index) => opfs[index])
      ? []
      : await readLegacyFiles(ids);
  if (!vaultEnabled() && !opfsAvailable()) return legacy;
  const store = vaultEnabled() ? vault() : null;
  const results = [];
  for (let index = 0; index < ids.length; index++) {
    let found = opfs ? opfs[index] : undefined;
    if (!found) found = legacy[index];
    if (!found && store) {
      try {
        found = await store.get(ids[index]);
      } catch {
        found = undefined;
      }
    }
    results.push(found);
  }
  return results;
}
export async function getFile(id: string) {
  return (await getFiles([id]))[0];
}
export async function removeFile(id: string) {
  if (opfsAvailable()) {
    try {
      await opfsRemove(id);
    } catch {}
  }
  if (vaultEnabled()) {
    try {
      await vault().remove(id);
    } catch {}
  }
  const db = await database();
  const tx = db.transaction("files", "readwrite");
  tx.objectStore("files").delete(id);
  await new Promise<void>((r, j) => {
    tx.oncomplete = () => r();
    tx.onerror = tx.onabort = () => j(tx.error);
  });
}
export async function removeFilesWithPrefix(prefix: string) {
  if (opfsAvailable()) {
    try {
      await opfsRemovePrefix(prefix);
    } catch {}
  }
  if (vaultEnabled()) {
    const store = vault();
    for (const key of await store.keys())
      if (key.startsWith(prefix)) await store.remove(key);
  }
  const db = await database();
  const tx = db.transaction("files", "readwrite");
  const cursor = tx
    .objectStore("files")
    .openCursor(IDBKeyRange.bound(prefix, prefix + "\uffff"));
  cursor.onsuccess = () => {
    const item = cursor.result;
    if (item) {
      item.delete();
      item.continue();
    }
  };
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}
export async function fileKeys(prefix = "") {
  const db = await database();
  const tx = db.transaction("files");
  const range = prefix
    ? IDBKeyRange.bound(prefix, prefix + "\uffff")
    : undefined;
  const r = tx.objectStore("files").getAllKeys(range);
  const legacy = await new Promise<IDBValidKey[]>((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  if (!vaultEnabled() && !opfsAvailable()) return legacy;
  const combined = new Set<string>(
    legacy.map((key) => String(key)).filter((key) => !prefix || key.startsWith(prefix)),
  );
  if (opfsAvailable()) {
    const opfs = await opfsKeys(prefix);
    if (opfs) for (const key of opfs) combined.add(key);
  }
  if (vaultEnabled()) {
    const stored = await vault().keys();
    for (const key of stored)
      if (!prefix || key.startsWith(prefix)) combined.add(key);
  }
  return [...combined];
}
export async function removeAssociatedDownloads(mediaId: string) {
  const keys = await fileKeys();
  for (const key of keys) {
    if (typeof key !== "string" || !/:download(?::pending)?$/.test(key))
      continue;
    const file = await getFile(key);
    if (!file) continue;
    let data;
    try {
      data = JSON.parse(await file.text());
    } catch {
      continue;
    }
    if (data.mediaId === mediaId)
      await removeFilesWithPrefix(key.replace(/:pending$/, ""));
  }
}
export async function downloadMedia(entry: Entry) {
  if (!entry.media.textUrl)
    throw new Error(
      "This source doesn’t offer a downloadable file. Import a DRM-free file to read offline.",
    );
  const r = await fetch(entry.media.textUrl);
  if (!r.ok) throw new Error("The source could not provide this download.");
  const blob = await r.blob();
  if (blob.size > 100 * 1024 * 1024)
    throw new Error("This download is over the 100 MB web limit.");
  await saveFile(entry.media.id, blob);
  return blob.size;
}
export function canonicalId(kind: string, id: string) {
  if (id.startsWith("tt")) return "imdb:" + id;
  if (kind === "anime" || kind === "manga") return "mal:" + id;
  if (id.startsWith("10.")) return "doi:" + id.toLowerCase();
  return id;
}
