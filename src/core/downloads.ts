import { useSyncExternalStore } from "react";
import { database, saveFile, storedBlob } from "./storage";
import {
  mangaApi,
  downloadChapter,
  readerImageQuality,
  type MangaPage,
  type Chapter,
} from "../providers/manga";
import type { Media } from "./types";
import { isPdfMedia, warmPdfRuntime } from "./reader/pdf-preload";
export interface DownloadTask {
  id: string;
  media: Media;
  source?: string;
  chapter?: string;
  chapterInfo?: Chapter;
  status: "queued" | "running" | "paused" | "failed" | "complete";
  done: number;
  total: number;
  error?: string;
  createdAt: string;
}
let tasks: DownloadTask[] = [];
try {
  tasks = JSON.parse(localStorage.getItem("mochi.downloads") || "[]")
    .filter((t: DownloadTask) => t?.id && t.media)
    .slice(0, 1000)
    .map((t: DownloadTask) => ({
      ...t,
      status: t.status === "running" ? "queued" : t.status,
    }));
} catch {}
const listeners = new Set<() => void>();
let controller: AbortController | undefined,
  busy = false,
  suspended = false,
  current = "";
function emit() {
  try {
    localStorage.setItem("mochi.downloads", JSON.stringify(tasks));
  } catch {
    window.dispatchEvent(
      new CustomEvent("mochi:storage-error", {
        detail:
          "The download queue could not be saved. Free device storage before reloading.",
      }),
    );
  }
  listeners.forEach((f) => f());
}
function patch(id: string, p: Partial<DownloadTask>) {
  tasks = tasks.map((t) => (t.id === id ? { ...t, ...p } : t));
  emit();
}
export function enqueue(media: Media, source?: string, chapter?: string) {
  const id = chapter ? source + ":" + chapter : media.id;
  enqueueMany([{ media, source, chapter }]);
  return id;
}
export function enqueueMany(
  batch: { media: Media; source?: string; chapter?: string; chapterInfo?: Chapter }[],
) {
  const next = new Map(tasks.map((t) => [t.id, t]));
  let changed = false;
  if (batch.some(({ media }) => isPdfMedia(media))) void warmPdfRuntime();
  for (const { media, source, chapter, chapterInfo } of batch) {
    const id = chapter ? source + ":" + chapter : media.id,
      old = next.get(id);
    if (old && old.status !== "failed" && old.status !== "paused") continue;
    if (!old && next.size >= 1000)
      throw Error(
        "Download queue limit: 1,000 tasks. Remove finished tasks before adding more.",
      );
    next.set(id, {
      id,
      media,
      source,
      chapter,
      ...(chapterInfo ? { chapterInfo } : {}),
      status: "queued",
      done: 0,
      total: 0,
      createdAt: new Date().toISOString(),
    });
    changed = true;
  }
  if (changed) {
    tasks = [...next.values()];
    emit();
  }
  void pump();
}
/** Record a directly saved chapter so Downloads checks and offline repair cover it. */
export function recordChapterDownload(
  media: Media,
  source: string,
  chapter: string,
  pages: MangaPage[] | number,
) {
  const count = typeof pages === "number" ? pages : pages.length;
  const id = source + ":" + chapter;
  const previous = tasks.find((t) => t.id === id);
  const task: DownloadTask = {
    id,
    media,
    source,
    chapter,
    status: "complete",
    done: count,
    total: count,
    createdAt: previous?.createdAt || new Date().toISOString(),
  };
  tasks = previous
    ? tasks.map((t) => (t.id === id ? task : t))
    : [...tasks, task].slice(-1000);
  emit();
}
export function cancelMediaDownloads(mediaId: string) {
  if (tasks.some((t) => t.id === current && t.media.id === mediaId))
    controller?.abort();
  tasks = tasks.filter((t) => t.media.id !== mediaId);
  emit();
}
export function changeTask(id: string, action: "pause" | "resume" | "remove") {
  if (current === id) controller?.abort();
  tasks =
    action === "remove"
      ? tasks.filter((t) => t.id !== id)
      : tasks.map((t) =>
          t.id === id
            ? {
                ...t,
                status: action === "pause" ? "paused" : "queued",
                error: undefined,
              }
            : t,
        );
  emit();
  if (action === "resume") void pump();
}
export async function boundedBlob(
  response: Response,
  signal?: AbortSignal,
  progress?: (n: number, total: number) => void,
) {
  if (!response.ok) throw Error("Download returned " + response.status);
  const max = 100 * 1024 * 1024,
    total =
      response.headers.get("content-encoding") &&
      response.headers.get("content-encoding") !== "identity"
        ? 0
        : Number(response.headers.get("content-length") || 0);
  if (total > max) {
    await response.body?.cancel();
    throw Error("Download exceeds 100 MB.");
  }
  const reader = response.body?.getReader();
  if (!reader) throw Error("The download was empty.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  const cancel = () => {
    void reader.cancel().catch(() => {});
  };
  signal?.addEventListener("abort", cancel, { once: true });
  try {
    while (true) {
      signal?.throwIfAborted();
      const { value, done } = await reader.read();
      signal?.throwIfAborted();
      if (done) break;
      size += value.length;
      if (size > max) throw Error("Download exceeds 100 MB.");
      chunks.push(value);
      progress?.(size, total);
    }
    if (!size) throw Error("The download was empty.");
    if (total && size !== total)
      throw Error("Download was interrupted. Retry to finish it.");
    return new Blob(chunks as BlobPart[], {
      type: response.headers.get("content-type") || "",
    });
  } finally {
    signal?.removeEventListener("abort", cancel);
    await reader.cancel().catch(() => {});
  }
}
async function pump() {
  if (busy || suspended || !navigator.onLine) return;
  const task = tasks.find((t) => t.status === "queued");
  if (!task) return;
  busy = true;
  current = task.id;
  controller = new AbortController();
  const signal = controller.signal;
  let lastProgress = -Infinity;
  const progress = (done: number, total: number) => {
    const now = performance.now();
    if (now - lastProgress < 250 && (!total || done < total)) return;
    lastProgress = now;
    patch(task.id, { done, total });
  };
  patch(task.id, { status: "running" });
  try {
    if (task.source && task.chapter) {
      const quality = readerImageQuality();
      const d = await mangaApi<{ pages: MangaPage[] }>(
        task.source,
        "pages",
        { id: task.chapter, quality },
        signal,
      );
      patch(task.id, { total: d.pages.length });
      await downloadChapter(
        task.source,
        task.chapter,
        d.pages,
        task.media.title,
        (n) => progress(n, d.pages.length),
        signal,
        task.media.id,
        task.media.sourceId,
        quality,
        task.chapterInfo,
      );
    } else {
      if (!task.media.textUrl)
        throw Error("This edition has no downloadable file.");
      const response = await fetch(task.media.textUrl, { signal });
      const blob = await boundedBlob(response, signal, progress);
      signal.throwIfAborted();
      await saveFile(task.media.id, blob);
      signal.throwIfAborted();
      if (isPdfMedia(task.media)) await warmPdfRuntime();
      patch(task.id, { done: blob.size, total: blob.size });
    }
    signal.throwIfAborted();
    patch(task.id, { status: "complete" });
    window.dispatchEvent(
      new CustomEvent("mochi:downloaded", { detail: task.media.id }),
    );
  } catch (e) {
    if (!signal.aborted)
      patch(task.id, { status: "failed", error: (e as Error).message });
  } finally {
    busy = false;
    current = "";
    controller = undefined;
    void pump();
  }
}
// A committed page leave is an interruption, not a source failure. Keep the
// active task queued, stop the pump, and resume only if this document returns.
window.addEventListener("pagehide", () => {
  suspended = true;
  controller?.abort();
  const task = tasks.find((t) => t.id === current);
  if (task?.status === "running")
    patch(task.id, { status: "queued", error: undefined });
});
window.addEventListener("pageshow", () => {
  suspended = false;
  void pump();
});
window.addEventListener("online", () => void pump());
window.addEventListener("offline", () => {
  if (current) {
    const id = current;
    controller?.abort();
    patch(id, { status: "queued" });
  }
});
export const useDownloads = () =>
  useSyncExternalStore(
    (f) => {
      listeners.add(f);
      return () => {
        listeners.delete(f);
      };
    },
    () => tasks,
  );
export const startDownloads = () => void pump();
export async function fileInventory() {
  const db = await database();
  return new Promise<{ id: string; blob: Blob }[]>((resolve, reject) => {
    const t = db.transaction("files"),
      r = t.objectStore("files").openCursor(),
      items: { id: string; blob: Blob }[] = [];
    r.onsuccess = () => {
      const c = r.result;
      if (c) {
        try {
          const blob = storedBlob(c.value);
          if (blob) items.push({ id: String(c.key), blob });
        } catch (error) {
          reject(error);
          return;
        }
        c.continue();
      } else resolve(items);
    };
    r.onerror = () => reject(r.error);
  });
}
