import { useRef, useState } from "react";
import { useApp } from "../core/Store";
import {
  exportJson,
  validateSnapshot,
  emptyWorkspace,
} from "../core/workspace";
import { defaults } from "../core/storage";
import { translator } from "../core/i18n";
const sections = ["continue", "picks", "community", "sources"];
export function Customization() {
  const app = useApp(),
    t = translator(app.prefs.language),
    [name, setName] = useState(""),
    input = useRef<HTMLInputElement>(null);
  return (
    <section className="settings-section">
      <h2>{t("Your home, arranged by you")}</h2>
      <label>
        {t("Cover size")}
        <select
          aria-label={t("Cover size")}
          value={app.prefs.cardSize}
          onChange={(e) => app.setPrefs({ cardSize: e.target.value as any })}
        >
          {[
            ["small", "Small"],
            ["medium", "Medium"],
            ["large", "Large"],
          ].map(([value, label]) => (
            <option key={value} value={value}>
              {t(label)}
            </option>
          ))}
        </select>
      </label>
      <label>
        {t("Mochi companion")}
        <select
          aria-label={t("Mochi companion")}
          value={app.prefs.mascotStyle}
          onChange={(e) => app.setPrefs({ mascotStyle: e.target.value as any })}
        >
          <option value="cat">{t("Sleepy cat")}</option>
          <option value="bunny">{t("Sakura bunny")}</option>
          <option value="mochi">{t("Happy mochi")}</option>
        </select>
      </label>
      <div className="home-arranger">
        {app.prefs.homeOrder.map((s, i) => (
          <div className="setting-row" key={s}>
            <label className="row">
              <input
                type="checkbox"
                checked={!app.prefs.hiddenHome.includes(s)}
                onChange={(e) =>
                  app.setPrefs({
                    hiddenHome: e.target.checked
                      ? app.prefs.hiddenHome.filter((x) => x !== s)
                      : [...app.prefs.hiddenHome, s],
                  })
                }
              />
              {t(
                s === "continue"
                  ? "Continue reading"
                  : s === "picks"
                    ? "Mochi's picks"
                    : s === "community"
                      ? "Community"
                      : "Sources",
              )}
            </label>
            <div className="row">
              <button
                className="icon-button"
                aria-label={"Move " + s + " up"}
                disabled={!i}
                onClick={() => {
                  const a = [...app.prefs.homeOrder];
                  [a[i - 1], a[i]] = [a[i], a[i - 1]];
                  app.setPrefs({ homeOrder: a });
                }}
              >
                ↑
              </button>
              <button
                className="icon-button"
                aria-label={"Move " + s + " down"}
                disabled={i === sections.length - 1}
                onClick={() => {
                  const a = [...app.prefs.homeOrder];
                  [a[i + 1], a[i]] = [a[i], a[i + 1]];
                  app.setPrefs({ homeOrder: a });
                }}
              >
                ↓
              </button>
            </div>
          </div>
        ))}
      </div>
      <div className="filter-bar">
        <input
          aria-label={t("Appearance preset name")}
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={80}
          placeholder={t("Name your mood")}
        />
        <button
          className="button"
          disabled={!name.trim()}
          onClick={() => {
            app.setWorkspace((w) => ({
              ...w,
              presets: [
                ...w.presets.filter((p) => p.name !== name.trim()),
                {
                  id: crypto.randomUUID(),
                  name: name.trim(),
                  preferences: app.prefs,
                },
              ].slice(-20),
            }));
            setName("");
          }}
        >
          {t("Save appearance preset")}
        </button>
        <select
          aria-label={t("Appearance presets")}
          defaultValue=""
          onChange={(e) => {
            const p = app.workspace.presets.find(
              (p) => p.id === e.target.value,
            );
            if (p) app.setPrefs(p.preferences);
            e.target.value = "";
          }}
        >
          <option value="">{t("Apply a saved mood…")}</option>
          {app.workspace.presets.map((p) => (
            <option value={p.id} key={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <button
          className="button"
          onClick={() =>
            exportJson(
              { schemaVersion: 1, preferences: app.prefs },
              "mochi-appearance.json",
            )
          }
        >
          {t("Export appearance")}
        </button>
        <button className="button" onClick={() => input.current?.click()}>
          {t("Import appearance")}
        </button>
        <input
          hidden
          ref={input}
          type="file"
          accept=".json"
          aria-label={t("Import appearance file")}
          onChange={async (e) => {
            try {
              const f = e.target.files?.[0];
              if (!f) return;
              if (f.size > 100000) throw Error(t("Appearance file is too large."));
              const s = JSON.parse(await f.text());
              if (
                s.schemaVersion !== 1 ||
                !s.preferences ||
                !["sakura", "matcha", "lavender", "midnight"].includes(
                  s.preferences.theme,
                )
              )
                throw Error(t("Invalid appearance file."));
              const p = { ...defaults, ...s.preferences };
              if (
                !Array.isArray(p.homeOrder) ||
                p.homeOrder.length !== 4 ||
                new Set(p.homeOrder).size !== 4 ||
                p.homeOrder.some((x: string) => !sections.includes(x)) ||
                !Array.isArray(p.hiddenHome) ||
                p.hiddenHome.some((x: string) => !sections.includes(x)) ||
                !Number.isFinite(p.fontSize) ||
                p.fontSize < 14 ||
                p.fontSize > 19
              )
                throw Error(t("Invalid appearance values."));
              validateSnapshot({
                schemaVersion: 2,
                entries: [],
                preferences: p,
                addons: [],
                workspace: emptyWorkspace(),
                exportedAt: new Date().toISOString(),
              });
              app.setPrefs(p);
              app.toast(t("Your mood is restored ♡"));
            } catch (err) {
              app.toast((err as Error).message);
            } finally {
              e.target.value = "";
            }
          }}
        />
      </div>
    </section>
  );
}
