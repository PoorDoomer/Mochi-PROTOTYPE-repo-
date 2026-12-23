import { useState, useEffect, useMemo } from "react";
import {
  Heart,
  Check,
  Play,
  BookOpen,
  ExternalLink,
  Download,
  MessageCircle,
  Trash2,
  Star,
} from "lucide-react";
import { useApp } from "../core/Store";
import type { Media, Entry } from "../core/types";
import { discussionWork } from "../../shared/media-identity";
import { workId } from "../core/workspace";
import { enqueue } from "../core/downloads";
import { MediaComments } from "../components/MediaComments";
import { catalog } from "../core/catalog";
import { Cover, kindLabels } from "../components/ui";
import { EntryActions } from "../components/EntryActions";
import { canWatchVideo, requiresNativePlayback } from "../core/nativeStreaming";
import { actionLabel } from "../core/journeys";
import { preloadIntent } from "../core/preload";
import {
  mediaArtwork,
  preloadMediaArtwork,
  withArtwork,
  type MediaArtwork,
} from "../core/artwork";
import { fetchAddonMetaArtwork } from "../providers/meta";
import { translator } from "../core/i18n";
export function Details({
  media,
  onClose,
}: {
  media: Media;
  onClose: () => void;
}) {
  const app = useApp();
  const t = translator(app.prefs.language);
  useEffect(() => {
    const escape = (e: KeyboardEvent) => {
      if (
        e.key === "Escape" &&
        !e.defaultPrevented &&
        !document.querySelector('[role="dialog"]') &&
        !(e.target as HTMLElement).closest("select,input,textarea")
      )
        onClose();
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [onClose]);
  const [artwork, setArtwork] = useState<MediaArtwork>({});
  const displayMedia = useMemo(
    () => withArtwork(media, artwork),
    [media, artwork],
  );
  useEffect(() => {
    setArtwork({});
  }, [media.id]);
  useEffect(() => {
    if (
      requiresNativePlayback(media) ||
      media.localFile ||
      !["anime", "movie", "series"].includes(media.kind)
    )
      return;
    const resolved = mediaArtwork(media);
    if (resolved.logo && resolved.background) {
      preloadMediaArtwork(media);
      return;
    }
    const controller = new AbortController();
    void fetchAddonMetaArtwork(app.addons, media, controller.signal).then(
      (found) => {
        if (
          controller.signal.aborted ||
          (!found.logo && !found.background)
        )
          return;
        preloadMediaArtwork({ ...media, ...found });
        setArtwork((previous) => ({ ...previous, ...found }));
        app.update(media.id, (latest) => {
          const next = withArtwork(latest.media, found);
          return next === latest.media ? {} : { media: next };
        });
      },
    );
    return () => controller.abort();
  }, [media.id, media.sourceId, media.logo, media.background, app.addons]);
  const related = catalog
    .filter((m) => m.id !== media.id)
    .map((m) => ({ m, shared: m.tags.filter((t) => media.tags.includes(t)) }))
    .filter((x) => x.shared.length)
    .sort((a, b) => b.shared.length - a.shared.length)
    .slice(0, 3);
  const entry = app.entries.find((e) => e.media.id === media.id);
  const [downloading, setDownloading] = useState(false),
    [progress, setProgress] = useState(String(entry?.progress || 0)),
    [confirm, setConfirm] = useState(false);
  const e =
    entry ||
    ({
      media,
      progress: 0,
      shelf: "Planned",
      favorite: false,
      addedAt: new Date().toISOString(),
    } as Entry);
  useEffect(() => {
    setProgress(String(entry?.progress || 0));
  }, [entry?.progress]);
  async function download() {
    setDownloading(true);
    try {
      if (!entry) app.add(displayMedia);
      enqueue(displayMedia);
      app.toast("Added to your download queue ♡");
    } catch (err) {
      app.toast((err as Error).message);
    } finally {
      setDownloading(false);
    }
  }
  return (
    <section className="title-page" aria-label="Edition details">
      <button className="text-link title-return" onClick={onClose}>
        ← {app.backLabel || "Back to discover"}
      </button>
      <div className="detail-content">
        <div className="detail-cover">
          <Cover media={displayMedia} />
          <span className="source-pill">{media.source}</span>
        </div>
        <div className="detail-info">
          <div className="row">
            <span className={"pill " + media.kind}>
              {t(kindLabels[media.kind])}
            </span>
            <span className="muted">{media.year || "Unknown year"}</span>
            {media.score && Number.isFinite(parseFloat(media.score)) && (
              <span
                className="rating"
                title={
                  media.ratingSource
                    ? "Rating source: " + media.ratingSource
                    : undefined
                }
              >
                <Star size={14} />
                {media.score}
              </span>
            )}
          </div>
          <h1>{media.title}</h1>
          <p className="detail-creator">{media.creator}</p>
          <div className="tags">
            {media.tags.map((t) => (
              <span key={t}>{t}</span>
            ))}
          </div>
          <p className="description">{media.description}</p>
          <div className="detail-actions">
            <button
              className="button primary"
              {...preloadIntent(displayMedia)}
              onClick={() => {
                if (requiresNativePlayback(displayMedia))
                  app.navigate("/guide?q=watch");
                else app.resume(displayMedia);
              }}
            >
              {["anime", "movie", "series"].includes(media.kind) ? (
                <Play size={16} />
              ) : (
                <BookOpen size={16} />
              )}{" "}
              {["anime", "movie", "series"].includes(media.kind)
                ? media.localFile || canWatchVideo()
                    ? "Watch / find streams"
                  : "Watch in Mochi app"
                : !media.textUrl &&
                    !media.localFile &&
                    !entry?.offline &&
                    actionLabel(displayMedia, entry) === "Find editions"
                  ? "Find reading editions"
                  : "Read / open edition"}
            </button>
            <EntryActions
              media={displayMedia}
              onSave={app.add}
              onRate={app.rate}
              onContinue={
                requiresNativePlayback(displayMedia) ? undefined : app.resume
              }
            />
            {entry && (
              <button
                className={"button " + (entry.favorite ? "favorite" : "")}
                aria-label={t("Toggle favorite")}
                onClick={() =>
                  app.update(media.id, { favorite: !entry.favorite })
                }
              >
                <Heart
                  size={17}
                  fill={entry.favorite ? "currentColor" : "none"}
                />
              </button>
            )}
          </div>
          {entry && (
            <div className="progress-editor">
              <label>
                {t("Your shelf")}
                <select
                  value={entry.shelf}
                  onChange={(ev) =>
                    app.update(media.id, {
                      shelf: ev.target.value as Entry["shelf"],
                    })
                  }
                >
                  {["Planned", "In progress", "Completed", "On hold"].map(
                    (s) => (
                      <option key={s} value={s}>
                        {t(s)}
                      </option>
                    ),
                  )}
                </select>
              </label>
              <label>
                Progress · {media.unit}
                <div className="row">
                  <input
                    aria-label={t("Progress")}
                    type="number"
                    min="0"
                    max={media.total}
                    value={progress}
                    onChange={(ev) => setProgress(ev.target.value)}
                  />
                  <span>/ {media.total}</span>
                  <button
                    className="button small"
                    onClick={() => {
                      const p = Math.min(
                        media.total,
                        Math.max(0, Number(progress) || 0),
                      );
                      setProgress(String(p));
                      app.update(media.id, {
                        progress: p,
                        shelf:
                          p >= media.total
                            ? "Completed"
                            : p > 0
                              ? "In progress"
                              : entry.shelf,
                      });
                      app.toast("Progress saved ♡");
                    }}
                  >
                    {t("Save")}
                  </button>
                </div>
              </label>
            </div>
          )}
          <div className="detail-links">
            {media.textUrl && !entry?.offline && (
              <button
                className="text-link"
                disabled={downloading}
                onClick={download}
              >
                <Download size={16} />
                {downloading ? t("Saving…") : t("Save for offline")}
              </button>
            )}
            {entry?.offline && (
              <span className="offline-ready">
                <Check size={15} />
                Available offline
              </span>
            )}
            {media.url && /^https:\/\//i.test(media.url) && (
              <a
                className="text-link"
                href={media.url}
                target="_blank"
                rel="noreferrer"
              >
                Open source
                <ExternalLink size={14} />
              </a>
            )}
            <button
              className="text-link"
              onClick={() => {
                app.navigate(
                  "/community?media=" +
                    encodeURIComponent(
                      discussionWork(media, app.workspace.editionLinks),
                    ) +
                    "&title=" +
                    encodeURIComponent(media.title),
                );
              }}
            >
              <MessageCircle size={16} />
              Discuss this media
            </button>
          </div>
          <p className="quiet-note small-note">
            Discussions follow this title across sources. Downloads depend on
            the source and file availability.
          </p>
          {entry && (
            <button
              className="text-link danger-text"
              onClick={() => setConfirm(true)}
            >
              <Trash2 size={13} />
              {t("Remove from library")}
            </button>
          )}
          {confirm && (
            <div className="confirm-inline">
              <p>
                {t(
                  "Remove this title and any downloaded file from this device?",
                )}
              </p>
              <button className="button" onClick={() => setConfirm(false)}>
                {t("Keep it")}
              </button>
              <button
                className="button danger"
                onClick={() => {
                  app.remove(media.id);
                  onClose();
                }}
              >
                {t("Remove")}
              </button>
            </div>
          )}
        </div>
      </div>
      <MediaComments media={displayMedia} />
      {!!related.length && (
        <section className="similar-titles">
          <h2>{t("More stories to explore")}</h2>
          <div>
            {related.map(({ m, shared }) => (
              <button
                className="related-title"
                key={m.id}
                onClick={() => app.setSelected(m)}
              >
                <Cover media={m} />
                <span>
                  <strong>{m.title}</strong>
                  <small>
                    {t(kindLabels[m.kind])} · {t("Also")}{" "}
                    {shared[0].toLowerCase()}
                  </small>
                </span>
              </button>
            ))}
          </div>
        </section>
      )}
    </section>
  );
}
