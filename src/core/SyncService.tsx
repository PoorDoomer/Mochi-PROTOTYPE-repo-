import { portableSnapshot } from "../../shared/portable";
import { useEffect, useRef } from "react";
import { useApp } from "./Store";
import { apiOrigin } from "./platform";
export function SyncService() {
  const app = useApp(),
    latest = useRef(app);
  latest.current = app;
  useEffect(() => {
    if (!app.user) return;
    const id = app.user.id;
    let baseline: unknown[] | undefined,
      busy = false,
      conflict = false,
      active = true;
    let controller: AbortController | undefined;
    const references = () => {
      const a = latest.current;
      return [a.entries, a.prefs, a.addons, a.workspace];
    };
    const flush = async () => {
      const a = latest.current;
      if (
        !active ||
        latest.current.user?.id !== id ||
        busy ||
        conflict ||
        !navigator.onLine ||
        localStorage.getItem("mochi.sync.auto") !== "true"
      )
        return;
      const mark = references();
      if (baseline && mark.every((item, i) => item === baseline![i])) return;
      busy = true;
      controller = new AbortController();
      try {
        let version = Number(
          localStorage.getItem("mochi.sync.version." + id) || "0",
        );
        const response = await fetch(apiOrigin() + "/api/sync", {
          method: "POST",
          credentials: "include",
          signal: AbortSignal.any([
            controller.signal,
            AbortSignal.timeout(20000),
          ]),
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            version,
            snapshot: portableSnapshot({
              schemaVersion: 2,
              entries: a.entries,
              preferences: a.prefs,
              addons: a.addons,
              workspace: a.workspace,
              exportedAt: new Date().toISOString(),
            }),
          }),
        });
        if (!active || latest.current.user?.id !== id) return;
        if (response.status === 409) {
          conflict = true;
          localStorage.setItem("mochi.sync.pending", "true");
          a.toast(
            "Another device changed your workspace. Review sync in Accounts.",
          );
          return;
        }
        const d = await response.json().catch(() => ({}));
        if (!response.ok) throw Error(d.error || `Sync failed (${response.status}).`);
        localStorage.setItem("mochi.sync.version." + id, String(d.version));
        localStorage.removeItem("mochi.sync.pending");
        baseline = mark;
      } catch {
        if (active) localStorage.setItem("mochi.sync.pending", "true");
      } finally {
        busy = false;
      }
    };
    const reviewed = () => {
      conflict = false;
      // React may not have committed a reviewed merge yet. Recheck on the next
      // flush rather than falsely marking the pre-merge snapshot as uploaded.
      baseline = undefined;
    };
    window.addEventListener("online", flush);
    window.addEventListener("mochi:sync-reviewed", reviewed);
    const interval = setInterval(() => void flush(), 15000);
    void flush();
    return () => {
      active = false;
      controller?.abort();
      clearInterval(interval);
      window.removeEventListener("online", flush);
      window.removeEventListener("mochi:sync-reviewed", reviewed);
    };
  }, [app.user?.id]);
  useEffect(() => {
    if (localStorage.getItem("mochi.sync.auto") === "true")
      localStorage.setItem("mochi.sync.pending", "true");
  }, [app.entries, app.workspace, app.prefs, app.addons]);
  return null;
}
