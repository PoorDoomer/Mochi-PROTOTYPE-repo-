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
export function Appearance() {
  const app = useApp();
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
          <h2>Make yourself at home</h2>
          <p>
            Arrange your shelves, change the colors and choose how you like to
            read and watch.
          </p>
        </div>
      </div>
      <Customization />
      <section className="settings-section">
        <h2>Pick your atmosphere</h2>
        <p>Changes appear immediately on this device.</p>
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
                {title}
                {app.prefs.theme === key && <Check size={16} />}
              </strong>
              <span>{subtitle}</span>
            </button>
          ))}
        </div>
      </section>
      <div className="settings-columns">
        <section className="settings-section">
          <h2>Your library, your way</h2>
          <div className="setting-row">
            <div>
              <strong>Default layout</strong>
              <p>A shelf of covers or a tidy list.</p>
            </div>
            <div className="view-toggle">
              <button
                aria-label="Default grid layout"
                className={app.prefs.layout === "grid" ? "active" : ""}
                onClick={() => app.setPrefs({ layout: "grid" })}
              >
                <Grid2X2 size={17} />
              </button>
              <button
                aria-label="Default list layout"
                className={app.prefs.layout === "list" ? "active" : ""}
                onClick={() => app.setPrefs({ layout: "list" })}
              >
                <List size={17} />
              </button>
            </div>
          </div>
          <div className="setting-row">
            <div>
              <strong>Room to breathe</strong>
              <p>Choose how much fits on screen.</p>
            </div>
            <select
              value={app.prefs.density}
              aria-label="Content density"
              onChange={(e) =>
                app.setPrefs({
                  density: e.target.value as typeof app.prefs.density,
                })
              }
            >
              <option value="comfortable">Comfortable</option>
              <option value="compact">Compact</option>
            </select>
          </div>
          <div className="setting-row">
            <div>
              <strong>Interface text size</strong>
              <p>A little easier on the eyes.</p>
            </div>
            <div className="row">
              <input
                type="range"
                min="14"
                max="19"
                value={app.prefs.fontSize}
                aria-label="Interface font size"
                onChange={(e) =>
                  app.setPrefs({ fontSize: Number(e.target.value) })
                }
              />
              <span>{app.prefs.fontSize}px</span>
            </div>
          </div>
        </section>
        <section className="settings-section">
          <h2>The little details</h2>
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
                <strong>{title}</strong>
                <p>{body}</p>
              </div>
              <button
                role="switch"
                aria-checked={!!app.prefs[key as keyof typeof app.prefs]}
                aria-label={title}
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
          Saved automatically on this device. Your taste, remembered ♡
        </span>
        <button
          className="button"
          onClick={() => {
            app.setPrefs(defaults);
            app.toast("Back to our cozy defaults.");
          }}
        >
          <RotateCcw size={15} />
          Reset appearance
        </button>
      </div>
      <div className="settings-columns">
        <section className="settings-section">
          <h2>A little extra personality</h2>
          <div className="setting-row">
            <div>
              <strong>Your accent</strong>
              <p>A personal tint for borders, focus and decorations.</p>
            </div>
            <input
              aria-label="Custom accent color"
              type="color"
              value={app.prefs.accent || "#b66b92"}
              onChange={(e) => app.setPrefs({ accent: e.target.value })}
            />
          </div>
          <div className="setting-row">
            <div>
              <strong>Soft corners</strong>
              <p>From tidy corners to pillowy cards.</p>
            </div>
            <input
              aria-label="Card roundness"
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
            Restore theme accent & corners
          </button>
        </section>
        <section className="settings-section">
          <h2>Your favorite player</h2>
          <label className="field-label">
            Default video player
            <select
              aria-label="Default video player"
              value={app.prefs.player}
              onChange={(e) =>
                app.setPrefs({
                  player: e.target.value as typeof app.prefs.player,
                })
              }
            >
              <option value="mochi">Mochi Player</option>
              <option value="native">Browser controls</option>
              <option value="mpv">mpv · installed on desktop</option>
              <option value="vlc">VLC · installed on desktop</option>
            </select>
          </label>
          <p>
            Switch players while watching. Desktop can launch installed mpv and
            VLC; direct HTTPS streams and local files are supported. Browsers
            use Mochi or their native controls.
          </p>
        </section>
      </div>
      {typeof window !== "undefined" &&
        (isMobile() || !!window.mochiDesktop) && (
          <section className="settings-section">
            <details className="advanced-connection" open={isMobile()}>
              <summary>Advanced connection settings</summary>
              <h2>Your connected Mochi home</h2>
              <p>
                Native mobile clients bundle the interface and readers. Connect
                them to an HTTPS Mochi instance for discovery and the shared
                forum. Browser and desktop normally use their own API.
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
                    app.toast("Backend saved. Reload to connect.");
                  } catch {
                    app.toast("Use a valid HTTPS Mochi backend URL.");
                  }
                }}
              >
                <input
                  aria-label="Mochi backend URL"
                  type="url"
                  value={backend}
                  onChange={(e) => setBackend(e.target.value)}
                  required
                />
                <button className="button">Save backend</button>
                <button
                  type="button"
                  className="button"
                  onClick={() => {
                    localStorage.removeItem("mochi.apiOrigin");
                    setBackend(isMobile() ? hostedOrigin : location.origin);
                    app.toast("Default backend restored. Reload to connect.");
                  }}
                >
                  Use default
                </button>
              </form>
              {isMobile() && hostedOrigin && (
                <a
                  className="text-link"
                  href={apiOrigin() + "/community"}
                  target="_blank"
                  rel="noreferrer"
                >
                  Open your shared forum & sign in →
                </a>
              )}
            </details>
          </section>
        )}
    </>
  );
}
