// Frozen benchmark-only reference from 042e10437fa1680a3df09567f3c2572fb54a7bcd.
// Never imported by the application; retained so source-ZIP users can reproduce comparisons.
import { useSyncExternalStore } from "react";
import { database, saveFile } from "./storage";
import { mangaApi, downloadChapter, type MangaPage } from "../providers/manga";
import type { Media } from "./types";
export interface DownloadTask {
  id: string;
  media: Media;
  source?: string;
  chapter?: string;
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
    .map((t: DownloadTask) => ({
      ...t,
      status: t.status === "running" ? "queued" : t.status,
    }));
} catch {}
const listeners = new Set<() => void>();
let controller: AbortController | undefined,
  busy = false,
  current = "";
function emit() {
  try {
    localStorage.setItem("mochi.downloads", JSON.stringify(tasks));
  } catch {}
  listeners.forEach((f) => f());
}
function patch(id: string, p: Partial<DownloadTask>) {
  tasks = tasks.map((t) => (t.id === id ? { ...t, ...p } : t));
  emit();
}
export function enqueue(media: Media, source?: string, chapter?: string) {
  const id = chapter ? source + ":" + chapter : media.id;
  if (
    !tasks.some(
      (t) => t.id === id && t.status !== "failed" && t.status !== "paused",
    )
  ) {
    tasks = [
      ...tasks.filter((t) => t.id !== id),
      {
        id,
        media,
        source,
        chapter,
        status: "queued",
        done: 0,
        total: 0,
        createdAt: new Date().toISOString(),
      },
    ];
    emit();
  }
  void pump();
  return id;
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
    total = Number(response.headers.get("content-length") || 0);
  if (total > max) throw Error("Download exceeds 100 MB.");
  const reader = response.body?.getReader();
  if (!reader) return new Blob();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      signal?.throwIfAborted();
      const { value, done } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > max) throw Error("Download exceeds 100 MB.");
      chunks.push(value);
      progress?.(size, total);
    }
    if (total && size !== total)
      throw Error("Download was interrupted. Retry to finish it.");
    return new Blob(chunks as BlobPart[], {
      type: response.headers.get("content-type") || "",
    });
  } finally {
    await reader.cancel().catch(() => {});
  }
}
async function pump() {
  if (busy || !navigator.onLine) return;
  const task = tasks.find((t) => t.status === "queued");
  if (!task) return;
  busy = true;
  current = task.id;
  controller = new AbortController();
  const signal = controller.signal;
  patch(task.id, { status: "running" });
  try {
    if (task.source && task.chapter) {
      const d = await mangaApi<{ pages: MangaPage[] }>(
        task.source,
        "pages",
        { id: task.chapter, quality: "saver" },
        signal,
      );
      patch(task.id, { total: d.pages.length });
      await downloadChapter(
        task.source,
        task.chapter,
        d.pages,
        task.media.title,
        (n) => patch(task.id, { done: n }),
        signal,
        task.media.id,
      );
    } else {
      if (!task.media.textUrl)
        throw Error("This edition has no downloadable file.");
      const response = await fetch(task.media.textUrl, { signal });
      const blob = await boundedBlob(response, signal, (done, total) =>
        patch(task.id, { done, total }),
      );
      await saveFile(task.media.id, blob);
    }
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
        items.push({ id: String(c.key), blob: c.value });
        c.continue();
      } else resolve(items);
    };
    r.onerror = () => reject(r.error);
  });
}
