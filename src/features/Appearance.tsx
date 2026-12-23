import {
  Check,
  Grid2X2,
  List,
  RotateCcw,
  Download,
  Upload,
} from "lucide-react";
import { useApp } from "../core/Store";
import { defaults } from "../core/storage";

import { apiOrigin, isMobile, hostedOrigin } from "../core/platform";
import { useState } from "react";
import { Customization } from "./Customization";
import { interfaceLanguages, translator } from "../core/i18n";
import { normalizeInterfaceLanguage } from "../../shared/languages";
import { canWatchVideo } from "../core/nativeStreaming";
export function Appearance() {
  const app = useApp();
  const t = translator(app.prefs.language);
  const video = canWatchVideo();
  const language = normalizeInterfaceLanguage(app.prefs.language);
  const [backend, setBackend] = useState(apiOrigin());
  const themes = [
    [
      "sakura",
      "Sakura dreams",
      "Petal pink & warm cream",
      "#e4a3bc",
      "#faf3f5",
    ],
    [
      "matcha",
      "Matcha morning",
      "Sage green & soft sunlight",
      "#9eaf8d",
      "#f5f6ed",
    ],
    [
      "lavender",
      "Lavender skies",
      "Lilac & a little daydream",
      "#a897c6",
      "#f5f2fa",
    ],
    [
      "midnight",
      "Midnight manga",
      "A cozy little night mode",
      "#c6a6d4",
      "#292533",
    ],
  ] as const;
  return (
    <>
      <div className="intro-banner">
        {app.prefs.mascot && (
          <img src="/assets/sprouts-1.webp" alt="" width={100} height={100} />
        )}
        <div>
          <h2>{t("Make yourself at home")}</h2>
          <p>
            {video
              ? t(
                  "Arrange your shelves, change the colors and choose how you like to read and watch.",
                )
              : t(
                  "Arrange your shelves, change the colors and choose how you like to read.",
                )}
          </p>
        </div>
      </div>
      <section className="settings-section settings-language">
        <h2>{t("Language")}</h2>
        <p>{t("Choose the language for Mochi's buttons, pages and labels.")}</p>
        <div
          className="language-picker"
          role="group"
          aria-label={t("Interface language")}
        >
          {interfaceLanguages.map((item) => (
            <button
              key={item.code}
              type="button"
              className={
                "language-choice " + (language === item.code ? "selected" : "")
              }
              aria-pressed={language === item.code}
              onClick={() => app.setPrefs({ language: item.code })}
            >
              <strong>{item.label}</strong>
              {item.label !== item.englishLabel && (
                <span>{item.englishLabel}</span>
              )}
              {language === item.code && <Check size={15} />}
            </button>
          ))}
        </div>
        <p className="settings-hint">
          {t(
            "Mochi will also prioritize manga sources and chapters in this language when available.",
          )}
        </p>
        <p className="settings-hint">
          {t(
            "Interface language saves automatically and switches right away.",
          )}
        </p>
      </section>
      <Customization />
      <section className="settings-section">
        <h2>{t("Pick your atmosphere")}</h2>
        <p>{t("Changes appear immediately on this device.")}</p>
        <div className="theme-grid">
          {themes.map(([key, title, subtitle, color, bg]) => (
            <button
              key={key}
              className={
                "theme-card " + (app.prefs.theme === key ? "selected" : "")
              }
              aria-pressed={app.prefs.theme === key}
              onClick={() => app.setPrefs({ theme: key })}
            >
              <div className="theme-preview" style={{ background: bg }}>
                <span style={{ background: color }} />
                <div>
                  <i style={{ background: color }} />
                  <i />
                  <i />
                </div>
                <img
                  alt=""
                  width={66}
                  height={66}
                  src={
                    "/assets/sprouts-" +
                    { sakura: 5, midnight: 3, matcha: 2, lavender: 4 }[key] +
                    ".webp"
                  }
                />
              </div>
              <strong>
                {t(title)}
                {app.prefs.theme === key && <Check size={16} />}
              </strong>
              <span>{t(subtitle)}</span>
            </button>
          ))}
        </div>
      </section>
      <div className="settings-columns">
        <section className="settings-section">
          <h2>{t("Your library, your way")}</h2>
          <div className="setting-row">
            <div>
              <strong>{t("Default layout")}</strong>
              <p>{t("A shelf of covers or a tidy list.")}</p>
            </div>
            <div className="view-toggle">
              <button
                aria-label={t("Default grid layout")}
                className={app.prefs.layout === "grid" ? "active" : ""}
                onClick={() => app.setPrefs({ layout: "grid" })}
              >
                <Grid2X2 size={17} />
              </button>
              <button
                aria-label={t("Default list layout")}
                className={app.prefs.layout === "list" ? "active" : ""}
                onClick={() => app.setPrefs({ layout: "list" })}
              >
                <List size={17} />
              </button>
            </div>
          </div>
          <div className="setting-row">
            <div>
              <strong>{t("Room to breathe")}</strong>
              <p>{t("Choose how much fits on screen.")}</p>
            </div>
            <select
              value={app.prefs.density}
              aria-label={t("Content density")}
              onChange={(e) =>
                app.setPrefs({
                  density: e.target.value as typeof app.prefs.density,
                })
              }
            >
              <option value="comfortable">{t("Comfortable")}</option>
              <option value="compact">{t("Compact")}</option>
            </select>
          </div>
          <div className="setting-row">
            <div>
              <strong>{t("Interface text size")}</strong>
              <p>{t("A little easier on the eyes.")}</p>
            </div>
            <div className="row">
              <input
                type="range"
                min="14"
                max="19"
                value={app.prefs.fontSize}
                aria-label={t("Interface font size")}
                onChange={(e) =>
                  app.setPrefs({ fontSize: Number(e.target.value) })
                }
              />
              <span>{app.prefs.fontSize}px</span>
            </div>
          </div>
        </section>
        <section className="settings-section">
          <h2>{t("The little details")}</h2>
          {[
            ["hero", "A warm welcome", "Show the illustrated home banner."],
            [
              "mascot",
              "A little company",
              "Show companion stickers on shelves and discussions.",
            ],
            [
              "reducedMotion",
              "A quieter experience",
              "Reduce animations and transitions.",
            ],
          ].map(([key, title, body]) => (
            <div className="setting-row" key={key}>
              <div>
                <strong>{t(title)}</strong>
                <p>{t(body)}</p>
              </div>
              <button
                role="switch"
                aria-checked={!!app.prefs[key as keyof typeof app.prefs]}
                aria-label={t(title)}
                className={
                  "switch " +
                  (app.prefs[key as keyof typeof app.prefs] ? "on" : "")
                }
                onClick={() =>
                  app.setPrefs({
                    [key]: !app.prefs[key as keyof typeof app.prefs],
                  })
                }
              >
                <span />
              </button>
            </div>
          ))}
        </section>
      </div>
      <div className="settings-footer">
        <span>
          {t("Saved automatically on this device. Your taste, remembered ♡")}
        </span>
        <button
          className="button"
          onClick={() => {
            app.setPrefs({
              ...defaults,
              language: normalizeInterfaceLanguage(app.prefs.language),
            });
            app.toast(t("Back to our cozy defaults."));
          }}
        >
          <RotateCcw size={15} />
          {t("Reset appearance")}
        </button>
      </div>
      <div className="settings-columns">
        <section className="settings-section">
          <h2>{t("A little extra personality")}</h2>
          <div className="setting-row">
            <div>
              <strong>{t("Your accent")}</strong>
              <p>{t("A personal tint for borders, focus and decorations.")}</p>
            </div>
            <input
              aria-label={t("Custom accent color")}
              type="color"
              value={app.prefs.accent || "#b66b92"}
              onChange={(e) => app.setPrefs({ accent: e.target.value })}
            />
          </div>
          <div className="setting-row">
            <div>
              <strong>{t("Soft corners")}</strong>
              <p>{t("From tidy corners to pillowy cards.")}</p>
            </div>
            <input
              aria-label={t("Card roundness")}
              type="range"
              min="4"
              max="32"
              value={app.prefs.roundness}
              onChange={(e) =>
                app.setPrefs({ roundness: Number(e.target.value) })
              }
            />
          </div>
          <button
            className="text-link"
            onClick={() => app.setPrefs({ accent: "", roundness: 22 })}
          >
            {t("Restore theme accent & corners")}
          </button>
        </section>
        {video && (
          <section className="settings-section">
            <h2>{t("Your favorite player")}</h2>
            <label className="field-label">
              {t("Default video player")}
              <select
                aria-label={t("Default video player")}
                value={app.prefs.player}
                onChange={(e) =>
                  app.setPrefs({
                    player: e.target.value as typeof app.prefs.player,
                  })
                }
              >
                <option value="mochi">Mochi Player</option>
                <option value="native">{t("Browser controls")}</option>
                <option value="mpv">{t("mpv — installed on desktop")}</option>
                <option value="vlc">{t("VLC — installed on desktop")}</option>
              </select>
            </label>
            <p>
              {t(
                "Switch players while watching. Desktop can launch installed mpv and VLC; direct HTTPS streams and local files are supported. Browsers use Mochi or their native controls.",
              )}
            </p>
          </section>
        )}
      </div>
      {typeof window !== "undefined" &&
        (isMobile() || !!window.mochiDesktop) && (
          <section className="settings-section">
            <details className="advanced-connection" open={isMobile()}>
              <summary>{t("Advanced connection settings")}</summary>
              <h2>{t("Your connected Mochi home")}</h2>
              <p>
                {t(
                  "Native mobile clients bundle the interface and readers. Connect them to an HTTPS Mochi instance for discovery and the shared forum. Browser and desktop normally use their own API.",
                )}
              </p>
              <form
                className="backend-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  try {
                    const url = new URL(backend);
                    if (
                      url.protocol !== "https:" &&
                      url.origin !== location.origin
                    )
                      throw new Error();
                    localStorage.setItem("mochi.apiOrigin", url.origin);
                    app.toast(t("Backend saved. Reload to connect."));
                  } catch {
                    app.toast(t("Use a valid HTTPS Mochi backend URL."));
                  }
                }}
              >
                <input
                  aria-label={t("Mochi backend URL")}
                  type="url"
                  value={backend}
                  onChange={(e) => setBackend(e.target.value)}
                  required
                />
                <button className="button">{t("Save backend")}</button>
                <button
                  type="button"
                  className="button"
                  onClick={() => {
                    localStorage.removeItem("mochi.apiOrigin");
                    setBackend(isMobile() ? hostedOrigin : location.origin);
                    app.toast(t("Default backend restored. Reload to connect."));
                  }}
                >
                  {t("Use default")}
                </button>
              </form>
              {isMobile() && hostedOrigin && (
                <a
                  className="text-link"
                  href={apiOrigin() + "/community"}
                  target="_blank"
                  rel="noreferrer"
                >
                  {t("Open your shared forum & sign in →")}
                </a>
              )}
            </details>
          </section>
        )}
    </>
  );
}
