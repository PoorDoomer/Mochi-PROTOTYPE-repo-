import { Bookmark, Check, Heart, Star } from "lucide-react";
import { useApp } from "../core/Store";
import { RatingStars } from "./EntryActions";
import type { Media, Rating } from "../core/types";

/**
 * Shared end-of-chapter / end-of-book loop. Rating, favoriting and completion
 * never navigate away from the reader; only the explicit primary/secondary
 * actions move the reader forward or back.
 */
export function ReaderEndCard({
  kind,
  media,
  title,
  heading,
  subheading,
  completed,
  onComplete,
  primary,
  secondary,
  showCommentsHint = false,
}: {
  kind: "chapter" | "book";
  media?: Media;
  title?: string;
  heading?: string;
  subheading?: string;
  completed: boolean;
  onComplete: () => void;
  primary?: { label: string; onClick: () => void; disabled?: boolean; title?: string };
  secondary?: { label: string; onClick: () => void };
  showCommentsHint?: boolean;
}) {
  const app = useApp();
  const mediaId = media?.id;
  const saved = mediaId
    ? app.entries.find((entry) => entry.media.id === mediaId)
    : undefined;
  const visit = mediaId
    ? app.history.find((item) => item.mediaId === mediaId)
    : undefined;
  const rating = (saved?.rating ?? visit?.rating) as Rating | undefined;
  const favorite = Boolean(saved?.favorite);
  const displayTitle = title || media?.title || "this title";

  return (
    <section
      className={`reader-end-card reader-end-${kind}`}
      aria-label={kind === "chapter" ? "End of chapter" : "End of book"}
      data-reader-end={kind}
      data-completed={completed ? "1" : "0"}
    >
      <span className="reader-end-bloom" aria-hidden="true">
        🌸
      </span>
      <h2>
        {heading ||
          (kind === "chapter" ? "A chapter well spent" : "The last page")}
      </h2>
      {subheading && <p className="reader-end-sub">{subheading}</p>}
      <div className="reader-end-actions">
        {primary && (
          <button
            type="button"
            className="button primary"
            disabled={primary.disabled}
            title={primary.title}
            onClick={primary.onClick}
          >
            {primary.label}
          </button>
        )}
        {secondary && (
          <button type="button" className="button" onClick={secondary.onClick}>
            {secondary.label}
          </button>
        )}
      </div>
      <div className="reader-end-loop" role="group" aria-label="Finish and rate">
        <button
          type="button"
          className="button reader-end-complete"
          aria-pressed={completed}
          onClick={() => {
            if (!completed) onComplete();
          }}
          disabled={completed}
        >
          <Check size={15} aria-hidden="true" />
          {completed
            ? kind === "chapter"
              ? "Chapter complete"
              : "Book finished"
            : kind === "chapter"
              ? "Mark chapter read"
              : "Finish book"}
        </button>
        {mediaId ? (
          <RatingStars
            value={rating}
            title={displayTitle}
            showLabel
            onRate={(next) => app.rate(mediaId, next)}
          />
        ) : (
          <span className="reader-end-rating" aria-hidden="true">
            <Star size={14} />
          </span>
        )}
        {saved ? (
          <button
            type="button"
            className={"button reader-end-favorite" + (favorite ? " is-favorite" : "")}
            aria-pressed={favorite}
            aria-label={
              favorite
                ? "Remove favorite " + displayTitle
                : "Add favorite " + displayTitle
            }
            onClick={() =>
              mediaId && app.update(mediaId, { favorite: !favorite })
            }
          >
            {favorite ? (
              <Heart size={15} fill="currentColor" aria-hidden="true" />
            ) : (
              <Heart size={15} aria-hidden="true" />
            )}
            {favorite ? "Favorited" : "Favorite"}
          </button>
        ) : media ? (
          <button
            type="button"
            className="button reader-end-save"
            onClick={() => app.add(media)}
          >
            <Bookmark size={15} aria-hidden="true" />
            Save to library
          </button>
        ) : null}
      </div>
      {showCommentsHint && (
        <p className="reader-end-hint">
          Share a thought below or keep reading at your own pace.
        </p>
      )}
    </section>
  );
}
