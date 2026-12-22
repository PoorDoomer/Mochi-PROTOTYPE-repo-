import {
  Bookmark,
  BookmarkCheck,
  BookOpen,
  Check,
  Play,
  Star,
} from "lucide-react";
import { useApp } from "../core/Store";
import { RATINGS, isRating } from "../core/history";
import { actionLabel } from "../core/journeys";
import { translator } from "../core/i18n";
import type { Media, Rating } from "../core/types";

/**
 * Personal 1-5 stars. This is the reader's own verdict and is stored as
 * `rating` — it never touches `media.score` (the third-party catalogue score).
 */
export function RatingStars({
  value,
  title,
  onRate,
  showLabel = false,
}: {
  value?: Rating;
  title: string;
  onRate?: (rating: Rating | null) => void;
  showLabel?: boolean;
}) {
  const app = useApp();
  const t = translator(app.prefs.language);
  const current = isRating(value) ? value : undefined;
  if (!onRate)
    return current ? (
      <span
        className="rating row"
        role="img"
        aria-label={"You rated " + title + " " + current + " of 5"}
        style={{ flexWrap: "wrap", gap: 3 }}
      >
        {RATINGS.map((n) => (
          <Star
            key={n}
            size={13}
            aria-hidden="true"
            fill={current >= n ? "currentColor" : "none"}
          />
        ))}
        <span className="muted">{current}/5</span>
      </span>
    ) : null;
  return (
    <div
      className="rating row"
      role="group"
      aria-label={"Your rating for " + title}
      style={{ flexWrap: "wrap", gap: 2 }}
    >
      {RATINGS.map((n) => (
        <button
          key={n}
          type="button"
          className="text-button"
          aria-label={"Rate " + title + " " + n + " of 5"}
          aria-pressed={current === n}
          onClick={() => onRate(current === n ? null : n)}
        >
          <Star
            size={15}
            aria-hidden="true"
            fill={current && current >= n ? "currentColor" : "none"}
          />
        </button>
      ))}
      {current ? (
        <button
          type="button"
          className="text-link"
          aria-label={"Clear rating for " + title}
          onClick={() => onRate(null)}
        >
          {current}/5 · Clear
        </button>
      ) : showLabel ? (
        <span className="muted">{t("Not rated")}</span>
      ) : null}
    </div>
  );
}

/**
 * Save-to-library + rating controls for a title page. Self-contained: reads the
 * store by `media.id`, so a caller only needs `<EntryActions media={media} />`.
 */
export function EntryActions({
  media,
  onSave,
  onRate,
  onContinue,
}: {
  media: Media;
  onSave?: (media: Media) => void;
  onRate?: (mediaId: string, rating: Rating | null) => void;
  onContinue?: (media: Media) => void;
}) {
  const app = useApp();
  const t = translator(app.prefs.language);
  const entry = app.entries.find((e) => e.media.id === media.id);
  const visit = app.history.find((h) => h.mediaId === media.id);
  const rating = entry?.rating ?? visit?.rating;
  const save = onSave ?? app.add;
  const rate = onRate ?? app.rate;
  const metadataOnly = actionLabel(media, entry) === "Find editions";
  return (
    <div
      className="detail-actions entry-actions"
      role="group"
      aria-label={"Library and rating for " + media.title}
      style={{ flexWrap: "wrap" }}
    >
      <button
        type="button"
        className="button"
        aria-pressed={!!entry}
        onClick={() => {
          if (entry) app.navigate("/library?q=" + encodeURIComponent(media.title));
          else save(media);
        }}
      >
        {entry ? <BookmarkCheck size={16} /> : <Bookmark size={16} />}
        {entry ? t("In your library") : t("Save to library")}
      </button>
      {onContinue && (
        <button
          type="button"
          className="button primary"
          onClick={() => onContinue(media)}
        >
          {metadataOnly ? <BookOpen size={16} /> : <Play size={16} />}
          {metadataOnly ? t("Find editions") : t("Continue")}
        </button>
      )}
      <RatingStars
        value={rating}
        title={media.title}
        showLabel
        onRate={(next) => rate(media.id, next)}
      />
      {entry && rating ? (
        <span className="muted" style={{ fontSize: "0.7rem" }}>
          <Check size={13} aria-hidden="true" />{" "}
          {t("Saved with your rating")}
        </span>
      ) : null}
    </div>
  );
}
