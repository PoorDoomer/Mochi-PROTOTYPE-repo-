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
  subtitleSyncStageLabel,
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
  return (
    <section
      id="player-options"
      ref={panelRef}
      className="player-panel"
      role="dialog"
      aria-label={
        panel === "audio"
          ? "Audio options"
          : panel === "subtitles"
            ? "Subtitle options"
            : "Player settings"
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
              ? audio.length + " selectable tracks"
              : panel === "subtitles"
                ? embeddedTracks.length +
                  subtitleTracks.length +
                  " available tracks"
                : "Speed · quality · player"}
          </span>
          <h3>
            {panel === "audio"
              ? "Audio"
              : panel === "subtitles"
                ? "Subtitles"
                : "Playback settings"}
          </h3>
        </div>
        <button aria-label="Close player options" onClick={closePanel}>
          <X size={20} />
        </button>
      </header>
      <div className="player-panel-body">
        {panel === "audio" && (
          <>
            {audio.length > 0 ? (
              <div role="radiogroup" aria-label="Audio track">
                {audio.map((t) => (
                  <button
                    key={t.id}
                    role="radio"
                    aria-checked={t.id === audioId}
                    className="player-choice"
                    onClick={() => chooseAudio(t.id)}
                  >
                    <span>
                      <strong>
                        {languageName(t.language) ||
                          t.name ||
                          `Track ${t.id + 1}`}
                      </strong>
                      <small>
                        {[
                          t.name &&
                          t.name !== t.language &&
                          t.name !== languageName(t.language)
                            ? t.name
                            : "",
                          t.codec?.toUpperCase() || "",
                        ]
                          .filter(Boolean)
                          .join(" · ") || "Original audio"}
                      </small>
                    </span>
                    {t.id === audioId && <Check size={19} />}
                  </button>
                ))}
              </div>
            ) : (
              <div className="player-info">
                <Headphones size={24} />
                <strong>
                  {native.enabled
                    ? native.info
                      ? "This file has no audio track"
                      : native.loading
                        ? "Finding audio…"
                        : "Audio unavailable"
                    : "Stream audio"}
                </strong>
                <p>
                  {native.enabled
                    ? native.info
                      ? "Choose another file or source for sound."
                      : "Audio could not be inspected yet. Retry playback or choose another player."
                    : "Sound uses the stream’s default track. This stream does not expose selectable audio languages to this browser."}
                </p>
              </div>
            )}
            {native.loading && (
              <p role="status" className="player-panel-note">
                Preparing your audio…
              </p>
            )}
            {native.info?.converted && (
              <p className="player-panel-note">
                Audio converted on your device. Original video quality is
                preserved.
              </p>
            )}
            <div className="player-panel-divider" />
            <p className="player-panel-note">
              No sound? Unmute and check your device volume. For unsupported
              surround formats, try VLC or mpv.
            </p>
            <button
              className="player-link"
              onClick={() => setPanel("settings")}
            >
              Choose another player <ChevronRight size={16} />
            </button>
          </>
        )}
        {panel === "subtitles" && (
          <>
            <div role="radiogroup" aria-label="Subtitle track">
              <button
                role="radio"
                aria-checked={!selectedSubtitle && embeddedSubtitle === -1}
                className="player-choice"
                onClick={() => chooseEmbedded(-1)}
              >
                <span>
                  <strong>Off</strong>
                  <small>Just the picture</small>
                </span>
                {!selectedSubtitle && embeddedSubtitle === -1 && (
                  <Check size={19} />
                )}
              </button>
              {embeddedTracks.map((t) => (
                <button
                  key={t.id}
                  role="radio"
                  aria-checked={embeddedSubtitle === t.id && !selectedSubtitle}
                  className="player-choice"
                  onClick={() => chooseEmbedded(t.id)}
                >
                  <span>
                    <strong>{t.name}</strong>
                    <small>Included with this stream</small>
                  </span>
                  {embeddedSubtitle === t.id && !selectedSubtitle && (
                    <Check size={19} />
                  )}
                </button>
              ))}
              {subtitleTracks.map((t, i) => (
                <button
                  key={t.url + i}
                  role="radio"
                  aria-checked={selectedSubtitle === t.url}
                  className="player-choice"
                  onClick={() => {
                    chooseEmbedded(-1);
                    onSubtitle?.(t.url);
                  }}
                >
                  <span>
                    <strong>
                      {languageName(t.lang || "") ||
                        t.label ||
                        `Track ${i + 1}`}
                    </strong>
                    <small>{t.label || "From your subtitle addons"}</small>
                  </span>
                  {selectedSubtitle === t.url && <Check size={19} />}
                </button>
              ))}
            </div>
            {subtitleLoading && (
              <p role="status" className="player-panel-note">
                Loading subtitles…
              </p>
            )}
            {subtitleError && (
              <p role="alert" className="player-panel-note">
                {subtitleError}{" "}
                <button
                  className="player-link"
                  onClick={() => onSubtitle?.(selectedSubtitle)}
                >
                  Retry subtitles
                </button>
              </p>
            )}
            {subtitleScan === "looking" && (
              <p role="status" className="player-panel-note">
                Checking subtitle sources…
              </p>
            )}
            {subtitleScan === "failed" && (
              <p role="status" className="player-panel-note">
                Some subtitle sources didn’t respond.{" "}
                <button className="player-link" onClick={retrySubtitleScan}>
                  Try again
                </button>
              </p>
            )}
            {subtitleScan === "idle" &&
              !subtitleTracks.length &&
              !embeddedTracks.length && (
                <p className="player-panel-note">
                  No subtitles supplied for this title yet. Add a subtitle addon
                  in Sources to find more languages.
                </p>
              )}
            {syncAvailable && (
              <div className="subtitle-sync" aria-label="OpenSubtitles Sync">
                <div className="subtitle-sync-head">
                  <span className="subtitle-sync-title">
                    <Sparkles size={15} /> OpenSubtitles Sync
                  </span>
                  <small>Automatic timing</small>
                </div>
                {syncingSubtitle ? (
                  <div className="subtitle-sync-status" role="status">
                    <span
                      className="media-loading-spinner"
                      aria-hidden="true"
                    />
                    <span>{subtitleSyncStageLabel(syncProgress)}</span>
                    {onCancelSync && (
                      <button
                        type="button"
                        className="player-link"
                        onClick={onCancelSync}
                      >
                        Cancel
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
                            <strong>Synced with OpenSubtitles</strong>
                            <small>
                              {summary.shiftLabel} · {summary.confidence}%
                              match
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
                              : "Low confidence — check that the subtitles line up with the dialogue."}
                          </p>
                        )}
                        {onRevertSubtitleSync && (
                          <button
                            type="button"
                            className="player-link"
                            onClick={onRevertSubtitleSync}
                          >
                            Revert to original timing
                          </button>
                        )}
                      </>
                    );
                  })()
                ) : (
                  <>
                    <p className="player-panel-note subtitle-sync-note">
                      {canSyncSubtitle
                        ? "Match this subtitle's timing to the video audio automatically."
                        : selectedSubtitle
                          ? "Wait for the subtitle to finish loading to sync its timing."
                          : embeddedTracks.length
                            ? "Choose a downloadable subtitle track to sync timing."
                            : "Choose a subtitle track above to sync its timing."}
                    </p>
                    {canSyncSubtitle && onSyncSubtitle && (
                      <button
                        type="button"
                        className="player-action subtitle-sync-button"
                        onClick={onSyncSubtitle}
                      >
                        <Sparkles size={15} /> Sync with OpenSubtitles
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
                        <RefreshCw size={13} /> Try again
                      </button>
                    )}
                  </p>
                )}
              </div>
            )}
            <div className="player-panel-divider" />
            {onSecondarySubtitleChange && subtitleTracks.length > 0 && (
              <label className="player-setting">
                Secondary subtitle (dual subtitles)
                <select
                  aria-label="Secondary subtitle"
                  value={secondarySubtitle}
                  onChange={(event) =>
                    onSecondarySubtitleChange(event.target.value)
                  }
                >
                  <option value="">Off</option>
                  {subtitleTracks.map((track, index) => (
                    <option key={track.url} value={track.url}>
                      {languageName(track.lang || "") ||
                        track.label ||
                        `Track ${index + 1}`}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="player-setting-label" htmlFor="subtitle-offset">
              Subtitle timing{" "}
              <small>Positive values show subtitles later.</small>
            </label>
            <div className="player-offset">
              <button
                aria-label="Show subtitles half a second earlier"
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
                aria-label="Subtitle timing offset"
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
              <span>seconds</span>
              <button
                aria-label="Show subtitles half a second later"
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
                Reset
              </button>
            </div>
            {subtitleStyle && onSubtitleStyleChange && (
              <div className="subtitle-style-panel">
                <div className="player-panel-divider" />
                <label className="player-setting-label">
                  Subtitle appearance
                </label>
                <div className="subtitle-style-grid">
                  <label>
                    Size
                    <select
                      aria-label="Subtitle size"
                      value={String(subtitleStyle.size)}
                      onChange={(event) =>
                        onSubtitleStyleChange({
                          ...subtitleStyle,
                          size: Number(event.target.value),
                        })
                      }
                    >
                      <option value="0.8">Small</option>
                      <option value="1">Default</option>
                      <option value="1.25">Large</option>
                      <option value="1.5">Extra large</option>
                    </select>
                  </label>
                  <label>
                    Color
                    <select
                      aria-label="Subtitle color"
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
                          {color.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Position
                    <select
                      aria-label="Subtitle position"
                      value={String(subtitleStyle.position)}
                      onChange={(event) =>
                        onSubtitleStyleChange({
                          ...subtitleStyle,
                          position: Number(event.target.value),
                        })
                      }
                    >
                      <option value="4">Low</option>
                      <option value="10">Standard</option>
                      <option value="20">High</option>
                    </select>
                  </label>
                  <label>
                    Outline
                    <select
                      aria-label="Subtitle outline"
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
                      <option value="strong">Strong</option>
                      <option value="soft">Soft</option>
                      <option value="none">None</option>
                    </select>
                  </label>
                  <label>
                    Background
                    <select
                      aria-label="Subtitle background"
                      value={subtitleStyle.background}
                      onChange={(event) =>
                        onSubtitleStyleChange({
                          ...subtitleStyle,
                          background: event.target.value,
                        })
                      }
                    >
                      <option value="rgba(8, 6, 12, 0)">None</option>
                      <option value="rgba(8, 6, 12, 0.55)">Soft box</option>
                      <option value="rgba(0, 0, 0, 0.86)">Solid box</option>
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
              Playback speed
              <select
                aria-label="Playback speed"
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
                    {s === 1 ? "Normal · 1×" : `${s}×`}
                  </option>
                ))}
              </select>
            </label>
            {onAudioEnhancementChange && (
              <label className="player-setting">
                Audio enhancement
                <select
                  aria-label="Audio enhancement"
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
                        {AUDIO_ENHANCEMENTS[key].label}
                      </option>
                    ),
                  )}
                </select>
              </label>
            )}
            {audioEnhancement !== "off" && (
              <p className="player-panel-note">
                {AUDIO_ENHANCEMENTS[audioEnhancement].description}
              </p>
            )}
            {onVideoShaderChange && (
              <label className="player-setting">
                Video effect
                <select
                  aria-label="Video effect"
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
                        {VIDEO_SHADERS[key].label}
                      </option>
                    ),
                  )}
                </select>
              </label>
            )}
            {videoShader !== "off" && (
              <p className="player-panel-note">
                {VIDEO_SHADERS[videoShader].description}
              </p>
            )}
            <label className="player-setting">
              Quality
              <select
                aria-label="Video quality limit"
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
                <option value="auto">Auto · fit this device</option>
                <option value="data-saver">Save data · up to 360p</option>
                <option value="stable">Smoothness · larger buffer</option>
                <option value="720p">Up to 720p</option>
                <option value="1080p">Up to 1080p</option>
              </select>
            </label>
            {!adaptiveService &&
              !["hls.js", "Shaka DASH"].includes(playback.engine) && (
                <p className="player-panel-note">
                  Original source quality. Choose another stream to change
                  resolution.
                </p>
              )}
            <label className="player-setting">
              Watch with
              <select
                aria-label="Video player"
                value={player}
                onChange={(e) => {
                  const value = e.target.value as typeof player;
                  setPlayer(value);
                  app.setPrefs({ player: value });
                }}
              >
                <option value="mochi">Mochi Player</option>
                <option value="native">Browser controls</option>
                <option value="mpv">mpv · desktop</option>
                <option value="vlc">VLC · desktop</option>
              </select>
            </label>
            {(player === "mpv" || player === "vlc") && (
              <button
                className="player-action"
                onClick={() =>
                  external().catch((e) => setExternalError(e.message))
                }
              >
                <ExternalLink size={16} /> Open {player}
              </button>
            )}
            <div className="player-panel-divider" />
            <button
              className="player-link"
              aria-label="Playback diagnostics"
              aria-expanded={diagnostics}
              onClick={() => {
                setDiagnostics(!diagnostics);
                closePanel();
              }}
            >
              <Activity size={16} /> Playback health <ChevronRight size={16} />
            </button>
            <p className="player-panel-note player-shortcuts">
              Space / K · Play or pause
              <br />← / → · Seek 10 seconds &nbsp; M · Mute &nbsp; F ·
              Fullscreen
            </p>
          </>
        )}
      </div>
    </section>
  );
}
