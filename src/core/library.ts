import type { Entry } from "./types";
import type { Workspace } from "./workspace";

/** Remove one title from the visible library list. */
export function dropEntry(entries: Entry[], id: string): Entry[] {
  return entries.filter((e) => e.media.id !== id);
}

/** Record a sync tombstone so a stale copy cannot resurrect a removed title. */
export function tombstone(
  workspace: Workspace,
  id: string,
  at = new Date().toISOString(),
): Workspace {
  return { ...workspace, deleted: { ...workspace.deleted, [id]: at } };
}

export function removalPrompt(titles: string[]): string {
  if (!titles.length) return "";
  return titles.length === 1
    ? "Remove “" + titles[0] + "” and its local file from this device?"
    : "Remove " + titles.length + " titles and their local files from this device?";
}

export interface RemovalPlan {
  id: string;
  /** Stop any queued download for this title (never throws). */
  cancel?: () => void;
  removeFile?: () => Promise<unknown>;
  removeDownloads?: () => Promise<unknown>;
  /** Drop the entry from the library and tombstone it. */
  drop: () => void;
  onCleanupError?: (step: "file" | "downloads", error: unknown) => void;
}

/**
 * Removing a title must never depend on local-file cleanup. The entry leaves
 * the visible library and gains a sync tombstone first; IndexedDB/Vault file
 * deletion runs afterwards and a failure is reported instead of swallowed.
 */
export async function removeFromLibrary(
  plan: RemovalPlan,
): Promise<{ cleaned: boolean }> {
  try {
    plan.cancel?.();
  } catch {
    // Download cancellation is best-effort; removal still proceeds.
  }
  plan.drop();
  let cleaned = true;
  const steps: [("file" | "downloads"), (() => Promise<unknown>) | undefined][] =
    [
      ["file", plan.removeFile],
      ["downloads", plan.removeDownloads],
    ];
  for (const [step, run] of steps) {
    if (!run) continue;
    try {
      await run();
    } catch (error) {
      cleaned = false;
      plan.onCleanupError?.(step, error);
    }
  }
  return { cleaned };
}
