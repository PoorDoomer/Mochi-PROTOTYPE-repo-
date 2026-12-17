import type { Entry } from "../src/core/types.ts";
import type { Snapshot } from "./workspace.ts";

const stamp = (e: {
  updatedAt?: string;
  addedAt?: string;
  createdAt?: string;
}) => e.updatedAt || e.addedAt || e.createdAt || "";
const value = (record: Record<string, string>, id: string) =>
  Object.hasOwn(record, id) ? record[id] : "";
const positionsDiffer = (a: Entry, b: Entry) =>
  a.progress !== b.progress ||
  a.shelf !== b.shelf ||
  JSON.stringify([a.position, a.reader, a.videoPositions]) !==
    JSON.stringify([b.position, b.reader, b.videoPositions]);

function union<T>(
  remote: T[],
  local: T[],
  id: (x: T) => string,
  newer: (a: T, b: T) => boolean,
) {
  const map = new Map(remote.map((x) => [id(x), x]));
  for (const x of local) {
    const old = map.get(id(x));
    if (!old || newer(x, old)) map.set(id(x), x);
  }
  return [...map.values()];
}

/** O(n + m) lookup work; only bounded reading history is sorted. No input mutation. */
export function mergeSnapshots(
  local: Snapshot,
  remote: Snapshot,
  prefer: "local" | "remote" = "local",
): Snapshot {
  const tombstones = new Map(Object.entries(remote.workspace.deleted));
  for (const [id, date] of Object.entries(local.workspace.deleted))
    if (date >= (tombstones.get(id) || "")) tombstones.set(id, date);
  const deleted = Object.fromEntries(tombstones);
  const localById = new Map(local.entries.map((e) => [e.media.id, e]));
  const remoteById = new Map(remote.entries.map((e) => [e.media.id, e]));
  const entries = union(
    remote.entries,
    local.entries,
    (e) => e.media.id,
    (a, b) => stamp(a) > stamp(b),
  )
    .filter(
      (e) =>
        !value(deleted, e.media.id) || stamp(e) > value(deleted, e.media.id),
    )
    .map((entry) => {
      const l = localById.get(entry.media.id),
        r = remoteById.get(entry.media.id);
      if (!l || !r || !positionsDiffer(l, r)) return { ...entry };
      const chosen = prefer === "local" ? l : r;
      return {
        ...entry,
        position: chosen.position,
        reader: chosen.reader,
        videoPositions: Object.fromEntries(
          Object.entries({
            ...(prefer === "local" ? r.videoPositions : l.videoPositions),
            ...chosen.videoPositions,
          }).slice(-200),
        ),
        progress: chosen.progress,
        shelf: chosen.shelf,
      };
    });
  return {
    ...local,
    entries,
    exportedAt: new Date().toISOString(),
    workspace: {
      ...remote.workspace,
      ...local.workspace,
      deleted,
      collections: [
        ...new Set([
          ...remote.workspace.collections,
          ...local.workspace.collections,
        ]),
      ],
      annotations: union(
        remote.workspace.annotations,
        local.workspace.annotations,
        (a) => a.id,
        (a, b) => stamp(a) > stamp(b),
      ).filter(
        (a) =>
          !value(deleted, "annotation:" + a.id) ||
          stamp(a) > value(deleted, "annotation:" + a.id),
      ),
      // A session ID has one originating device. Its counter only grows; timestamps
      // cannot choose between two observations with the same startedAt.
      history: union(
        remote.workspace.history,
        local.workspace.history,
        (h) => h.id,
        (a, b) => a.seconds > b.seconds,
      )
        .sort(
          (a, b) =>
            a.startedAt.localeCompare(b.startedAt) || a.id.localeCompare(b.id),
        )
        .slice(-2000),
      editionLinks: {
        ...remote.workspace.editionLinks,
        ...local.workspace.editionLinks,
      },
    },
  };
}

export function reviewSnapshots(local: Snapshot, remote: Snapshot) {
  const localIds = new Map(local.entries.map((e) => [e.media.id, e]));
  const merged = mergeSnapshots(local, remote);
  const mergedIds = new Set(merged.entries.map((e) => e.media.id));
  const conflicts = remote.entries.filter((e) => {
    const other = localIds.get(e.media.id);
    return other && mergedIds.has(e.media.id) && positionsDiffer(other, e);
  });
  return {
    added: merged.entries.filter((e) => !localIds.has(e.media.id)).length,
    removed: local.entries.filter((e) => !mergedIds.has(e.media.id)).length,
    positionConflicts: conflicts.length,
    titles: conflicts.slice(0, 20).map((e) => e.media.title),
  };
}
