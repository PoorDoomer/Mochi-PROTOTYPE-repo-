import { useEffect, useState } from "react";
import {
  mediaArtwork,
  mediaBackdrop,
  preloadMediaArtwork,
  safeArtworkUrl,
  type ArtworkMedia,
} from "../core/artwork";
import { useApp } from "../core/Store";
import { translator } from "../core/i18n";

/**
 * Stremio-style loading artwork: full-bleed blurred backdrop with the title's
 * transparent logo centered over it, plus a quiet progress line. Falls back to
 * a cover card or typographic title when a source supplies no logo.
 */
export function MediaLoadingScreen({
  media,
  label,
  variant = "reader",
  compact = false,
  className = "",
  onCancel,
}: {
  media?: Partial<ArtworkMedia> | null;
  label: string;
  variant?: "reader" | "player";
  compact?: boolean;
  className?: string;
  onCancel?: () => void;
}) {
  const app = useApp();
  const t = translator(app.prefs.language);
  const artwork = mediaArtwork(media);
  const backdrop = mediaBackdrop(media);
  const coverUrl = safeArtworkUrl(media?.cover);
  const cover = !artwork.logo && coverUrl ? coverUrl : undefined;
  const [failedLogo, setFailedLogo] = useState("");
  const [failedBackdrop, setFailedBackdrop] = useState("");
  const logo = artwork.logo && artwork.logo !== failedLogo ? artwork.logo : "";
  const background = backdrop && backdrop !== failedBackdrop ? backdrop : "";
  const poster =
    !logo && cover && cover !== failedBackdrop ? cover : undefined;
  const title = media?.title || t("Mochi");

  useEffect(() => {
    setFailedLogo("");
    setFailedBackdrop("");
    preloadMediaArtwork(media);
  }, [media?.logo, media?.background, media?.cover]);

  return (
    <div
      className={
        "media-loading-screen media-loading-" +
        variant +
        (compact ? " is-compact" : "") +
        (className ? " " + className : "")
      }
      role="status"
      aria-live="polite"
      aria-label={label}
      aria-busy="true"
      data-has-logo={logo ? "true" : "false"}
    >
      {background && (
        <div className="media-loading-backdrop" aria-hidden="true">
          <img
            key={background}
            src={background}
            alt=""
            decoding="async"
            fetchPriority="high"
            onError={() => setFailedBackdrop(background)}
          />
        </div>
      )}
      <div className="media-loading-scrim" aria-hidden="true" />
      <div className="media-loading-center">
        <div className="media-loading-art">
          {logo ? (
            <img
              key={logo}
              className="media-loading-logo"
              src={logo}
              alt=""
              decoding="async"
              fetchPriority="high"
              onError={() => setFailedLogo(logo)}
            />
          ) : poster ? (
            <img
              key={poster}
              className="media-loading-poster"
              src={poster}
              alt=""
              decoding="async"
              fetchPriority="high"
              onError={() => setFailedBackdrop(poster)}
            />
          ) : null}
          {!logo && (
            <span className="media-loading-wordmark">
              <span className="media-loading-heart" aria-hidden="true">
                ♡
              </span>
              <span className="media-loading-title">{title}</span>
            </span>
          )}
        </div>
        <div className="media-loading-progress">
          <span className="media-loading-spinner" aria-hidden="true" />
          <span className="media-loading-label">{label}</span>
        </div>
        {onCancel && (
          <button
            type="button"
            className="button media-loading-cancel"
            onClick={onCancel}
          >
            {t("Cancel")}
          </button>
        )}
      </div>
    </div>
  );
}
