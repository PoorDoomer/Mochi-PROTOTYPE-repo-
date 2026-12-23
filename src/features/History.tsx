import {
  canWatchVideo,
  isVideoKind,
  requiresNativePlayback,
} from "../core/nativeStreaming";
import { useState } from "react";
import {
  Bookmark,
  BookmarkCheck,
  Clock,
  Play,
  Trash2,
} from "lucide-react";
import { useApp } from "../core/Store";
import { useUrlState } from "../core/navigation";
import { Cover, Empty, kindLabels } from "../components/ui";
import { RatingStars } from "../components/EntryActions";
import { groupByDay, mediaFromHistory } from "../core/history";
import type { HistoryItem } from "../core/history";
import { translator } from "../core/i18n";

const PER_PAGE = 40;

function openedLabel(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Opened earlier";
  return (
    "Opened " +
    date.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })
  );
}

function HistoryRow({
  item,
  onRemove,
}: {
  item: HistoryItem;
  onRemove: (id: string) => void;
}) {
  const app = useApp();
  const t = translator(app.prefs.language);
  const media = mediaFromHistory(item);
  const entry = app.entries.find((e) => e.media.id === item.mediaId);
  const resumeLabel = requiresNativePlayback(media)
    ? t("View details")
    : t("Continue");
  const rating = entry?.rating ?? item.rating;
  const title = item.media.title;
  return (
    <div className="library-row">
      <button
        className="list-cover"
        aria-label={"Open " + title}
        onClick={() => app.setSelected(media)}
      >
        <Cover media={media} />
      </button>
      <div className="list-info">
        <button
          className="text-button"
          onClick={() => app.setSelected(media)}
        >
          <strong>{title}</strong>
        </button>
        <p>
          {kindLabels[item.media.kind] || item.media.kind} ·{" "}
          {item.media.creator} · {openedLabel(item.lastOpenedAt)}
          {item.opens > 1 ? " · " + item.opens + " opens" : ""}
          {typeof item.progress === "number" && item.progress > 0
            ? " · " +
              (item.media.unit === "%"
                ? Math.round(item.progress) + "%"
                : item.progress + " / " + item.media.total + " " + item.media.unit)
            : ""}
          {item.reader
            ? " · " +
              t("Chapter {number}", {
                number: item.reader.chapterNumber || item.reader.chapterId,
              }) +
              " · " +
              t("Page {page}", { page: (item.reader.page || 0) + 1 })
            : ""}
        </p>
        <RatingStars
          value={rating}
          title={title}
          showLabel
          onRate={(next) => app.rate(item.mediaId, next)}
        />
      </div>
      <button
        className="button primary"
        aria-label={resumeLabel + " " + title}
        onClick={() => app.resume(media)}
      >
        <Play size={15} />
        {resumeLabel}
      </button>
      {entry ? (
        <span className="pill" aria-label={title + " is in your library"}>
          <BookmarkCheck size={14} aria-hidden="true" /> Saved
        </span>
      ) : (
        <button
          className="button"
          aria-label={"Save " + title + " to library"}
          onClick={() => app.add(media)}
        >
          <Bookmark size={15} />
          {t("Save to library")}
        </button>
      )}
      <button
        className="icon-button"
        aria-label={"Remove " + title + " from history"}
        title={"Remove " + title + " from history"}
        onClick={() => onRemove(item.mediaId)}
      >
        <Trash2 size={16} />
      </button>
    </div>
  );
}

export function HistoryPage() {
  const app = useApp();
  const t = translator(app.prefs.language);
  const [page, setPage] = useUrlState(app, { page: 0 });
  const [confirm, setConfirm] = useState(false);
  const videoAllowed = canWatchVideo();
  const items = app.history.filter(
    (item) =>
      videoAllowed ||
      item.media.localFile ||
      !isVideoKind(item.media.kind),
  );
  const pages = Math.max(1, Math.ceil(items.length / PER_PAGE));
  const current = Math.min(page.page, pages - 1);
  const visible = items.slice(current * PER_PAGE, (current + 1) * PER_PAGE);
  const groups = groupByDay(visible);
  return (
    <>
      <div className="intro-banner">
        {app.prefs.mascot && (
          <img src="/assets/sprouts-2.webp" width="100" height="100" alt="" />
        )}
        <div>
          <h2>
            {items.length
              ? items.length +
                (items.length === 1
                  ? " " + t("title visited")
                  : " " + t("titles visited"))
              : t("Nothing visited yet")}
          </h2>
          <p>
            {items.length
              ? t(
                  "This device keeps a private trail of what you opened. Nothing is saved to your library unless you bookmark it.",
                )
              : t(
                  "Open a title and it lands here, so nothing you peeked at is ever lost.",
                )}
          </p>
        </div>
        {items.length > 0 && (
          <div className="row">
            <button
              className="button"
              aria-label="Clear history"
              onClick={() => setConfirm(true)}
            >
              <Trash2 size={16} />
              {t("Clear history")}
            </button>
          </div>
        )}
      </div>
      {items.length === 0 ? (
        <Empty
          icon={Clock}
          title={t("Your trail starts with one tap")}
          body={t(
            "Every title you open shows up here with a way to continue, rate, or save it to your library.",
          )}
        >
          <button
            className="button primary"
            onClick={() => app.navigate("/explore")}
          >
            {t("Discover something to open")}
          </button>
        </Empty>
      ) : (
        groups.map((group) => (
          <section key={group.key} aria-labelledby={"history-" + group.key}>
            <div className="shelf-cap">
              <h2 id={"history-" + group.key}>{group.label}</h2>
              <span className="muted">
                {group.items.length}{" "}
                {group.items.length === 1 ? "title" : "titles"}
              </span>
            </div>
            <div className="media-list">
              {group.items.map((item) => (
                <HistoryRow
                  key={item.mediaId}
                  item={item}
                  onRemove={(id) => app.removeHistory(id)}
                />
              ))}
            </div>
          </section>
        ))
      )}
      {items.length > PER_PAGE && (
        <div className="filter-bar library-pagination">
          <button
            className="button"
            aria-label="Previous history page"
            disabled={current === 0}
            onClick={() => setPage({ page: current - 1 })}
          >
            {t("Previous")}
          </button>
          <span role="status">
            {t("Page {page} of {pages} · {count} titles", {
              page: current + 1,
              pages,
              count: items.length,
            })}
          </span>
          <button
            className="button"
            aria-label="Next history page"
            disabled={current + 1 >= pages}
            onClick={() => setPage({ page: current + 1 })}
          >
            {t("Next")}
          </button>
        </div>
      )}
      {confirm && (
        <div
          className="confirm-bar"
          role="group"
          aria-label="Confirm clearing history"
        >
          <span>
            Clear all {items.length} history{" "}
            {items.length === 1 ? "item" : "items"} from this device? Your library
            stays untouched.
          </span>
          <button className="button" onClick={() => setConfirm(false)}>
            {t("Keep it")}
          </button>
          <button
            className="button danger"
            onClick={() => {
              setConfirm(false);
              app.clearHistory();
              app.toast("History cleared. Your library is untouched.");
            }}
          >
            {t("Clear history")}
          </button>
        </div>
      )}
      <div className="quiet-note">
        <span>♡</span>
        History lives on this device only and never stores sign-in details.
        Removing an item here never removes it from your library.
      </div>
    </>
  );
}
