import { useApp } from "../core/Store";
import { Clock, BookOpen, Heart, Flame } from "lucide-react";
import { Empty } from "../components/ui";
import { translator } from "../core/i18n";
export function Statistics() {
  const app = useApp(),
    t = translator(app.prefs.language),
    sessions = app.workspace.history,
    today = new Date().toISOString().slice(0, 10),
    seconds = sessions.reduce((s, h) => s + h.seconds, 0),
    todayMinutes = Math.floor(
      sessions
        .filter((h) => h.startedAt.startsWith(today))
        .reduce((s, h) => s + h.seconds, 0) / 60,
    );
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    d.setUTCDate(d.getUTCDate() - 6 + i);
    const key = d.toISOString().slice(0, 10);
    return {
      key,
      label: d.toLocaleDateString(undefined, { weekday: "short" }),
      minutes: Math.round(
        sessions
          .filter((h) => h.startedAt.startsWith(key))
          .reduce((s, h) => s + h.seconds, 0) / 60,
      ),
    };
  });
  return (
    <>
      <div className="intro-banner">
        <div>
          <span className="eyebrow">{t("EVERY LITTLE CHAPTER COUNTS")}</span>
          <h2>{t("Your story, over time.")}</h2>
          <p>
            {t(
              "Reading time counts while a reader is open and visible. Your history stays yours.",
            )}
          </p>
        </div>
        <Clock size={52} />
      </div>
      <div className="stat-cards">
        <article>
          <BookOpen />
          <strong>
            {app.entries.filter((e) => e.shelf === "Completed").length}
          </strong>
          <span>{t("Completed works")}</span>
        </article>
        <article>
          <Clock />
          <strong>{Math.floor(seconds / 60)} min</strong>
          <span>{t("Reading time")}</span>
        </article>
        <article>
          <Heart />
          <strong>{app.entries.filter((e) => e.favorite).length}</strong>
          <span>{t("Favorites")}</span>
        </article>
        <article>
          <Flame />
          <strong>
            {new Set(sessions.map((s) => s.startedAt.slice(0, 10))).size}
          </strong>
          <span>{t("Days with a story")}</span>
        </article>
      </div>
      <section className="settings-section">
        <h2>{t("A gentle daily goal")}</h2>
        <label className="row">
          <input
            type="checkbox"
            checked={app.workspace.goal.enabled}
            onChange={(e) =>
              app.setWorkspace({
                goal: { ...app.workspace.goal, enabled: e.target.checked },
              })
            }
          />{" "}
          {t("Enable a reading goal")}
        </label>
        <label>
          {t("Minutes per day")}
          <input
            aria-label={t("Daily reading goal")}
            type="number"
            min="1"
            max="240"
            value={app.workspace.goal.minutes}
            onChange={(e) =>
              app.setWorkspace({
                goal: {
                  ...app.workspace.goal,
                  minutes: Math.max(
                    1,
                    Math.min(240, Number(e.target.value) || 1),
                  ),
                },
              })
            }
          />
        </label>
        {app.workspace.goal.enabled && (
          <p>
            {todayMinutes} / {app.workspace.goal.minutes} minutes today{" "}
            <progress
              aria-label="Today’s reading goal"
              value={todayMinutes}
              max={app.workspace.goal.minutes}
            />
          </p>
        )}
        <div className="reading-week">
          {days.map((d) => (
            <div key={d.key}>
              <span>{d.label}</span>
              <i
                className="bar"
                style={{ height: Math.max(4, Math.min(120, d.minutes * 3)) }}
              />
              <small>{d.minutes}m</small>
            </div>
          ))}
        </div>
      </section>
      <section className="settings-section">
        <h2>{t("Reading history")}</h2>
        {sessions.length ? (
          [...sessions]
            .reverse()
            .slice(0, 100)
            .map((s) => (
              <div className="setting-row" key={s.id}>
                <div>
                  <strong>{s.title}</strong>
                  <p>
                    {new Date(s.startedAt).toLocaleString()} ·{" "}
                    {Math.max(1, Math.round(s.seconds / 60))} min
                  </p>
                </div>
                <button
                  className="button"
                  disabled={!app.entries.some((e) => e.media.id === s.mediaId)}
                  onClick={() =>
                    app.resume(
                      app.entries.find((e) => e.media.id === s.mediaId)!.media,
                    )
                  }
                >
                  {t("Continue")}
                </button>
              </div>
            ))
        ) : (
          <Empty
            icon={Clock}
            title={t("A little history will grow here")}
            body={t("Open a reader and spend a moment with a story.")}
          />
        )}
      </section>
    </>
  );
}
