import { portableSnapshot, restoreAddons } from "../../shared/portable";
import { useRef, useState } from "react";
import { useApp } from "../core/Store";
import {
  exportJson,
  downloadBlob,
  validateSnapshot,
  type Snapshot,
} from "../core/workspace";
import { fileInventory } from "../core/downloads";
import { saveFiles, getFile } from "../core/storage";
import { apiOrigin } from "../core/platform";
const METADATA_LIMIT = 10 * 1024 * 1024;
import { mergeSnapshots, reviewSnapshots } from "../../shared/merge.ts";
export { mergeSnapshots } from "../../shared/merge.ts";
const countLabel = (count: number, noun: string) =>
  `${count} ${noun}${count === 1 ? "" : "s"}`;
export function WorkspaceTools() {
  const app = useApp(),
    file = useRef<HTMLInputElement>(null),
    [include, setInclude] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [pending, setPending] = useState<{
      snapshot: Snapshot;
      files: { id: string; blob: Blob }[];
    } | null>(null),
    [remote, setRemote] = useState<{
      version: number;
      snapshot: Snapshot;
    } | null>(null),
    [syncing, setSyncing] = useState(false),
    [automatic, setAutomatic] = useState(
      () => localStorage.getItem("mochi.sync.auto") === "true",
    );
  const snapshot = (): Snapshot =>
    portableSnapshot({
      schemaVersion: 2,
      entries: app.entries,
      preferences: app.prefs,
      addons: app.addons,
      workspace: app.workspace,
      exportedAt: new Date().toISOString(),
    });
  const review = remote ? reviewSnapshots(snapshot(), remote.snapshot) : null;
  const apply = async (s: Snapshot) => {
    const inventory = await fileInventory(),
      ids = new Set(inventory.map((f) => f.id));
    for (const f of inventory.filter((f) => f.id.endsWith(":download"))) {
      try {
        const m = JSON.parse(await f.blob.text());
        if (m.mediaId) ids.add(m.mediaId);
      } catch {}
    }
    const entries = s.entries.map((e) => ({
      ...e,
      offline: ids.has(e.media.id),
    }));
    app.replaceLibrary(entries);
    app.setPrefs(s.preferences);
    app.setAddons(restoreAddons(s.addons, app.addons));
    app.setWorkspace({
      ...s.workspace,
      mangaAddons: app.workspace.mangaAddons,
    });
  };
  async function backup() {
    setBusy(true);
    setError("");
    try {
      const s = snapshot();
      if (
        new TextEncoder().encode(JSON.stringify(s)).byteLength > METADATA_LIMIT
      )
        throw Error("Workspace metadata exceeds the 10 MB backup limit.");
      if (!include) {
        exportJson(s, "mochi-backup-v2.json");
        return;
      }
      const inventory = await fileInventory();
      if (
        inventory.reduce((n, f) => n + f.blob.size, 0) > 200 * 1024 * 1024 ||
        inventory.length > 3000
      )
        throw Error(
          "File backup limit: 200 MB / 3,000 files. Export metadata and keep larger originals separately.",
        );
      const data: Record<string, Uint8Array> = {
        "workspace.json": new TextEncoder().encode(JSON.stringify(s)),
      };
      const index = [];
      for (let i = 0; i < inventory.length; i++) {
        const f = inventory[i],
          path = "files/" + i;
        data[path] = new Uint8Array(await f.blob.arrayBuffer());
        index.push({ id: f.id, path, type: f.blob.type, size: f.blob.size });
      }
      data["files.json"] = new TextEncoder().encode(JSON.stringify(index));
      const { zip } = await import("fflate");
      const bytes = await new Promise<Uint8Array>((resolve, reject) =>
        zip(data, { level: 0 }, (e, d) => (e ? reject(e) : resolve(d))),
      );
      downloadBlob(
        new Blob([bytes as BlobPart], { type: "application/zip" }),
        "mochi-backup-v2.zip",
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function inspect(f: File) {
    setBusy(true);
    setError("");
    try {
      if (f.size > 221 * 1024 * 1024)
        throw Error("Backup exceeds the import limit.");
      let s: Snapshot,
        files: { id: string; blob: Blob }[] = [];
      if (f.name.endsWith(".zip") || (await f.slice(0, 2).text()) === "PK") {
        const { unzip } = await import("fflate");
        let size = 0,
          count = 0;
        const bytes = new Uint8Array(await f.arrayBuffer());
        const contents = await new Promise<Record<string, Uint8Array>>(
          (resolve, reject) =>
            unzip(
              bytes,
              {
                filter: (entry) => {
                  if (
                    entry.compression !== 0 ||
                    !Number.isSafeInteger(entry.originalSize) ||
                    entry.originalSize < 0
                  )
                    throw Error("Use an uncompressed Mochi v2 backup archive.");
                  count++;
                  size += entry.originalSize;
                  if (
                    count > 3002 ||
                    size > 200 * 1024 * 1024 + 2 * METADATA_LIMIT ||
                    entry.originalSize > 100 * 1024 * 1024 ||
                    ((entry.name === "workspace.json" ||
                      entry.name === "files.json") &&
                      entry.originalSize > METADATA_LIMIT) ||
                    !/^(workspace\.json|files\.json|files\/\d+)$/.test(
                      entry.name,
                    )
                  )
                    throw Error("Unsafe or oversized backup archive.");
                  return true;
                },
              },
              (e, d) => (e ? reject(e) : resolve(d)),
            ),
        );
        if (!contents["workspace.json"] || !contents["files.json"])
          throw Error("Backup manifest missing.");
        s = validateSnapshot(
          JSON.parse(new TextDecoder().decode(contents["workspace.json"])),
        );
        const index = JSON.parse(
          new TextDecoder().decode(contents["files.json"]),
        );
        if (!Array.isArray(index) || index.length > 3000)
          throw Error("Invalid file index.");
        const ids = new Set<string>(),
          paths = new Set<string>();
        files = index.map((item: any) => {
          if (
            typeof item.id !== "string" ||
            item.id.length > 1000 ||
            ids.has(item.id) ||
            paths.has(item.path) ||
            !/^files\/\d+$/.test(item.path) ||
            !contents[item.path] ||
            contents[item.path].length !== item.size ||
            typeof item.type !== "string" ||
            item.type.length > 120
          )
            throw Error("Invalid backup file entry.");
          ids.add(item.id);
          paths.add(item.path);
          return {
            id: item.id,
            blob: new Blob([contents[item.path] as BlobPart], {
              type: item.type,
            }),
          };
        });
        setPending({ snapshot: s, files });
      } else {
        if (f.size > METADATA_LIMIT)
          throw Error("Metadata backup exceeds 10 MB.");
        s = validateSnapshot(JSON.parse(await f.text()));
        setPending({ snapshot: s, files });
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function sync() {
    if (!app.user) {
      app.toast("Sign in for optional sync. Guest reading stays available.");
      return;
    }
    setSyncing(true);
    setError("");
    try {
      const response = await fetch(apiOrigin() + "/api/sync", {
          credentials: "include",
        }),
        d = await response.json();
      if (!response.ok) throw Error(d.error);
      if (d.snapshot) {
        setRemote({
          version: d.version,
          snapshot: validateSnapshot(d.snapshot),
        });
      } else {
        await push(0, snapshot());
        window.dispatchEvent(new Event("mochi:sync-reviewed"));
        app.toast("Workspace synced ♡ Downloads stay on each device.");
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSyncing(false);
    }
  }
  async function push(version: number, s: Snapshot) {
    validateSnapshot(s);
    const r = await fetch(apiOrigin() + "/api/sync", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ version, snapshot: portableSnapshot(s) }),
      }),
      d = await r.json();
    if (r.status === 409) {
      setRemote({ version: d.version, snapshot: validateSnapshot(d.snapshot) });
      throw Error(
        "Another device changed your workspace. Review the new version and try again.",
      );
    }
    if (!r.ok) throw Error(d.error);
    localStorage.setItem(
      "mochi.sync.version." + app.user!.id,
      String(d.version),
    );
    setRemote(null);
  }
  return (
    <section className="settings-section">
      <h2>Backups & optional sync</h2>
      <label className="row">
        <input
          type="checkbox"
          checked={automatic}
          disabled={!app.user}
          onChange={(e) => {
            setAutomatic(e.target.checked);
            localStorage.setItem("mochi.sync.auto", String(e.target.checked));
          }}
        />{" "}
        Automatically sync changes when online
      </label>
      <p>
        Versioned backups include your library, positions, annotations, history,
        appearance and public addon preferences. Configured and custom addons
        stay on this device. File backups include downloads from this device.
      </p>
      <label className="row">
        <input
          type="checkbox"
          checked={include}
          onChange={(e) => setInclude(e.target.checked)}
        />{" "}
        Include downloaded files (up to 200 MB)
      </label>
      <div className="filter-bar">
        <button
          className="button"
          disabled={busy}
          onClick={() => void backup()}
        >
          {busy ? "Preparing…" : "Export full backup"}
        </button>
        <button
          className="button"
          disabled={busy}
          onClick={() => file.current?.click()}
        >
          Restore backup
        </button>
        <input
          hidden
          type="file"
          ref={file}
          accept=".json,.zip"
          aria-label="Restore workspace backup"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void inspect(f);
            e.target.value = "";
          }}
        />
        <button
          className="button primary"
          disabled={syncing || !app.online}
          onClick={() => void sync()}
        >
          {syncing ? "Checking…" : "Sync workspace"}
        </button>
      </div>
      {!app.user && (
        <p>Sign in to sync. You can use the rest of Mochi as a guest.</p>
      )}
      {error && <p role="alert">{error}</p>}
      {pending && (
        <div className="backup-preview">
          <h3>Review this backup</h3>
          <p>
            {countLabel(pending.snapshot.entries.length, "title")} ·{" "}
            {countLabel(
              pending.snapshot.workspace.annotations.length,
              "annotation",
            )}{" "}
            · {countLabel(pending.files.length, "file")}
          </p>
          <button
            className="button primary"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await saveFiles(pending.files);
                await apply(pending.snapshot);
                setPending(null);
                app.toast("Workspace restored ♡");
              } catch (e) {
                setError((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            Restore reviewed backup
          </button>
          <button
            className="button"
            disabled={busy}
            onClick={() => setPending(null)}
          >
            Cancel
          </button>
        </div>
      )}
      {remote && (
        <div className="sync-conflict">
          <h3>Review the other device</h3>
          <p role="status" className="sync-change-summary">
            {countLabel(review!.added, "title")} added ·{" "}
            {countLabel(review!.removed, "title")} removed ·{" "}
            {countLabel(review!.positionConflicts, "reading position")} to
            choose
          </p>
          {review!.titles.length > 0 && (
            <details>
              <summary>Show conflicting titles (up to 20)</summary>
              <ul>
                {review!.titles.map((title, i) => (
                  <li key={i}>{title}</li>
                ))}
              </ul>
            </details>
          )}
          <p>
            {countLabel(remote.snapshot.entries.length, "title")} ·{" "}
            {countLabel(remote.snapshot.workspace.annotations.length, "note")}.
            Choose which device’s reading positions and appearance to keep;
            collections, notes, and history will be merged.
          </p>
          {(["local", "remote"] as const).map((choice) => (
            <button
              className="button"
              key={choice}
              disabled={syncing || busy}
              onClick={async () => {
                setSyncing(true);
                setError("");
                try {
                  const merged = mergeSnapshots(
                    snapshot(),
                    remote.snapshot,
                    choice,
                  );
                  if (choice === "remote")
                    merged.preferences = remote.snapshot.preferences;
                  await push(remote.version, merged);
                  await apply(merged);
                  localStorage.removeItem("mochi.sync.pending");
                  window.dispatchEvent(new Event("mochi:sync-reviewed"));
                  app.toast(
                    "Workspace synced ♡ Downloads stay on each device.",
                  );
                } catch (e) {
                  setError((e as Error).message);
                } finally {
                  setSyncing(false);
                }
              }}
            >
              {choice === "local"
                ? "Keep this device’s positions"
                : "Use the other device’s positions"}
            </button>
          ))}
          <p>
            Moving to this device? Restore the reviewed workspace to replace
            this device’s library metadata, addons, saved searches, and
            appearance. Downloaded files stay on this device.
          </p>
          <button
            className="button"
            disabled={syncing || busy}
            onClick={async () => {
              setSyncing(true);
              setError("");
              try {
                await apply(remote.snapshot);
                localStorage.setItem(
                  "mochi.sync.version." + app.user!.id,
                  String(remote.version),
                );
                localStorage.removeItem("mochi.sync.pending");
                window.dispatchEvent(new Event("mochi:sync-reviewed"));
                setRemote(null);
                app.toast("Reviewed workspace restored to this device ♡");
              } catch (e) {
                setError((e as Error).message);
              } finally {
                setSyncing(false);
              }
            }}
          >
            Restore the other device’s workspace
          </button>
          <button
            className="button"
            disabled={syncing || busy}
            onClick={() => setRemote(null)}
          >
            Cancel sync
          </button>
        </div>
      )}
    </section>
  );
}
