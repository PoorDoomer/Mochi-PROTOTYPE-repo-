import { useEffect, useState } from "react";
import {
  useDownloads,
  changeTask,
  startDownloads,
  cancelMediaDownloads,
} from "../core/downloads";
import { offlineIssue } from "../core/readiness";
import { isPdfMedia, pdfWorkerCached } from "../core/reader/pdf-preload";
import {
  getFile,
  removeFile,
  removeAssociatedDownloads,
  removeFilesWithPrefix,
} from "../core/storage";
import { useApp } from "../core/Store";
import { chapterPath, savedChapters } from "../providers/manga";
import { Library } from "./Library";
import { translator } from "../core/i18n";
export function Downloads() {
  const app = useApp(),
    t = translator(app.prefs.language),
    tasks = useDownloads(),
    [size, setSize] = useState(0),
    [quota, setQuota] = useState(0);
  const [checking, setChecking] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [report, setReport] = useState<{
    signature: string;
    issues: Map<string, string>;
  }>();
  const [chapters, setChapters] = useState<Awaited<ReturnType<typeof savedChapters>>>([]);
  const [chapterError, setChapterError] = useState(false);
  const [chapterBusy, setChapterBusy] = useState("");
  const [inventoryRevision, refreshInventory] = useState(0);
  useEffect(() => {
    let active = true;
    savedChapters().then((items) => {
      if (active) {
        setChapters(items);
        setChapterError(false);
      }
    }, () => {
      if (active) setChapterError(true);
    });
    return () => { active = false; };
  }, [tasks, inventoryRevision]);
  useEffect(() => {
    const refresh = () => refreshInventory((revision) => revision + 1);
    window.addEventListener("mochi:chapter-downloads", refresh);
    return () => window.removeEventListener("mochi:chapter-downloads", refresh);
  }, []);
  const complete = tasks.filter((t) => t.status === "complete");
  const signature =
    complete.map((t) => t.id + ":" + t.done).join("|") +
    "|chapters|" +
    chapters.map((c) => c.key + ":" + c.pages.length + ":" + c.savedAt).join("|");
  const checkedCount = new Set([
    ...complete.map((t) => t.id),
    ...chapters.map((c) => c.source + ":" + c.chapter),
  ]).size;
  const check = async () => {
    setChecking(true);
    try {
      const issues = new Map<string, string>();
      const pdfWorker = complete.some((t) => isPdfMedia(t.media))
        ? await pdfWorkerCached()
        : true;
      for (const t of complete) {
        const issue = await offlineIssue(t, getFile);
        if (issue) issues.set(t.id, issue);
        else if (pdfWorker === false && isPdfMedia(t.media))
          issues.set(t.id, "Reader engine was not cached. Go online and check again.");
      }
      for (const item of chapters) {
        const id = item.source + ":" + item.chapter;
        let issue = "";
        for (let i = 0; i < item.pages.length; i++) {
          let blob;
          try {
            blob = await getFile(item.key + ":" + i);
          } catch {
            issue = "Saved chapter could not be checked";
            break;
          }
          if (!blob?.size || !blob.type.startsWith("image/")) {
            issue = "Saved chapter is missing page " + (i + 1);
            break;
          }
        }
        if (issue && !issues.has(id)) issues.set(id, issue);
      }
      setReport({ signature, issues });
    } catch {
      app.toast(
        "Storage could not be checked. Reopen Downloads and try again.",
      );
    } finally {
      setChecking(false);
    }
  };
  const results = report?.signature === signature ? report.issues : undefined;
  useEffect(() => startDownloads(), []);
  useEffect(() => {
    void navigator.storage
      ?.estimate()
      .then((s) => {
        setSize(s.usage || 0);
        setQuota(s.quota || 0);
      })
      .catch(() => {});
  }, [complete.length]);
  return (
    <>
      <section className="settings-section">
        <h2>{t("Your travel bag ♡")}</h2>
        <p>
          {t(
            "Downloads resume when Mochi is open and online. Check completed downloads before you travel.",
          )}
        </p>
        <p>
          {(size / 1048576).toFixed(1)} MB used{" "}
          {quota > 0 &&
            "of " + (quota / 1073741824).toFixed(1) + " GB available"}
        </p>
        {navigator.storage?.persist && (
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
                .catch(() => app.toast("Storage protection is unavailable."))
            }
          >
            {t("Protect offline storage")}
          </button>
        )}
        {(complete.length > 0 || chapters.length > 0) && (
          <>
            <button
              className="button primary"
              disabled={checking}
              onClick={check}
            >
              {checking ? t("Checking saved files…") : t("Check offline files")}
            </button>
            <p role="status">
              {results &&
                (results.size
                  ? results.size + " downloads need repair"
                  : "All " +
                    checkedCount +
                    " downloads passed the file check.")}
            </p>
          </>
        )}
        <div className="download-queue">
          {tasks.length === 0 ? (
            <p>
              {t(
                "No downloads waiting. A little room for your next adventure ✿",
              )}
            </p>
          ) : (
            tasks.map((task) => (
              <article key={task.id}>
                <strong>
                  {task.media.title}
                  {task.chapter ? " · chapter download" : ""}
                </strong>
                <span className="pill">{results?.get(task.id) || task.status}</span>
                {results?.has(task.id) && (
                  <button
                    className="button primary"
                    onClick={() => changeTask(task.id, "resume")}
                  >
                    {t("Repair download")}
                  </button>
                )}
                <progress
                  aria-label={"Download " + task.media.title}
                  max={task.total || 1}
                  value={task.done}
                />
                <p>
                  {task.total
                    ? Math.round((task.done / task.total) * 100) + "%"
                    : t("Waiting for source")}
                  {task.error && " · " + task.error}
                </p>
                <div className="row">
                  {["running", "queued"].includes(task.status) && (
                    <button
                      className="button"
                      onClick={() => changeTask(task.id, "pause")}
                    >
                      {t("Pause")}
                    </button>
                  )}
                  {["failed", "paused"].includes(task.status) && (
                    <button
                      className="button"
                      onClick={() => changeTask(task.id, "resume")}
                    >
                      {t("Resume")}
                    </button>
                  )}
                  <button
                    className="button"
                    onClick={() => changeTask(task.id, "remove")}
                  >
                    {t("Remove from queue")}
                  </button>
                </div>
              </article>
            ))
          )}
        </div>
        <h3>{t("Saved chapters")}</h3>
        {chapterError && <p role="alert">Could not read the saved chapter list. Reopen Downloads to retry.</p>}
        {chapters.map((item) => {
          const media = app.entries.find((entry) => entry.media.id === item.mediaId)?.media ??
            app.history.find((visit) => visit.mediaId === item.mediaId)?.media;
          const mangaId = item.mangaId ?? media?.sourceId;
          return (
            <div className="setting-row" key={item.key}>
              <span>{item.title} · {item.pages.length} pages</span>
              {results?.get(item.source + ":" + item.chapter) && (
                <small role="status">
                  {results.get(item.source + ":" + item.chapter)}
                </small>
              )}
              {mangaId && <button className="button primary" onClick={() =>
                app.navigate(chapterPath(item.source, mangaId, item.chapter))
              }>{t("Open {title}", { title: item.title })}</button>}
              {!mangaId && <small>{t("Open the original edition to recover this chapter link.")}</small>}
              <button
                className="button danger"
                disabled={!!chapterBusy || tasks.some((task) =>
                  task.source === item.source && task.chapter === item.chapter &&
                  ["running", "queued"].includes(task.status))}
                onClick={async () => {
                  setChapterBusy(item.key);
                  try {
                    await removeFile(item.key);
                    await removeFilesWithPrefix(item.key + ":");
                    changeTask(item.source + ":" + item.chapter, "remove");
                    refreshInventory((revision) => revision + 1);
                    if (item.mediaId && !chapters.some((other) =>
                      other.key !== item.key && other.mediaId === item.mediaId
                    )) app.update(item.mediaId, { offline: false });
                    app.toast("Saved chapter removed.");
                  } catch {
                    app.toast("Could not finish removing the chapter. Retry from Downloads.");
                  } finally {
                    setChapterBusy("");
                  }
                }}
              >{t("Delete chapter")}</button>
            </div>
          );
        })}
        <details>
          <summary>{t("Manage downloaded files")}</summary>
          {app.entries
            .filter((e) => e.offline)
            .map((e) => (
              <div className="setting-row" key={e.media.id}>
                <span>{e.media.title}</span>
                <button
                  className="button danger"
                  disabled={deleting === e.media.id}
                  onClick={async () => {
                    setDeleting(e.media.id);
                    try {
                      cancelMediaDownloads(e.media.id);
                      await removeFile(e.media.id);
                      await removeAssociatedDownloads(e.media.id);
                      refreshInventory((revision) => revision + 1);
                      app.update(e.media.id, { offline: false });
                      app.toast("Download removed. Your library entry is kept.");
                    } catch {
                      app.toast("Could not delete this download. Try again.");
                    } finally {
                      setDeleting(null);
                    }
                  }}
                >
                  {deleting === e.media.id
                    ? t("Removing…")
                    : t("Delete download")}
                </button>
              </div>
            ))}
        </details>
      </section>
      <Library offline />
    </>
  );
}
