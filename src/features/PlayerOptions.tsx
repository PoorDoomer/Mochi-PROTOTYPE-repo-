import type { RefObject } from "react";
import {
  X,
  Check,
  ChevronRight,
  Minus,
  Plus,
  Headphones,
  ExternalLink,
  Activity,
  Sparkles,
  RefreshCw,
} from "lucide-react";
import { useApp } from "../core/Store";
import { translator } from "../core/i18n";
import type { Preferences } from "../core/types";
import type { PlaybackQuality } from "../core/playback";
import type { PlaybackState } from "./PlaybackSession";
import type { DesktopMediaInfo } from "./useDesktopMedia";
import { languageName } from "./trackLabels";
import {
  SUBTITLE_COLORS,
  type SubtitleStyle,
} from "../core/player/subtitle-style";
import {
  AUDIO_ENHANCEMENTS,
  type AudioEnhancement,
} from "../core/player/audio-master";
import {
  VIDEO_SHADERS,
  type VideoShaderPreset,
} from "../core/player/video-shaders";
import {
  describeSubtitleSync,
  type SubtitleSyncProgress,
  type SubtitleSyncResult,
} from "../core/desktopBridge";
type Panel = "audio" | "subtitles" | "settings";
interface OptionsProps {
  panel: Panel;
  panelRef: RefObject<HTMLElement | null>;
  closePanel: () => void;
  setPanel: (panel: Panel) => void;
  audio: { id: number; name: string; language: string; codec?: string }[];
  audioId: number;
  native: { enabled: boolean; loading: boolean; info: DesktopMediaInfo | null };
  chooseAudio: (id: number) => void;
  chooseEmbedded: (id: number) => void;
  embeddedSubtitle: number;
  embeddedTracks: { id: number; name: string }[];
  subtitleTracks: { url: string; lang?: string; label?: string }[];
  selectedSubtitle: string;
  onSubtitle?: (url: string) => void;
  subtitleScan: "idle" | "looking" | "failed";
  retrySubtitleScan?: () => void;
  subtitleLoading: boolean;
  subtitleError: string;
  subtitleStyle?: SubtitleStyle;
  onSubtitleStyleChange?: (style: SubtitleStyle) => void;
  secondarySubtitle?: string;
  onSecondarySubtitleChange?: (url: string) => void;
  audioEnhancement?: AudioEnhancement;
  onAudioEnhancementChange?: (value: AudioEnhancement) => void;
  videoShader?: VideoShaderPreset;
  onVideoShaderChange?: (value: VideoShaderPreset) => void;
  syncAvailable?: boolean;
  canSyncSubtitle?: boolean;
  syncingSubtitle?: boolean;
  syncProgress?: SubtitleSyncProgress | null;
  syncError?: string;
  syncedSubtitle?: SubtitleSyncResult | null;
  onSyncSubtitle?: () => void;
  onCancelSync?: () => void;
  onRevertSubtitleSync?: () => void;
  speed: number;
  setSpeed: (speed: number) => void;
  videoRef: RefObject<HTMLVideoElement | null>;
  quality: PlaybackQuality;
  playback: PlaybackState;
  adaptiveService: boolean;
  player: Preferences["player"];
  setPlayer: (player: Preferences["player"]) => void;
  external: () => Promise<void>;
  setExternalError: (error: string) => void;
  diagnostics: boolean;
  setDiagnostics: (value: boolean) => void;
}
export function PlayerOptions({
  panel,
  panelRef,
  closePanel,
  setPanel,
  audio,
  audioId,
  native,
  chooseAudio,
  chooseEmbedded,
  embeddedSubtitle,
  embeddedTracks,
  subtitleTracks,
  selectedSubtitle,
  onSubtitle,
  subtitleScan,
  retrySubtitleScan,
  subtitleLoading,
  subtitleError,
  subtitleStyle,
  onSubtitleStyleChange,
  secondarySubtitle = "",
  onSecondarySubtitleChange,
  audioEnhancement = "off",
  onAudioEnhancementChange,
  videoShader = "off",
  onVideoShaderChange,
  syncAvailable = false,
  canSyncSubtitle = false,
  syncingSubtitle = false,
  syncProgress = null,
  syncError = "",
  syncedSubtitle = null,
  onSyncSubtitle,
  onCancelSync,
  onRevertSubtitleSync,
  speed,
  setSpeed,
  videoRef,
  quality,
  playback,
  adaptiveService,
  player,
  setPlayer,
  external,
  setExternalError,
  diagnostics,
  setDiagnostics,
}: OptionsProps) {
  const app = useApp();
  const t = translator(app.prefs.language);
  const syncStageLabel = (update: SubtitleSyncProgress | null) => {
    if (!update) return t("Preparing subtitle sync…");
    const percent =
      typeof update.progress === "number" && Number.isFinite(update.progress)
        ? " " + Math.round(Math.max(0, Math.min(1, update.progress)) * 100) + "%"
        : "";
    switch (update.stage) {
      case "preparing":
        return (
          (update.detail ? t(update.detail) : t("Preparing video")) +
          "…" +
          percent
        );
      case "listening":
        return t("Listening for speech…") + percent;
      case "uploading":
        return t("Sending to OpenSubtitles…");
      case "matching":
        return t("Matching subtitle timing…") + percent;
      case "finishing":
        return t("Finishing synced subtitle…");
      default:
        return t("Syncing subtitles…");
    }
  };
  const syncShiftLabel = (result: SubtitleSyncResult) => {
    const shiftMs = Math.round(Number(result.shiftMs) || 0);
    const seconds = (Math.abs(shiftMs) / 1000).toFixed(
      Math.abs(shiftMs) < 10000 ? 1 : 0,
    );
    const scale = Number(result.transform?.scale ?? 1) || 1;
    const stretch =
      Math.abs(scale - 1) > 0.001
        ? t(", {scale}× timing rate", { scale: scale.toFixed(3) })
        : "";
    return Math.abs(shiftMs) < 50
      ? t("Timing already aligned")
      : `${shiftMs > 0 ? "+" : "−"}${t("{seconds}s shift", { seconds })}` +
          stretch;
  };
  return (
    <section
      id="player-options"
      ref={panelRef}
      className="player-panel"
      role="dialog"
      aria-label={
        panel === "audio"
          ? t("Audio options")
          : panel === "subtitles"
            ? t("Subtitle options")
            : t("Player settings")
      }
      onKeyDown={(e) => {
        if (
          ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key) &&
          (e.target as HTMLElement).getAttribute("role") === "radio"
        ) {
          e.preventDefault();
          const options = Array.from(
            (e.target as HTMLElement)
              .closest("[role=radiogroup]")!
              .querySelectorAll<HTMLButtonElement>(
                "[role=radio]:not(:disabled)",
              ),
          );
          const current = options.indexOf(e.target as HTMLButtonElement);
          const step = e.key === "ArrowUp" || e.key === "ArrowLeft" ? -1 : 1;
          const next =
            options[(current + step + options.length) % options.length];
          next?.focus();
          next?.click();
        }
        if (e.key === "Escape") {
          e.stopPropagation();
          closePanel();
        }
      }}
    >
      <header className="player-panel-heading">
        <div>
          <span className="player-eyebrow">
            {panel === "audio"
              ? t("{count} selectable tracks", { count: audio.length })
              : panel === "subtitles"
                ? t("{count} available tracks", {
                    count: embeddedTracks.length + subtitleTracks.length,
                  })
                : t("Speed · quality · player")}
          </span>
          <h3>
            {panel === "audio"
              ? t("Audio")
              : panel === "subtitles"
                ? t("Subtitles")
                : t("Playback settings")}
          </h3>
        </div>
        <button aria-label={t("Close player options")} onClick={closePanel}>
          <X size={20} />
        </button>
      </header>
      <div className="player-panel-body">
        {panel === "audio" && (
          <>
            {audio.length > 0 ? (
              <div role="radiogroup" aria-label={t("Audio track")}>
                {audio.map((track) => (
                  <button
                    key={track.id}
                    role="radio"
                    aria-checked={track.id === audioId}
                    className="player-choice"
                    onClick={() => chooseAudio(track.id)}
                  >
                    <span>
                      <strong>
                        {languageName(track.language) ||
                          track.name ||
                          t("Track {number}", { number: track.id + 1 })}
                      </strong>
                      <small>
                        {[
                          track.name &&
                          track.name !== track.language &&
                          track.name !== languageName(track.language)
                            ? track.name
                            : "",
                          track.codec?.toUpperCase() || "",
                        ]
                          .filter(Boolean)
                          .join(" · ") || t("Original audio")}
                      </small>
                    </span>
                    {track.id === audioId && <Check size={19} />}
                  </button>
                ))}
              </div>
            ) : (
              <div className="player-info">
                <Headphones size={24} />
                <strong>
                  {native.enabled
                    ? native.info
                      ? t("This file has no audio track")
                      : native.loading
                        ? t("Finding audio…")
                        : t("Audio unavailable")
                    : t("Stream audio")}
                </strong>
                <p>
                  {native.enabled
                    ? native.info
                      ? t("Choose another file or source for sound.")
                      : t(
                          "Audio could not be inspected yet. Retry playback or choose another player.",
                        )
                    : t(
                        "Sound uses the stream’s default track. This stream does not expose selectable audio languages to this browser.",
                      )}
                </p>
              </div>
            )}
            {native.loading && (
              <p role="status" className="player-panel-note">
                {t("Preparing your audio…")}
              </p>
            )}
            {native.info?.converted && (
              <p className="player-panel-note">
                {t(
                  "Audio converted on your device. Original video quality is preserved.",
                )}
              </p>
            )}
            <div className="player-panel-divider" />
            <p className="player-panel-note">
              {t(
                "No sound? Unmute and check your device volume. For unsupported surround formats, try VLC or mpv.",
              )}
            </p>
            <button
              className="player-link"
              onClick={() => setPanel("settings")}
            >
              {t("Choose another player")} <ChevronRight size={16} />
            </button>
          </>
        )}
        {panel === "subtitles" && (
          <>
            <div role="radiogroup" aria-label={t("Subtitle track")}>
              <button
                role="radio"
                aria-checked={!selectedSubtitle && embeddedSubtitle === -1}
                className="player-choice"
                onClick={() => chooseEmbedded(-1)}
              >
                <span>
                  <strong>{t("Off")}</strong>
                  <small>{t("Just the picture")}</small>
                </span>
                {!selectedSubtitle && embeddedSubtitle === -1 && (
                  <Check size={19} />
                )}
              </button>
              {embeddedTracks.map((track) => (
                <button
                  key={track.id}
                  role="radio"
                  aria-checked={
                    embeddedSubtitle === track.id && !selectedSubtitle
                  }
                  className="player-choice"
                  onClick={() => chooseEmbedded(track.id)}
                >
                  <span>
                    <strong>{track.name}</strong>
                    <small>{t("Included with this stream")}</small>
                  </span>
                  {embeddedSubtitle === track.id && !selectedSubtitle && (
                    <Check size={19} />
                  )}
                </button>
              ))}
              {subtitleTracks.map((track, i) => (
                <button
                  key={track.url + i}
                  role="radio"
                  aria-checked={selectedSubtitle === track.url}
                  className="player-choice"
                  onClick={() => {
                    chooseEmbedded(-1);
                    onSubtitle?.(track.url);
                  }}
                >
                  <span>
                    <strong>
                      {languageName(track.lang || "") ||
                        track.label ||
                        t("Track {number}", { number: i + 1 })}
                    </strong>
                    <small>
                      {track.label || t("From your subtitle addons")}
                    </small>
                  </span>
                  {selectedSubtitle === track.url && <Check size={19} />}
                </button>
              ))}
            </div>
            {subtitleLoading && (
              <p role="status" className="player-panel-note">
                {t("Loading subtitles…")}
              </p>
            )}
            {subtitleError && (
              <p role="alert" className="player-panel-note">
                {subtitleError}{" "}
                <button
                  className="player-link"
                  onClick={() => onSubtitle?.(selectedSubtitle)}
                >
                  {t("Retry subtitles")}
                </button>
              </p>
            )}
            {subtitleScan === "looking" && (
              <p role="status" className="player-panel-note">
                {t("Checking subtitle sources…")}
              </p>
            )}
            {subtitleScan === "failed" && (
              <p role="status" className="player-panel-note">
                {t("Some subtitle sources didn’t respond.")}{" "}
                <button className="player-link" onClick={retrySubtitleScan}>
                  {t("Try again")}
                </button>
              </p>
            )}
            {subtitleScan === "idle" &&
              !subtitleTracks.length &&
              !embeddedTracks.length && (
                <p className="player-panel-note">
                  {t(
                    "No subtitles supplied for this title yet. Add a subtitle addon in Sources to find more languages.",
                  )}
                </p>
              )}
            {syncAvailable && (
              <div
                className="subtitle-sync"
                aria-label={t("OpenSubtitles Sync")}
              >
                <div className="subtitle-sync-head">
                  <span className="subtitle-sync-title">
                    <Sparkles size={15} /> {t("OpenSubtitles Sync")}
                  </span>
                  <small>{t("Automatic timing")}</small>
                </div>
                {syncingSubtitle ? (
                  <div className="subtitle-sync-status" role="status">
                    <span
                      className="media-loading-spinner"
                      aria-hidden="true"
                    />
                    <span>{syncStageLabel(syncProgress)}</span>
                    {onCancelSync && (
                      <button
                        type="button"
                        className="player-link"
                        onClick={onCancelSync}
                      >
                        {t("Cancel")}
                      </button>
                    )}
                  </div>
                ) : syncedSubtitle ? (
                  (() => {
                    const summary = describeSubtitleSync(syncedSubtitle);
                    const warnings = (syncedSubtitle.warnings || []).filter(
                      (warning) => warning?.message,
                    );
                    return (
                      <>
                        <p
                          className={
                            "subtitle-sync-result " + summary.quality
                          }
                          role="status"
                        >
                          <Check size={16} />
                          <span>
                            <strong>{t("Synced with OpenSubtitles")}</strong>
                            <small>
                              {t("{shift} · {confidence}% match", {
                                shift: syncShiftLabel(syncedSubtitle),
                                confidence: summary.confidence,
                              })}
                            </small>
                          </span>
                        </p>
                        {(summary.quality === "low" || warnings.length > 0) && (
                          <p
                            className="player-panel-note subtitle-sync-warning"
                            role="note"
                          >
                            {warnings.length
                              ? warnings
                                  .map((warning) => warning.message)
                                  .join(" ")
                              : t(
                                  "Low confidence — check that the subtitles line up with the dialogue.",
                                )}
                          </p>
                        )}
                        {onRevertSubtitleSync && (
                          <button
                            type="button"
                            className="player-link"
                            onClick={onRevertSubtitleSync}
                          >
                            {t("Revert to original timing")}
                          </button>
                        )}
                      </>
                    );
                  })()
                ) : (
                  <>
                    <p className="player-panel-note subtitle-sync-note">
                      {canSyncSubtitle
                        ? t(
                            "Match this subtitle's timing to the video audio automatically.",
                          )
                        : selectedSubtitle
                          ? t(
                              "Wait for the subtitle to finish loading to sync its timing.",
                            )
                          : embeddedTracks.length
                            ? t(
                                "Choose a downloadable subtitle track to sync timing.",
                              )
                            : t(
                                "Choose a subtitle track above to sync its timing.",
                              )}
                    </p>
                    {canSyncSubtitle && onSyncSubtitle && (
                      <button
                        type="button"
                        className="player-action subtitle-sync-button"
                        onClick={onSyncSubtitle}
                      >
                        <Sparkles size={15} /> {t("Sync with OpenSubtitles")}
                      </button>
                    )}
                  </>
                )}
                {syncError && !syncingSubtitle && (
                  <p
                    className="player-panel-note subtitle-sync-error"
                    role="alert"
                  >
                    {syncError}{" "}
                    {canSyncSubtitle && onSyncSubtitle && (
                      <button
                        type="button"
                        className="player-link"
                        onClick={onSyncSubtitle}
                      >
                        <RefreshCw size={13} /> {t("Try again")}
                      </button>
                    )}
                  </p>
                )}
              </div>
            )}
            <div className="player-panel-divider" />
            {onSecondarySubtitleChange && subtitleTracks.length > 0 && (
              <label className="player-setting">
                {t("Secondary subtitle (dual subtitles)")}
                <select
                  aria-label={t("Secondary subtitle")}
                  value={secondarySubtitle}
                  onChange={(event) =>
                    onSecondarySubtitleChange(event.target.value)
                  }
                >
                  <option value="">{t("Off")}</option>
                  {subtitleTracks.map((track, index) => (
                    <option key={track.url} value={track.url}>
                      {languageName(track.lang || "") ||
                        track.label ||
                        t("Track {number}", { number: index + 1 })}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="player-setting-label" htmlFor="subtitle-offset">
              {t("Subtitle timing")}{" "}
              <small>{t("Positive values show subtitles later.")}</small>
            </label>
            <div className="player-offset">
              <button
                aria-label={t("Show subtitles half a second earlier")}
                onClick={() =>
                  app.setPrefs({
                    subtitleOffset: Math.max(
                      -60,
                      app.prefs.subtitleOffset - 0.5,
                    ),
                  })
                }
              >
                <Minus size={16} />
              </button>
              <input
                id="subtitle-offset"
                aria-label={t("Subtitle timing offset")}
                type="number"
                min="-60"
                max="60"
                step="0.1"
                value={app.prefs.subtitleOffset}
                onChange={(e) => {
                  const raw = e.target.value.trim();
                  const next = raw === "" ? 0 : Number(raw);
                  if (!Number.isFinite(next)) return;
                  app.setPrefs({
                    subtitleOffset: Math.max(-60, Math.min(60, next)),
                  });
                }}
              />
              <span>{t("seconds")}</span>
              <button
                aria-label={t("Show subtitles half a second later")}
                onClick={() =>
                  app.setPrefs({
                    subtitleOffset: Math.min(
                      60,
                      app.prefs.subtitleOffset + 0.5,
                    ),
                  })
                }
              >
                <Plus size={16} />
              </button>
              <button
                className="player-link"
                onClick={() => app.setPrefs({ subtitleOffset: 0 })}
              >
                {t("Reset")}
              </button>
            </div>
            {subtitleStyle && onSubtitleStyleChange && (
              <div className="subtitle-style-panel">
                <div className="player-panel-divider" />
                <label className="player-setting-label">
                  {t("Subtitle appearance")}
                </label>
                <div className="subtitle-style-grid">
                  <label>
                    {t("Size")}
                    <select
                      aria-label={t("Subtitle size")}
                      value={String(subtitleStyle.size)}
                      onChange={(event) =>
                        onSubtitleStyleChange({
                          ...subtitleStyle,
                          size: Number(event.target.value),
                        })
                      }
                    >
                      <option value="0.8">{t("Small")}</option>
                      <option value="1">{t("Default")}</option>
                      <option value="1.25">{t("Large")}</option>
                      <option value="1.5">{t("Extra large")}</option>
                    </select>
                  </label>
                  <label>
                    {t("Color")}
                    <select
                      aria-label={t("Subtitle color")}
                      value={subtitleStyle.color}
                      onChange={(event) =>
                        onSubtitleStyleChange({
                          ...subtitleStyle,
                          color: event.target.value,
                        })
                      }
                    >
                      {SUBTITLE_COLORS.map((color) => (
                        <option key={color.value} value={color.value}>
                          {t(color.label)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    {t("Position")}
                    <select
                      aria-label={t("Subtitle position")}
                      value={String(subtitleStyle.position)}
                      onChange={(event) =>
                        onSubtitleStyleChange({
                          ...subtitleStyle,
                          position: Number(event.target.value),
                        })
                      }
                    >
                      <option value="4">{t("Low")}</option>
                      <option value="10">{t("Standard")}</option>
                      <option value="20">{t("High")}</option>
                    </select>
                  </label>
                  <label>
                    {t("Outline")}
                    <select
                      aria-label={t("Subtitle outline")}
                      value={
                        subtitleStyle.outline === "none"
                          ? "none"
                          : subtitleStyle.outline.startsWith("0 1px")
                            ? "soft"
                            : "strong"
                      }
                      onChange={(event) => {
                        const value = event.target.value;
                        onSubtitleStyleChange({
                          ...subtitleStyle,
                          outline:
                            value === "none"
                              ? "none"
                              : value === "soft"
                                ? "0 1px 2px rgba(0,0,0,.8)"
                                : "0 2px 6px rgba(0,0,0,.95), 0 1px 2px rgba(0,0,0,.9)",
                        });
                      }}
                    >
                      <option value="strong">{t("Strong")}</option>
                      <option value="soft">{t("Soft")}</option>
                      <option value="none">{t("None")}</option>
                    </select>
                  </label>
                  <label>
                    {t("Background")}
                    <select
                      aria-label={t("Subtitle background")}
                      value={subtitleStyle.background}
                      onChange={(event) =>
                        onSubtitleStyleChange({
                          ...subtitleStyle,
                          background: event.target.value,
                        })
                      }
                    >
                      <option value="rgba(8, 6, 12, 0)">{t("None")}</option>
                      <option value="rgba(8, 6, 12, 0.55)">
                        {t("Soft box")}
                      </option>
                      <option value="rgba(0, 0, 0, 0.86)">
                        {t("Solid box")}
                      </option>
                    </select>
                  </label>
                </div>
              </div>
            )}
          </>
        )}
        {panel === "settings" && (
          <>
            <label className="player-setting">
              {t("Playback speed")}
              <select
                aria-label={t("Playback speed")}
                value={speed}
                onChange={(e) => {
                  const value = Number(e.target.value);
                  setSpeed(value);
                  app.setPrefs({ videoSpeed: value });
                  if (videoRef.current) videoRef.current.playbackRate = value;
                }}
              >
                {[0.5, 0.75, 1, 1.25, 1.5, 2].map((s) => (
                  <option value={s} key={s}>
                    {s === 1 ? t("Normal · 1×") : `${s}×`}
                  </option>
                ))}
              </select>
            </label>
            {onAudioEnhancementChange && (
              <label className="player-setting">
                {t("Audio enhancement")}
                <select
                  aria-label={t("Audio enhancement")}
                  value={audioEnhancement}
                  onChange={(event) =>
                    onAudioEnhancementChange(
                      event.target.value as AudioEnhancement,
                    )
                  }
                >
                  {(Object.keys(AUDIO_ENHANCEMENTS) as AudioEnhancement[]).map(
                    (key) => (
                      <option key={key} value={key}>
                        {t(AUDIO_ENHANCEMENTS[key].label)}
                      </option>
                    ),
                  )}
                </select>
              </label>
            )}
            {audioEnhancement !== "off" && (
              <p className="player-panel-note">
                {t(AUDIO_ENHANCEMENTS[audioEnhancement].description)}
              </p>
            )}
            {onVideoShaderChange && (
              <label className="player-setting">
                {t("Video effect")}
                <select
                  aria-label={t("Video effect")}
                  value={videoShader}
                  onChange={(event) =>
                    onVideoShaderChange(
                      event.target.value as VideoShaderPreset,
                    )
                  }
                >
                  {(Object.keys(VIDEO_SHADERS) as VideoShaderPreset[]).map(
                    (key) => (
                      <option key={key} value={key}>
                        {t(VIDEO_SHADERS[key].label)}
                      </option>
                    ),
                  )}
                </select>
              </label>
            )}
            {videoShader !== "off" && (
              <p className="player-panel-note">
                {t(VIDEO_SHADERS[videoShader].description)}
              </p>
            )}
            <label className="player-setting">
              {t("Quality")}
              <select
                aria-label={t("Video quality limit")}
                value={quality}
                disabled={
                  playback.phase === "error" ||
                  (!adaptiveService &&
                    !["hls.js", "Shaka DASH"].includes(playback.engine))
                }
                onChange={(e) =>
                  app.setPrefs({
                    videoQuality: e.target.value as PlaybackQuality,
                  })
                }
              >
                <option value="auto">{t("Auto · fit this device")}</option>
                <option value="data-saver">
                  {t("Save data · up to 360p")}
                </option>
                <option value="stable">
                  {t("Smoothness · larger buffer")}
                </option>
                <option value="720p">{t("Up to 720p")}</option>
                <option value="1080p">{t("Up to 1080p")}</option>
              </select>
            </label>
            {!adaptiveService &&
              !["hls.js", "Shaka DASH"].includes(playback.engine) && (
                <p className="player-panel-note">
                  {t(
                    "Original source quality. Choose another stream to change resolution.",
                  )}
                </p>
              )}
            <label className="player-setting">
              {t("Watch with")}
              <select
                aria-label={t("Video player")}
                value={player}
                onChange={(e) => {
                  const value = e.target.value as typeof player;
                  setPlayer(value);
                  app.setPrefs({ player: value });
                }}
              >
                <option value="mochi">{t("Mochi Player")}</option>
                <option value="native">{t("Browser controls")}</option>
                <option value="mpv">{t("mpv · desktop")}</option>
                <option value="vlc">{t("VLC · desktop")}</option>
              </select>
            </label>
            {(player === "mpv" || player === "vlc") && (
              <button
                className="player-action"
                onClick={() =>
                  external().catch((e) => setExternalError(e.message))
                }
              >
                <ExternalLink size={16} /> {t("Open {player}", { player })}
              </button>
            )}
            <div className="player-panel-divider" />
            <button
              className="player-link"
              aria-label={t("Playback diagnostics")}
              aria-expanded={diagnostics}
              onClick={() => {
                setDiagnostics(!diagnostics);
                closePanel();
              }}
            >
              <Activity size={16} /> {t("Playback health")}{" "}
              <ChevronRight size={16} />
            </button>
            <p className="player-panel-note player-shortcuts">
              {t("Space / K · Play or pause")}
              <br />
              {t("← / → · Seek 10 seconds")} &nbsp; {t("M · Mute")} &nbsp;{" "}
              {t("F · Fullscreen")}
            </p>
          </>
        )}
      </div>
    </section>
  );
}
