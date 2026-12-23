import { useApp } from "../core/Store";
import { Clock, BookOpen, Heart, Flame } from "lucide-react";
import { Empty } from "../components/ui";
import { translator } from "../core/i18n";
import { mediaFromHistory } from "../core/history";
import { catalog } from "../core/catalog";
function dayKey(value: Date | string) {
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return "";
  return (
    date.getFullYear() +
    "-" +
    String(date.getMonth() + 1).padStart(2, "0") +
    "-" +
    String(date.getDate()).padStart(2, "0")
  );
}
export function Statistics() {
  const app = useApp(),
    t = translator(app.prefs.language),
    sessions = app.workspace.history,
    today = dayKey(new Date()),
    seconds = sessions.reduce((s, h) => s + h.seconds, 0),
    todayMinutes = Math.floor(
      sessions
        .filter((h) => dayKey(h.startedAt) === today)
        .reduce((s, h) => s + h.seconds, 0) / 60,
    );
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() - 6 + i);
    const key = dayKey(d);
    return {
      key,
      label: d.toLocaleDateString(app.prefs.language || undefined, {
        weekday: "short",
      }),
      minutes: Math.round(
        sessions
          .filter((h) => dayKey(h.startedAt) === key)
          .reduce((s, h) => s + h.seconds, 0) / 60,
      ),
    };
  });
  function sessionMedia(mediaId: string) {
    const entry = app.entries.find((e) => e.media.id === mediaId)?.media;
    if (entry) return entry;
    const visit = app.history.find((h) => h.mediaId === mediaId);
    if (visit) return mediaFromHistory(visit);
    return catalog.find((m) => m.id === mediaId);
  }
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
          <strong>
            {t("{minutes} min", {
              minutes: Math.floor(seconds / 60),
            })}
          </strong>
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
            {
              new Set(
                sessions
                  .map((s) => dayKey(s.startedAt))
                  .filter(Boolean),
              ).size
            }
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
            {t("{done} / {goal} minutes today", {
              done: todayMinutes,
              goal: app.workspace.goal.minutes,
            })}{" "}
            <progress
              aria-label={t("Today’s reading goal")}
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
              <small>
                {t("{minutes} min", { minutes: d.minutes })}
              </small>
            </div>
          ))}
        </div>
      </section>
      <section className="settings-section">
        <h2>{t("Reading sessions")}</h2>
        {sessions.length ? (
          [...sessions]
            .reverse()
            .slice(0, 100)
            .map((s) => {
              const media = sessionMedia(s.mediaId);
              return (
                <div className="setting-row" key={s.id}>
                  <div>
                    <strong>{s.title}</strong>
                    <p>
                      {new Date(s.startedAt).toLocaleString()} ·{" "}
                      {t("{minutes} min", {
                        minutes: Math.max(1, Math.round(s.seconds / 60)),
                      })}
                    </p>
                  </div>
                  {media ? (
                    <button
                      className="button"
                      onClick={() => app.resume(media)}
                    >
                      {t("Continue")}
                    </button>
                  ) : (
                    <span className="muted">
                      {t("Not available on this device")}
                    </span>
                  )}
                </div>
              );
            })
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
