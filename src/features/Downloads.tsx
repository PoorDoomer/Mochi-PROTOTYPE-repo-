import { useEffect, useState } from "react";
import { useDownloads, changeTask, startDownloads } from "../core/downloads";
import { removeFile, removeAssociatedDownloads } from "../core/storage";
import { useApp } from "../core/Store";
import { Library } from "./Library";
export function Downloads() {
  const app = useApp(),
    tasks = useDownloads(),
    [size, setSize] = useState(0),
    [quota, setQuota] = useState(0);
  useEffect(() => {
    startDownloads();
    void navigator.storage?.estimate().then((s) => {
      setSize(s.usage || 0);
      setQuota(s.quota || 0);
    });
  }, [tasks]);
  return (
    <>
      <section className="settings-section">
        <h2>Your travel bag ♡</h2>
        <p>
          Downloads resume when Mochi is open and online. Completed chapters are
          checked before being marked available.
        </p>
        <p>
          {(size / 1048576).toFixed(1)} MB used{" "}
          {quota > 0 &&
            "of " + (quota / 1073741824).toFixed(1) + " GB available"}
        </p>
        <button
          className="button"
          onClick={() =>
            void navigator.storage
              ?.persist()
              .then((v) =>
                app.toast(
                  v
                    ? "Storage protection enabled"
                    : "Your browser manages storage protection.",
                ),
              )
          }
        >
          Protect offline storage
        </button>
        <div className="download-queue">
          {tasks.length === 0 ? (
            <p>No downloads waiting. A little room for your next adventure ✿</p>
          ) : (
            tasks.map((t) => (
              <article key={t.id}>
                <strong>
                  {t.media.title}
                  {t.chapter ? " · chapter download" : ""}
                </strong>
                <span className="pill">{t.status}</span>
                <progress
                  aria-label={"Download " + t.media.title}
                  max={t.total || 1}
                  value={t.done}
                />
                <p>
                  {t.total
                    ? Math.round((t.done / t.total) * 100) + "%"
                    : "Waiting for source"}
                  {t.error && " · " + t.error}
                </p>
                <div className="row">
                  {["running", "queued"].includes(t.status) && (
                    <button
                      className="button"
                      onClick={() => changeTask(t.id, "pause")}
                    >
                      Pause
                    </button>
                  )}
                  {["failed", "paused"].includes(t.status) && (
                    <button
                      className="button"
                      onClick={() => changeTask(t.id, "resume")}
                    >
                      Resume
                    </button>
                  )}
                  <button
                    className="button"
                    onClick={() => changeTask(t.id, "remove")}
                  >
                    Remove from queue
                  </button>
                </div>
              </article>
            ))
          )}
        </div>
        <details>
          <summary>Manage downloaded files</summary>
          {app.entries
            .filter((e) => e.offline)
            .map((e) => (
              <div className="setting-row" key={e.media.id}>
                <span>{e.media.title}</span>
                <button
                  className="button danger"
                  onClick={async () => {
                    await removeFile(e.media.id);
                    await removeAssociatedDownloads(e.media.id);
                    app.update(e.media.id, { offline: false });
                    app.toast("Download removed. Your library entry is kept.");
                  }}
                >
                  Delete download
                </button>
              </div>
            ))}
        </details>
      </section>
      <Library offline />
    </>
  );
}
