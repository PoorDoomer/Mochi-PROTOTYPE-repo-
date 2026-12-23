import { actionLabel } from "../core/journeys";
import { useRef, useState, type RefObject } from "react";
import { coverCandidates } from "../core/covers";
import { apiOrigin } from "../core/platform";
import {
  X,
  Star,
  ArrowUpRight,
  Bookmark,
  Play,
  BookOpen,
  FileText,
  Download,
} from "lucide-react";
import { useModalHistory } from "../core/navigation";
import { useFocusScope } from "../core/focus";
import type { Media, Entry, Rating } from "../core/types";
import { RatingStars } from "./EntryActions";
import { useApp } from "../core/Store";
import { preloadIntent, titleIntentProps } from "../core/preload";
import { canWatchVideo, isVideoKind } from "../core/nativeStreaming";
import { Mascot } from "./Mascot";
import { translator } from "../core/i18n";
import { progressCaption } from "../core/progress";
export function Modal({
  title,
  children,
  onClose,
  wide = false,
  trigger,
}: {
  title: string;
  children: React.ReactNode;
  onClose: () => void;
  wide?: boolean;
  trigger?: RefObject<HTMLElement | null>;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusScope(ref, true, onClose, trigger);
  useModalHistory(onClose);
  return (
    <div
      className="overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={ref}
        tabIndex={-1}
        className={"modal " + (wide ? "wide" : "")}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="modal-head">
          <h2>{title}</h2>
          <button
            className="icon-button"
            aria-label="Close dialog"
            onClick={onClose}
          >
            <X size={20} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
export function Cover({
  media,
  priority = false,
}: {
  media: Media;
  priority?: boolean;
}) {
  return (
    <CoverArt key={media.id + "@" + media.cover} media={media} priority={priority} />
  );
}

function CoverArt({ media, priority }: { media: Media; priority: boolean }) {
  const [attempt, setAttempt] = useState(0);
  const [urls] = useState(() => coverCandidates(media.cover, apiOrigin));
  const src = urls[attempt];
  const width =
    media.coverWidth && media.coverWidth > 0 ? media.coverWidth : 300;
  const height =
    media.coverHeight && media.coverHeight > 0 ? media.coverHeight : 450;
  return (
    <div className={"cover fallback " + media.kind}>
      {src ? (
        <img
          key={src}
          className="cover-art"
          referrerPolicy="no-referrer"
          src={src}
          alt={media.title + " cover"}
          width={width}
          height={height}
          loading={priority ? "eager" : "lazy"}
          fetchPriority={priority ? "high" : "low"}
          decoding="async"
          onLoad={(e) => {
            e.currentTarget.dataset.ready = "true";
          }}
          onError={() => setAttempt(attempt + 1)}
        />
      ) : (
        <div
          className="cover-missing"
          role="img"
          aria-label={"No cover available for " + media.title}
        >
          <FormatStamp kind={media.kind} />
          <span>{media.title}</span>
        </div>
      )}
    </div>
  );
}
export const kindLabels = {
  anime: "Anime",
  manga: "Manga",
  book: "Books",
  movie: "Movies",
  paper: "Papers",
  series: "Series",
};
export function FormatStamp({ kind }: { kind: string }) {
  // Video formats only appear in the native and desktop shells.
  if (isVideoKind(kind) && !canWatchVideo()) return null;
  const slot = ["manga", "book", "movie", "series", "anime", "paper"].indexOf(
    kind,
  );
  return slot < 0 ? null : (
    <img
      className="stamp"
      src={"/assets/mochi-stamps-" + slot + ".webp"}
      width={32}
      height={32}
      alt=""
    />
  );
}
export function MediaCard({
  media,
  entry,
  onOpen,
  onAdd,
  onRate,
  priority = false,
}: {
  media: Media;
  entry?: Entry;
  onOpen: (m: Media) => void;
  onAdd?: (m: Media) => void;
  /** Personal 1-5 stars; `media.score` stays the catalogue score on the cover. */
  onRate?: (rating: Rating | null) => void;
  priority?: boolean;
}) {
  const app = useApp();
  const t = translator(app.prefs.language);
  const action = t(actionLabel(media, entry));
  // Manga entries with chapter metadata store progress as a whole-work
  // percentage (0..100), not a count out of `media.total` chapters.
  const chapterAware = Boolean(
    entry &&
      media.kind === "manga" &&
      entry.reader &&
      typeof entry.reader.chapterNumber === "number" &&
      Number.isFinite(entry.reader.chapterNumber),
  );
  const percent = entry
    ? chapterAware
      ? Math.max(0, Math.min(100, entry.progress))
      : media.total > 0
        ? Math.max(0, Math.min(100, (entry.progress / media.total) * 100))
        : 0
    : 0;
  const caption = entry ? progressCaption(media, entry) : "";
  const creator = (media.creator ?? "").trim();
  const shownCreator =
    creator === ""
      ? (media.source ?? "").trim()
      : creator.toLowerCase() === "manga source"
        ? ""
        : creator;
  const intent = titleIntentProps(media);
  return (
    <article className="media-card">
      <button
        className="cover-button"
        data-title-id={media.id}
        onClick={() => onOpen(media)}
        aria-label={"Open " + media.title}
        {...intent}
      >
        <Cover media={media} priority={priority} />
        {media.score && Number.isFinite(parseFloat(media.score)) && (
          <span className="score">
            <Star size={11} fill="currentColor" />
            {media.score}
          </span>
        )}

        {entry?.offline && (
          <span className="offline-cover">
            <Download size={13} />
          </span>
        )}
      </button>
      <div className="card-title-row">
        <button
          className="text-button card-title"
          title={media.title}
          onClick={() => onOpen(media)}
          {...intent}
        >
          {media.title}
        </button>
        {onAdd && (
          <button
            className={"icon-button add-bookmark " + (entry ? "saved" : "")}
            onClick={() => (entry ? onOpen(media) : onAdd(media))}
            aria-label={
              (entry ? t("Saved") : t("Save")) + " " + media.title
            }
          >
            <Bookmark size={16} fill={entry ? "currentColor" : "none"} />
          </button>
        )}
      </div>
      {(entry?.rating || onRate) && (
        <RatingStars
          value={entry?.rating}
          title={media.title}
          onRate={onRate}
        />
      )}
      <p className="card-creator">
        {t(kindLabels[media.kind])}
        {shownCreator ? " · " + shownCreator : ""}
      </p>
      <button
        className="button card-resume"
        aria-label={action + " " + media.title}
        {...preloadIntent(media)}
        onClick={() => app.resume(media)}
      >
        {["movie", "series", "anime"].includes(media.kind) ? (
          <Play size={15} />
        ) : (
          <BookOpen size={15} />
        )}
        {action}
      </button>
      {entry ? (
        <>
          <div className="progress-track">
            <span
              style={{
                width: percent + "%",
              }}
            />
          </div>
          <div className="progress-caption">
            {chapterAware ? (
              <span>{caption}</span>
            ) : (
              <>
                <span>
                  {media.unit === "%"
                    ? t("Read")
                    : entry.progress + " / " + media.total + " " + media.unit}
                </span>
                <span>{Math.round(percent)}%</span>
              </>
            )}
          </div>
        </>
      ) : null}
    </article>
  );
}
export function Empty({
  icon: Icon = BookOpen,
  title,
  body,
  children,
}: {
  icon?: typeof BookOpen;
  title: string;
  body: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="empty">
      <div className="empty-illustration" aria-hidden="true">
        <Mascot />
      </div>
      <div className="empty-icon">
        <Icon size={30} />
      </div>
      <h3>{title}</h3>
      <p>{body}</p>
      {children}
    </div>
  );
}
export function SignIn({
  message = "Sign in to join the conversation.",
}: {
  message?: string;
}) {
  const app = useApp();
  const t = translator(app.prefs.language);
  return (
    <div className="signin-note">
      <span>♡</span>
      <div>
        <strong>{t("A little hello goes a long way")}</strong>
        <p>
          {t(message)} {t("Your library is always yours, account or not.")}
        </p>
      </div>
      <a
        className="button primary"
        href={
          "/auth/signin?return_to=" +
          encodeURIComponent(location.pathname + location.search)
        }
        target="_top"
      >
        {t("Sign in")} <ArrowUpRight size={16} />
      </a>
    </div>
  );
}
