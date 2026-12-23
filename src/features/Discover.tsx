import { canWatchVideo, isVideoKind } from "../core/nativeStreaming";
import { useState, useEffect, useRef } from "react";
import { Search, ArrowRight, Sparkles } from "lucide-react";
import { DailyMix } from "./DailyMix";
import { recommendations } from "../core/discovery";
import { useViewState, useUrlState } from "../core/navigation";
import { canonicalDiscoverySearch } from "../core/discovery-url";
import { useApp } from "../core/Store";
import { catalog } from "../core/catalog";
import { Loading } from "../components/Loading";
import { FormatStamp, MediaCard, Empty, kindLabels } from "../components/ui";
import {
  cachedSearchApi,
  clearProviderSearchCaches,
  searchProvider,
  addonCatalog,
} from "../providers";
import {
  clearMangaSearchCache,
  mangaApi,
  mangaSources,
  mangaSourcePriority,
  supportedMangaLanguage,
} from "../providers/manga";
import type { Media, MediaKind } from "../core/types";
import { translator } from "../core/i18n";
import { normalizeInterfaceLanguage } from "../../shared/languages";

const MANGA_FORMATS = ["manhwa", "manhua", "webtoon"] as const;
const isMangaFormat = (value: string) =>
  value === "all" || (MANGA_FORMATS as readonly string[]).includes(value);
function matchesFormat(m: Media, format: string) {
  if (format === "all") return true;
  const tags = (m.tags || []).map((tag) => String(tag).toLowerCase());
  if (format === "manhwa")
    return (
      m.format === "manhwa" ||
      tags.some((tag) => /manhwa|webtoon/.test(tag))
    );
  if (format === "manhua")
    return m.format === "manhua" || tags.some((tag) => /manhua/.test(tag));
  if (format === "webtoon")
    return (
      String(m.format || "") === "webtoon" ||
      m.format === "manhwa" ||
      tags.some((tag) => /webtoon|manhwa/.test(tag))
    );
  return true;
}

export function Discover() {
  const app = useApp();
  const t = translator(app.prefs.language);
  const uiLanguage = normalizeInterfaceLanguage(app.prefs.language);
  const uiMangaLanguage = supportedMangaLanguage(uiLanguage);
  const matchingMangaSource = mangaSources.find(
    (source) => mangaSourcePriority(source, uiLanguage) === 0,
  );
  const preferredMangaSource =
    uiLanguage === "en"
      ? "mangafreak"
      : matchingMangaSource?.id || "mangadex";
  const orderedMangaSources = mangaSources
    .slice()
    .sort(
      (a, b) =>
        mangaSourcePriority(a, uiLanguage) -
        mangaSourcePriority(b, uiLanguage),
    );
  const canonicalSearch = canonicalDiscoverySearch(app.search);
  const [filters, setFilters] = useUrlState(
    { path: app.path, search: canonicalSearch, navigate: app.navigate },
    {
      kind: "mix",
      q: "",
      source: "builtin",
      format: "all",
    },
  );
  useEffect(() => {
    if (canonicalSearch !== app.search)
      app.navigate(app.path + canonicalSearch, { replace: true });
  }, [canonicalSearch, app.search, app.path]);
  const { q, source } = filters;
  const legacyFormat = (MANGA_FORMATS as readonly string[]).includes(
    filters.kind,
  );
  const kindParam = legacyFormat ? "manga" : filters.kind;
  const format = legacyFormat
    ? filters.kind
    : isMangaFormat(filters.format)
      ? filters.format
      : "all";
  const videoAllowed = canWatchVideo();
  const allowedKind = (value: string) => videoAllowed || !isVideoKind(value);
  const visibleKinds = Object.entries(kindLabels).filter(([k]) =>
    allowedKind(k),
  );
  const blockedKind = !allowedKind(kindParam);
  const validKindParam =
    kindParam === "mix" ||
    (Object.hasOwn(kindLabels, kindParam) && allowedKind(kindParam));
  const mix =
    blockedKind ||
    !validKindParam ||
    (kindParam === "mix" && !q && source === "builtin" && format === "all");
  const [signals] = useViewState("discover-signals", () => app.entries.slice());
  const [day] = useViewState("discover-day", () =>
    new Date().toISOString().slice(0, 10),
  );
  const [sort, setSort] = useViewState("discover-sort", "source");
  const [draft, setDraft] = useState(q);
  const kind: MediaKind =
    kindParam !== "mix" &&
    Object.hasOwn(kindLabels, kindParam) &&
    allowedKind(kindParam)
      ? (kindParam as MediaKind)
      : videoAllowed
        ? "anime"
        : "book";
  useEffect(() => {
    if (blockedKind) {
      request.current?.abort();
      setFilters({
        kind: "mix",
        q: "",
        source: "builtin",
        format: "all",
      });
      return;
    }
    if (legacyFormat) {
      setFilters((current) => ({
        ...current,
        kind: "manga",
        format: current.kind,
      }));
      return;
    }
    if (!validKindParam) {
      setFilters((current) => ({
        ...current,
        kind: "mix",
        source: "builtin",
        format: "all",
      }));
      return;
    }
    if (!isMangaFormat(filters.format))
      setFilters((current) => ({ ...current, format: "all" }));
  }, [blockedKind, legacyFormat, validKindParam, filters.kind, filters.format]);
  const [items, setItems] = useViewState<Media[]>("discover-items", []);
  const [complete, setComplete] = useViewState("discover-complete", false);
  const [resultKey, setResultKey] = useViewState("discover-key", "");
  const [error, setError] = useViewState("discover-error", "");
  const [loading, setLoading] = useState(false);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const pagedSearch =
    (source === "builtin" || source === "metadata") &&
    (kind === "anime" || (kind === "manga" && source === "metadata"));
  const request = useRef<AbortController | null>(null);
  const autoTimer = useRef<number | null>(null);
  function clearAuto() {
    if (autoTimer.current !== null) {
      window.clearTimeout(autoTimer.current);
      autoTimer.current = null;
    }
  }
  function changeDraft(value: string) {
    setDraft(value);
    clearAuto();
    const next = value.trim();
    autoTimer.current = window.setTimeout(() => {
      autoTimer.current = null;
      if (next === q) return;
      setFilters((f) => (f.q === next ? f : { ...f, q: next }));
    }, 350);
  }
  const type = kind === "anime" ? "series" : kind;
  const addons = app.addons.filter(
    (a) =>
      a.enabled && a.catalogs.some((c) => c.type === type || c.type === kind),
  );
  // English readers get Asura's dedicated manhwa catalogue; everyone else
  // reads manhwa through MangaDex in their interface language when supported.
  const builtinMangaSource =
    format === "manhwa"
      ? uiLanguage === "en"
        ? "asura"
        : uiMangaLanguage
          ? "mangadex"
          : preferredMangaSource
      : preferredMangaSource;
  const builtinMangaName =
    mangaSources.find((s) => s.id === builtinMangaSource)?.name || "manga";
  const choices =
    kind === "manga"
      ? [
          {
            id: "builtin",
            name:
              format === "manhwa"
                ? t("Manhwa") + " · " + builtinMangaName
                : t("Readable manga · {name}", { name: builtinMangaName }),
          },
          ...orderedMangaSources.map((s) => ({ id: s.id, name: s.name })),
          ...app.workspace.mangaAddons
            .filter((a) => a.enabled)
            .map((a) => ({ id: a.id, name: a.name })),
          { id: "metadata", name: t("MAL / Kitsu · metadata") },
        ]
      : kind === "book"
        ? [
            { id: "builtin", name: t("Project Gutenberg · read now") },
            { id: "standardebooks", name: t("Standard Ebooks · EPUB") },
            { id: "archive", name: t("Internet Archive · unrestricted EPUB") },
            {
              id: "metadata",
              name: t("Open Library · metadata / lending"),
            },
          ]
        : kind === "paper"
          ? [
              { id: "builtin", name: t("arXiv · open PDFs") },
              { id: "europepmc", name: t("Europe PMC · full text") },
              { id: "openalex", name: t("OpenAlex · open PDFs") },
              { id: "metadata", name: t("Crossref · metadata") },
            ]
          : [
              {
                id: "builtin",
                name:
                  kind === "movie"
                    ? t("Popular movies · Cinemeta")
                    : kind === "anime"
                      ? t("MAL / Kitsu · metadata")
                      : t("Cinemeta · metadata"),
              },
            ];
  async function run() {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const signal = controller.signal;
    setLoading(true);
    setError("");
    setComplete(false);
    setPage(0);
    setHasMore(false);
    try {
      let results: Media[];
      if (!app.online) {
        results = [
          ...new Map(
            [...app.entries.map((e) => e.media), ...catalog].map((m) => [
              m.id,
              m,
            ]),
          ).values(),
        ].filter(
          (m) =>
            m.kind === kind &&
            m.title.toLowerCase().includes(q.toLowerCase()) &&
            matchesFormat(m, format),
        );
      } else if (
        kind === "manga" &&
        source !== "metadata" &&
        !addons.some((a) => a.id === source)
      ) {
        const selected =
          source === "builtin" ? builtinMangaSource : source;
        results = (
          await mangaApi<{ items: Media[] }>(
            selected,
            "search",
            {
              q,
              format,
              ...(selected === "mangadex" && uiMangaLanguage
                ? { lang: uiMangaLanguage }
                : {}),
            },
            signal,
          )
        ).items;
      } else if (kind === "book" && source === "builtin") {
        results = (
          await cachedSearchApi<{ items: Media[] }>(
            "/books/public?q=" + encodeURIComponent(q),
            signal,
          )
        ).items;
      } else if (
        (kind === "paper" && source === "builtin") ||
        ["standardebooks", "archive", "europepmc", "openalex"].includes(source)
      ) {
        results = (
          await cachedSearchApi<{ items: Media[] }>(
            "/catalogs?" +
              new URLSearchParams({
                source: source === "builtin" ? "arxiv" : source,
                q,
              }),
            signal,
          )
        ).items;
      } else if (source !== "builtin" && source !== "metadata") {
        const addon = addons.find((a) => a.id === source);
        if (!addon)
          throw Error(
            "This source is unavailable for this media type. Choose another source.",
          );
        const cat = addon.catalogs.find(
          (c) => c.type === type || c.type === kind,
        )!;
        results = await addonCatalog(addon, cat, q, signal);
      } else if (
        (kind === "movie" || kind === "series") &&
        source === "builtin"
      ) {
        const main = addons.find((a) => a.id === "com.linvo.cinemeta");
        const top = main?.catalogs.find(
          (c) => c.type === kind && c.id === "top",
        );
        const open =
          kind === "movie" &&
          addons.find((a) => a.id === "org.mochi.open-cinema");
        try {
          results =
            main && top
              ? await addonCatalog(main, top, q, signal)
              : open
                ? await addonCatalog(open, open.catalogs[0], q, signal)
                : (await searchProvider(kind, q, signal)).items;
        } catch (e) {
          if (signal.aborted || !open || !main || !top) throw e;
          results = await addonCatalog(open, open.catalogs[0], q, signal);
          if (!results.length) throw e;
        }
      } else results = (await searchProvider(kind, q, signal, 0)).items;
      if (signal.aborted) return;
      const visibleResults = videoAllowed
        ? results
        : results.filter((m) => m.localFile || !isVideoKind(m.kind));
      const formattedResults = visibleResults.filter((m) =>
        matchesFormat(m, format),
      );
      setItems(formattedResults);
      setHasMore(pagedSearch && formattedResults.length >= 20);
    } catch (e) {
      if (!signal.aborted) {
        setError((e as Error).message);
        setItems([]);
      }
    } finally {
      if (!signal.aborted) {
        setLoading(false);
        setComplete(true);
        setResultKey([kind, source, format, q, app.online].join(":"));
      }
    }
  }
  async function loadMore() {
    if (!pagedSearch || !hasMore || loading || loadingMore) return;
    const controller = new AbortController();
    request.current = controller;
    const nextPage = page + 1;
    setLoadingMore(true);
    try {
      const { items: more } = await searchProvider(
        kind,
        q,
        controller.signal,
        nextPage,
      );
      if (controller.signal.aborted) return;
      const visible = (videoAllowed
        ? more
        : more.filter((m) => m.localFile || !isVideoKind(m.kind))
      ).filter((m) => matchesFormat(m, format));
      setItems((previous) => {
        const map = new Map(
          previous.map((m) => [m.id + "@" + m.source, m]),
        );
        for (const m of visible)
          if (!map.has(m.id + "@" + m.source))
            map.set(m.id + "@" + m.source, m);
        return [...map.values()];
      });
      setPage(nextPage);
      setHasMore(visible.length >= 20);
    } catch (e) {
      if (!controller.signal.aborted) setError((e as Error).message);
    } finally {
      if (!controller.signal.aborted) setLoadingMore(false);
    }
  }
  useEffect(() => {
    // Keep any trailing space the user is still typing after a live search.
    setDraft((d) => (d.trim() === q ? d : q));
    if (mix) return;
    if (
      !complete ||
      resultKey !== [kind, source, format, q, app.online].join(":")
    )
      void run();
    return () => {
      clearAuto();
      request.current?.abort();
    };
  }, [kind, source, format, q, mix, app.online]);
  function choose(nextKind: MediaKind, nextFormat = "all") {
    if (
      !mix &&
      kind === nextKind &&
      format === nextFormat &&
      source === "builtin"
    )
      return;
    request.current?.abort();
    setComplete(false);
    setError("");
    setFilters((f) => ({
      ...f,
      q: draft.trim(),
      kind: nextKind,
      source: "builtin",
      format: nextFormat,
    }));
  }
  const byId = new Map(app.entries.map((e) => [e.media.id, e]));
  const ordered =
    sort === "daily"
      ? recommendations(items, signals, day, q).map((x) => x.media)
      : sort === "newest"
        ? [...items].sort((a, b) => b.year - a.year)
        : items;
  return (
    <>
      <div
        className="category-tabs discovery-type-tabs"
        role="tablist"
        aria-label={t("Discovery type")}
      >
        <button
          role="tab"
          aria-selected={mix}
          className={mix ? "active" : ""}
          onClick={() => {
            if (!mix) {
              request.current?.abort();
              setFilters({
                kind: "mix",
                q: "",
                source: "builtin",
                format: "all",
              });
            }
          }}
        >
          <Sparkles size={17} />
          {t("For you")}
        </button>
        {visibleKinds.map(([k, l]) => (
          <button
            role="tab"
            aria-selected={!mix && kind === k && format !== "manhwa"}
            key={k}
            className={
              !mix && kind === k && format !== "manhwa" ? "active" : ""
            }
            onClick={() => choose(k as MediaKind)}
          >
            <FormatStamp kind={k} />
            {t(l)}
          </button>
        ))}
        <button
          role="tab"
          aria-selected={format === "manhwa"}
          className={format === "manhwa" ? "active" : ""}
          onClick={() => choose("manga", "manhwa")}
        >
          <FormatStamp kind="manga" />
          {t("Manhwa")}
        </button>
      </div>
      {mix ? (
        <DailyMix />
      ) : (
        <>
          <div
            className="shelf-options search-scope"
            role="group"
            aria-label={t("Search scope")}
          >
            <button
              className="button"
              aria-pressed="true"
              onClick={() => void run()}
            >
              {t("This shelf")}
            </button>
            <button
              className="button"
              onClick={() => {
                const params = new URLSearchParams({
                  scope: "all",
                  kind,
                  q: draft.trim(),
                });
                if (format !== "all") params.set("format", format);
                app.navigate("/explore?" + params.toString());
              }}
            >
              {t("All sources")}
            </button>
          </div>
          <form
            className="discover-search"
            onSubmit={(e) => {
              e.preventDefault();
              clearAuto();
              clearProviderSearchCaches();
              clearMangaSearchCache();
              if (draft.trim() === q) void run();
              else setFilters((f) => ({ ...f, q: draft.trim() }));
            }}
          >
            <Search size={20} />
            <input
              placeholder={t("Search {kind} by title…", {
                kind:
                  format === "manhwa"
                    ? t("Manhwa").toLowerCase()
                    : t(kindLabels[kind]).toLowerCase(),
              })}
              aria-label={t("Search discovery catalog")}
              value={draft}
              maxLength={150}
              onChange={(e) => changeDraft(e.target.value)}
            />
            <select
              value={source}
              aria-label={t("Search source")}
              onChange={(e) => {
                request.current?.abort();
                setComplete(false);
                setFilters((f) => ({
                  ...f,
                  q: draft.trim(),
                  source: e.target.value,
                }));
              }}
            >
              {choices.map((c) => (
                <option value={c.id} key={c.id}>
                  {c.name}
                </option>
              ))}
              {addons.map((a) => (
                <option value={a.id} key={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
            <button className="button primary" aria-busy={loading}>
              {draft ? t("Search") : t("Browse shelf")}
              <ArrowRight size={16} />
            </button>
          </form>
          <div className="shelf-options">
            <button
              className="text-link"
              onClick={() => {
                const params = new URLSearchParams({
                  kind,
                  q: draft.trim(),
                });
                if (format !== "all") params.set("format", format);
                app.navigate("/search?" + params);
              }}
            >
              {t("Search all {kind} sources", {
                kind: t(kindLabels[kind]).toLowerCase(),
              })}{" "}
              <ArrowRight size={16} />
            </button>
            {videoAllowed &&
              kind === "movie" &&
              addons.some((a) => a.id === "org.mochi.open-cinema") && (
                <button
                  className="text-link"
                  onClick={() => {
                    setDraft("");
                    setFilters((f) => ({
                      ...f,
                      q: "",
                      source: "org.mochi.open-cinema",
                    }));
                  }}
                >
                  {canWatchVideo()
                    ? t("Open films · direct playback")
                    : t("Browse open films")}
                </button>
              )}
          </div>
          <div className="results-caption">
            <strong role="status" aria-busy={loading}>
              {loading
                ? t("Refreshing this shelf…")
                : t("{count} titles", { count: ordered.length })}
            </strong>
            <select
              className="discovery-sort"
              aria-label={t("Sort results")}
              value={sort}
              onChange={(e) => setSort(e.target.value)}
            >
              <option value="source">{t("Source order")}</option>
              <option value="daily">{t("For you")}</option>
              <option value="newest">{t("Newest year")}</option>
            </select>
            <span>
              {!app.online
                ? t("This device’s collection and included titles")
                : q
                  ? t("Matches from your selected source")
                  : t("Popular and recent titles · no search needed")}
            </span>
          </div>
          {error ? (
            <div className="error-box" role="alert">
              <h3>{t("This source couldn’t load its shelf")}</h3>
              <p>{error}</p>
              <button className="button" onClick={() => void run()}>
                {t("Try again")}
              </button>
              <p>{t("Your library and other sources are still available.")}</p>
            </div>
          ) : loading && !items.length ? (
            <Loading label={t("Mochi is gathering a fresh shelf…")} />
          ) : items.length ? (
            <>
              <div
                className="media-grid library-grid"
                aria-busy={loading}
              >
                {ordered.map((m, index) => (
                  <MediaCard
                    key={m.id + "@" + m.source}
                    media={m}
                    entry={byId.get(m.id)}
                    onOpen={app.setSelected}
                    onAdd={app.add}
                    priority={index < 4}
                  />
                ))}
              </div>
              {pagedSearch && hasMore && (
                <div
                  className="shelf-options load-more"
                  style={{ justifyContent: "center", marginTop: 18 }}
                >
                  <button
                    className="button"
                    disabled={loadingMore}
                    onClick={() => void loadMore()}
                  >
                    {loadingMore ? t("Loading more…") : t("Load more titles")}
                  </button>
                </div>
              )}
            </>
          ) : (
            <Empty
              title={t("No titles in this shelf yet")}
              body={t(
                "Try another source or a shorter title. A source’s empty response doesn’t mean the title is unavailable everywhere.",
              )}
            />
          )}
          {!loading &&
            !items.length &&
            !q &&
            format === "all" &&
            ["book", "manga"].includes(kind) && (
              <section>
                <h3>{t("Included with Mochi")}</h3>
                <div className="media-grid library-grid">
                  {catalog
                    .filter(
                      (m) =>
                        m.kind === kind &&
                        (m.textUrl?.startsWith("/assets/") ||
                          m.mangaSource === "mochi"),
                    )
                    .map((m) => (
                      <MediaCard
                        key={m.id}
                        media={m}
                        entry={app.entries.find((e) => e.media.id === m.id)}
                        onOpen={app.setSelected}
                        onAdd={app.add}
                      />
                    ))}
                </div>
              </section>
            )}
        </>
      )}
    </>
  );
}
