import { canWatchVideo, isVideoKind } from "../core/nativeStreaming";
import { useEffect, useMemo, useState } from "react";
import { Shuffle, Sparkles, Search } from "lucide-react";
import { useViewState, withParams } from "../core/navigation";
import { catalog } from "../core/catalog";
import { useApp } from "../core/Store";
import { MediaCard, kindLabels } from "../components/ui";
import {
  recommendations,
  appendRecommendations,
  inApp,
  type PickReason,
} from "../core/discovery";
import { MOOD_LENSES } from "../core/taste-engine";
import { discussionWork } from "../../shared/media-identity";
import { catalogItems } from "../providers/stremio";
import { searchProvider, api, addonCatalog } from "../providers";
import { mangaApi, mangaPath } from "../providers/manga";
import films from "../../shared/open-films.json";
import type { Media } from "../core/types";

type Section = { items: Media[]; failed: boolean };
export function DailyMix() {
  const app = useApp();
  const [count] = useState(() =>
    matchMedia("(max-width:760px)").matches ? 4 : 5,
  );
  const [day] = useViewState("mix-day", () =>
    new Date().toISOString().slice(0, 10),
  );
  const [seed, shuffle] = useViewState("mix-seed", 0);
  const [savedMode, setMode] = useViewState("mix-mode", "all");
  const canWatch = canWatchVideo();
  const mode = savedMode === "watch" && !canWatch ? "all" : savedMode;
  const [query, setQuery] = useViewState("mix-query", "");
  const [sources, setSources] = useViewState<Record<string, Section>>(
    "mix-sources",
    {},
  );
  const [retry, refresh] = useState(0);
  // A visit keeps its original signals. Saving a card won't shuffle the grid under a finger.
  const [profile] = useViewState("discover-signals", () => app.entries.slice());
  const [historyProfile] = useState(() => app.history.slice());
  const [mood, setMood] = useState("");
  const [seedMedia, setSeedMedia] = useState<Media | null>(null);
  const [rejected, setRejected] = useState<string[]>(() => {
    try {
      const saved = JSON.parse(
        localStorage.getItem("mochi.discovery.rejected") || "[]",
      );
      return Array.isArray(saved)
        ? saved.filter((v): v is string => typeof v === "string").slice(-200)
        : [];
    } catch {
      return [];
    }
  });
  const enabled = app.addons.filter((a) => a.enabled);
  const cinema = enabled.find((a) => a.id === "org.mochi.open-cinema");
  const movies = enabled.find((a) => a.id === "com.linvo.cinemeta");
  const top = movies?.catalogs.find(
    (c) => c.type === "movie" && c.id === "top",
  );
  const tasks = [
    "Manga",
    ...(canWatch ? ["Anime"] : []),
    "Books",
    ...(canWatch && movies && top ? ["Movies"] : []),
    "Papers",
  ];
  useEffect(() => {
    if (!app.online) return;
    const c = new AbortController();
    const { signal } = c;
    const mergeRows = (...groups: Media[][]) =>
      [
        ...new Map(
          groups.flat().map((m) => [m.id + "@" + m.source, m]),
        ).values(),
      ];
    const jobs: Record<string, () => Promise<Media[]>> = {
      Manga: async () => {
        const results = await Promise.allSettled([
          mangaApi<{ items: Media[] }>("mangafreak", "search", {}, signal),
          mangaApi<{ items: Media[] }>("asura", "search", {}, signal),
        ]);
        const rows = mergeRows(
          ...results.flatMap((result) =>
            result.status === "fulfilled" ? [result.value.items] : [],
          ),
        );
        if (!rows.length) throw new Error("No manga sources answered.");
        return rows;
      },
      ...(canWatch
        ? {
            Anime: async () =>
              (await searchProvider("anime", "", signal)).items,
          }
        : {}),
      Books: async () => {
        const results = await Promise.allSettled([
          api<{ items: Media[] }>("/books/public?q=", { signal }),
          api<{ items: Media[] }>("/catalogs?source=standardebooks&q=", {
            signal,
          }),
        ]);
        const rows = mergeRows(
          ...results.flatMap((result) =>
            result.status === "fulfilled" ? [result.value.items] : [],
          ),
        );
        if (!rows.length) throw new Error("No book sources answered.");
        return rows;
      },
      Papers: async () => {
        const results = await Promise.allSettled([
          api<{ items: Media[] }>("/catalogs?source=arxiv&q=", { signal }),
          api<{ items: Media[] }>("/catalogs?source=openalex&q=", { signal }),
        ]);
        const rows = mergeRows(
          ...results.flatMap((result) =>
            result.status === "fulfilled" ? [result.value.items] : [],
          ),
        );
        if (!rows.length) throw new Error("No paper sources answered.");
        return rows;
      },
    };
    if (canWatch && movies && top)
      jobs.Movies = () => addonCatalog(movies, top, "", signal);
    for (const [name, fetchItems] of Object.entries(jobs)) {
      if (sources[name]) continue;
      fetchItems()
        .then((rows) => {
          const items = rows
            .slice(0, 36)
            .filter((m) => m?.id && m.title && m.kind && Array.isArray(m.tags));
          if (!signal.aborted)
            setSources((v) => ({ ...v, [name]: { items, failed: false } }));
        })
        .catch(() => {
          if (!signal.aborted)
            setSources((v) => ({ ...v, [name]: { items: [], failed: true } }));
        });
    }
    return () => c.abort();
  }, [app.online, retry, movies, top]);
  const entries = useMemo(
    () => new Map(app.entries.map((e) => [e.media.id, e])),
    [app.entries],
  );
  const dayAnchor = useMemo(() => {
    const parsed = Date.parse(day + "T12:00:00Z");
    return Number.isFinite(parsed) ? parsed : Date.now();
  }, [day]);
  const recoOptions = useMemo(
    () => ({
      history: historyProfile,
      mood: mood || undefined,
      rejected,
      seedMedia,
      now: dayAnchor,
    }),
    [historyProfile, mood, rejected, seedMedia, dayAnchor],
  );
  const featured = useMemo(() => {
    const allowed = (m: Media) =>
      canWatch || !!m.localFile || !isVideoKind(m.kind);
    const titles = app.online
      ? [
          ...catalog,
          ...(canWatch && cinema
            ? catalogItems(
                films.map((f) => ({ ...f, poster: f.localPoster })),
                cinema,
                "movie",
              )
            : []),
        ].filter(allowed)
      : [
          ...catalog.filter(
            (m) =>
              allowed(m) &&
              (m.mangaSource === "mochi" || m.textUrl?.startsWith("/assets/")),
          ),
          ...profile
            .filter((e) => e.offline || e.media.localFile)
            .map((e) => e.media)
            .filter(allowed),
        ];
    return recommendations(titles, profile, day + "-" + seed, "", recoOptions);
  }, [profile, day, seed, cinema, app.online, canWatch, recoOptions]);
  const failed = tasks.filter((n) => sources[n]?.failed);
  const pending = app.online && tasks.some((n) => !sources[n]);
  const joined = useMemo(() => {
    const keys = new Set(featured.map((x) => discussionWork(x.media)));
    const tail = Object.keys(sources)
      .filter((name) => tasks.includes(name))
      .flatMap((n) => sources[n]?.items || [])
      .filter((m) => !keys.has(discussionWork(m)));
    return recommendations(tail, profile, day + "-" + seed, "", recoOptions);
  }, [featured, sources, profile, day, seed, movies, top, recoOptions]);
  const fits = (m: Media) =>
    (canWatch || !!m.localFile || !isVideoKind(m.kind)) &&
    (mode === "all" ||
      (mode === "read"
        ? ["book", "paper", "manga"].includes(m.kind) && inApp(m)
        : isVideoKind(m.kind)));
  const local = featured.filter((x) => fits(x.media));
  const [order, setOrder] = useViewState<{ key: string; picks: PickReason[] }>(
    "mix-order",
    { key: "", picks: [] },
  );
  const orderKey = [
    mode,
    seed,
    day,
    app.online,
    mood,
    seedMedia?.id || "",
    rejected.join(","),
  ].join(":");
  const tail = [
    ...(app.online ? joined.filter((x) => fits(x.media)) : []),
    ...local.slice(count),
  ];
  const extra =
    order.key === orderKey ? appendRecommendations(order.picks, tail) : tail;
  useEffect(() => {
    setOrder({ key: orderKey, picks: extra });
  }, [joined, featured, orderKey, count]);
  function dismiss(media: Media) {
    const key = discussionWork(media);
    setRejected((previous) => {
      const next = [...previous.filter((item) => item !== key), key].slice(
        -200,
      );
      try {
        localStorage.setItem("mochi.discovery.rejected", JSON.stringify(next));
      } catch {}
      return next;
    });
  }
  function moreLike(media: Media) {
    setSeedMedia(media);
    setMood("");
    setOrder({ key: "", picks: [] });
    setLimit(15);
    window.scrollTo({
      top: 0,
      behavior: app.prefs.reducedMotion ? "auto" : "smooth",
    });
  }
  function render(rows: typeof local) {
    return (
      <div className="media-grid library-grid mix-grid">
        {rows.map(({ media: m, reason }) => (
          <div key={m.id} className="mix-item">
            <MediaCard
              media={m}
              entry={entries.get(m.id)}
              onAdd={app.add}
              onOpen={
                m.mangaSource && m.sourceId
                  ? () =>
                      app.navigate(mangaPath(m.mangaSource!, m.sourceId!), {
                        focusTitle: m.id,
                      })
                  : app.setSelected
              }
            />
            <div className="mix-item-foot">
              <small>
                {reason === "Discover something new"
                  ? kindLabels[m.kind] + " · " + m.source
                  : reason}
              </small>
              <div className="mix-item-actions">
                <button
                  type="button"
                  className="text-link"
                  aria-label={"More like " + m.title}
                  onClick={() => moreLike(m)}
                >
                  More like this
                </button>
                <button
                  type="button"
                  className="text-link"
                  aria-label={"Not for me: " + m.title}
                  onClick={() => dismiss(m)}
                >
                  Not for me
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>
    );
  }
  const [limit, setLimit] = useViewState("mix-limit", 15);
  return (
    <>
      <form
        className="discover-search"
        onSubmit={(e) => {
          e.preventDefault();
          app.navigate(withParams("/search", { q: query.trim() }));
        }}
      >
        <Search size={19} />
        <input
          type="search"
          maxLength={150}
          aria-label="Search discovery catalog"
          placeholder="What are you looking for?"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <button className="button primary">Search all sources</button>
      </form>
      <section className="mix-header">
        {app.prefs.mascot && (
          <img width="77" height="77" alt="" src="/assets/sprouts-4.webp" />
        )}
        <div>
          <h2>{app.online ? "Your daily mix" : "On this device"}</h2>
          <p>
            {!app.online
              ? "Included stories and saved files"
              : profile.length
                ? "Inspired by your library · matched on this device"
                : "A little of everything to get you started"}
          </p>
        </div>
        <button
          className="button"
          onClick={() => shuffle((s) => s + 1)}
          aria-label="Shuffle recommendations"
        >
          <Shuffle key={seed} size={18} />
          <span>Shuffle</span>
        </button>
      </section>
      <div className="mix-options" role="group" aria-label="Filter daily mix">
        {[
          ["all", "Everything"],
          ["read", "Read now"],
          ...(canWatch ? [["watch", "Watch"]] : []),
        ].map(([id, label]) => (
          <button
            key={id}
            aria-pressed={mode === id}
            onClick={() => {
              setMode(id);
              setLimit(15);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="mix-moods" role="group" aria-label="Mood lenses">
        <span className="mix-moods-label">Mood</span>
        {MOOD_LENSES.map((lens) => (
          <button
            key={lens.id}
            type="button"
            className={"mix-mood" + (mood === lens.id ? " active" : "")}
            aria-pressed={mood === lens.id}
            title={lens.hint}
            onClick={() => {
              const next = mood === lens.id ? "" : lens.id;
              setMood(next);
              setSeedMedia(null);
              setOrder({ key: "", picks: [] });
              setLimit(15);
            }}
          >
            <span aria-hidden="true">{lens.emoji}</span> {lens.label}
          </button>
        ))}
        {seedMedia && (
          <button
            type="button"
            className="mix-seed-chip"
            aria-label={"Clear more like " + seedMedia.title}
            onClick={() => {
              setSeedMedia(null);
              setOrder({ key: "", picks: [] });
              setLimit(15);
            }}
          >
            More like {seedMedia.title} <span aria-hidden="true">×</span>
          </button>
        )}
      </div>
      {render(local.slice(0, count))}
      {app.online && (
        <div className="mix-status">
          <h2>
            <Sparkles size={21} /> Fresh from your sources
          </h2>
          <span role="status">
            {pending
              ? "Checking catalogs…"
              : failed.length
                ? failed.join(", ") + " unavailable"
                : extra.length + " more picks"}
          </span>
          {!pending && !!failed.length && (
            <button
              className="text-link"
              onClick={() => {
                setSources((v) =>
                  Object.fromEntries(
                    Object.entries(v).filter(([, s]) => !s.failed),
                  ),
                );
                refresh((n) => n + 1);
              }}
            >
              Retry
            </button>
          )}
        </div>
      )}
      {render(extra.slice(0, limit))}
      {!pending && !local.length && !extra.length && (
        <p>
          Nothing in this filter yet. Try Everything or choose another format.
        </p>
      )}
      {extra.length > limit && (
        <button
          className="button more-mix"
          onClick={() => setLimit((n) => n + 15)}
        >
          Show more picks
        </button>
      )}
    </>
  );
}
