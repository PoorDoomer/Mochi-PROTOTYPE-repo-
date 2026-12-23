import { useEffect, useRef, useState } from "react";
import { useViewState, withParams } from "../core/navigation";
import { useApp } from "../core/Store";
import { canWatchVideo, isVideoKind } from "../core/nativeStreaming";
import {
  cachedSearchApi,
  clearProviderSearchCaches,
  addonCatalog,
  searchProvider,
} from "../providers";
import {
  clearMangaSearchCache,
  mangaApi,
  mangaSources,
  mangaSourcePriority,
  supportedMangaLanguage,
} from "../providers/manga";
import { translator } from "../core/i18n";
import { normalizeInterfaceLanguage } from "../../shared/languages";
import { discussionWork } from "../../shared/media-identity";
import { FormatStamp, kindLabels, Cover, MediaCard } from "../components/ui";
import { catalog } from "../core/catalog";
import { actionLabel } from "../core/journeys";
import { Search } from "lucide-react";
import { titleKey } from "../core/workspace";
import {
  decadeMatches,
  genreGroupsForKind,
  genreMatches,
  kindsForGenre,
  languageGroups,
  languageMatches,
  sortOptionsForKind,
  type SearchOptions,
} from "../../shared/search-catalog";
import type { Entry, Media } from "../core/types";
import { canonicalDiscoverySearch } from "../core/discovery-url";
type SearchFilters = {
  author: string;
  genre: string;
  decade: string;
  lang: string;
  avail: string;
  sort: string;
};
const emptyFilters = (): SearchFilters => ({
  author: "",
  genre: "",
  decade: "",
  lang: "",
  avail: "",
  sort: "relevance",
});
const decades = [
  ["2020", "2020s"],
  ["2010", "2010s"],
  ["2000", "2000s"],
  ["1990", "1990s"],
  ["1980", "1980s"],
  ["classic", "Before 1980"],
];
function activeFilterCount(filters: SearchFilters) {
  return [
    filters.author.trim(),
    filters.genre,
    filters.decade,
    filters.lang,
    filters.avail,
  ].filter(Boolean).length;
}
function hasSearchCriteria(
  q: string,
  kind: string,
  filters: SearchFilters,
) {
  return Boolean(
    q.trim() ||
      kind ||
      activeFilterCount(filters) ||
      filters.sort !== "relevance",
  );
}
function providerOptions(filters: SearchFilters): SearchOptions {
  const options: SearchOptions = {};
  if (filters.genre) options.genre = filters.genre;
  if (filters.lang) options.lang = filters.lang;
  if (filters.decade) options.decade = filters.decade;
  if (filters.sort && filters.sort !== "relevance") options.sort = filters.sort;
  return options;
}
function matchesMediaFilters(
  m: Media,
  filters: SearchFilters,
  entries: Map<string, Entry | undefined>,
) {
  const authorTerm = filters.author.trim().toLowerCase();
  if (authorTerm && !(m.creator || "").toLowerCase().includes(authorTerm))
    return false;
  if (filters.genre && !genreMatches(m.tags, filters.genre)) return false;
  if (filters.decade && !decadeMatches(m.year, filters.decade)) return false;
  if (filters.lang && !languageMatches(m.languages, filters.lang)) return false;
  const entry = entries.get(m.id);
  if (filters.avail === "library" && !entry) return false;
  if (
    filters.avail === "readable" &&
    !(m.textUrl || m.localFile || m.mangaSource)
  )
    return false;
  if (
    filters.avail === "offline" &&
    !(
      entry?.offline ||
      m.localFile ||
      m.mangaSource === "mochi" ||
      m.textUrl?.startsWith("/assets/")
    )
  )
    return false;
  return true;
}
function shortNumber(value: number) {
  if (value >= 1_000_000) return (value / 1_000_000).toFixed(1) + "M";
  if (value >= 1_000) return (value / 1_000).toFixed(1) + "k";
  return String(value);
}
const MANGA_FORMATS = ["manhwa", "manhua", "webtoon"] as const;
const normalizeMangaFormat = (value: string | null) =>
  (MANGA_FORMATS as readonly string[]).includes(value || "") ? (value as string) : "";
function matchesMangaFormat(m: Media, format: string) {
  if (!format || m.kind !== "manga") return true;
  const tags = (m.tags || []).map((tag) => String(tag).toLowerCase());
  if (format === "manhwa")
    return (
      m.format === "manhwa" || tags.some((tag) => /manhwa|webtoon/.test(tag))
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
function filterParams(
  q: string,
  kind: string,
  filters: SearchFilters,
  format = "",
) {
  return withParams("/search", {
    q,
    kind,
    format: kind === "manga" ? format : "",
    author: filters.author.trim(),
    genre: filters.genre,
    decade: filters.decade,
    lang: filters.lang,
    avail: filters.avail,
    sort: filters.sort === "relevance" ? "" : filters.sort,
  });
}
export function FederatedSearch({ initial = "" }: { initial?: string }) {
  const app = useApp();
  const t = translator(app.prefs.language);
  const uiLanguage = normalizeInterfaceLanguage(app.prefs.language);
  const uiMangaLanguage = supportedMangaLanguage(uiLanguage);
  const canonicalSearch = canonicalDiscoverySearch(app.search);
  const params = new URLSearchParams(canonicalSearch);
  useEffect(() => {
    if (canonicalSearch !== app.search)
      app.navigate(app.path + canonicalSearch, { replace: true });
  }, [canonicalSearch, app.search, app.path]);
  const committed = params.get("q") ?? initial;
  const requested = params.get("kind") || "";
  const videoAllowed = canWatchVideo();
  const allowedKind = (type: string) => videoAllowed || !isVideoKind(type);
  const visibleKinds = Object.entries(kindLabels).filter(([k]) =>
    allowedKind(k),
  );
  const requestedFormat = normalizeMangaFormat(params.get("format"));
  const formatMode =
    Boolean(requestedFormat) && (!requested || requested === "manga");
  const kind =
    formatMode && allowedKind("manga")
      ? "manga"
      : Object.hasOwn(kindLabels, requested) && allowedKind(requested)
        ? requested
        : "";
  const [format, setFormat] = useState(formatMode ? requestedFormat : "");
  const [filters, setFilters] = useState<SearchFilters>(() => ({
    author: params.get("author") || "",
    genre: params.get("genre") || "",
    decade: params.get("decade") || "",
    lang: params.get("lang") || "",
    avail: params.get("avail") || "",
    sort: params.get("sort") || "relevance",
  }));
  const [limit, setLimit] = useViewState("edition-limit", 24);
  const [query, setQuery] = useViewState("federated-query", committed),
    [items, setItems] = useViewState<Media[]>("federated-items", []),
    [states, setStates] = useViewState<Record<string, string>>(
      "federated-states",
      {},
    ),
    [busy, setBusy] = useState(false);
  const [complete, setComplete] = useViewState("federated-complete", false);
  const generation = useRef(0);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => {
    if (requested && isVideoKind(requested) && !videoAllowed)
      app.navigate(filterParams(committed, "", filters, ""), { replace: true });
  }, [requested, videoAllowed]);
  const autoTimer = useRef<number | null>(null);
  const filterTimer = useRef<number | null>(null);
  function clearAuto() {
    if (autoTimer.current !== null) {
      window.clearTimeout(autoTimer.current);
      autoTimer.current = null;
    }
  }
  function clearFilterTimer() {
    if (filterTimer.current !== null) {
      window.clearTimeout(filterTimer.current);
      filterTimer.current = null;
    }
  }
  function cancel() {
    clearAuto();
    generation.current++;
    controller.current?.abort();
    setBusy(false);
    setComplete(true);
    setStates((v) =>
      Object.fromEntries(
        Object.entries(v).map(([name, state]) => [
          name,
          state === "Searching…" ? "Cancelled" : state,
        ]),
      ),
    );
  }
  function launchFilterSearch(next: SearchFilters, delay = 0) {
    clearFilterTimer();
    if (!hasSearchCriteria(query, kind, next)) {
      void searchRef.current("", kind, false, next, false);
      return;
    }
    const run = () => {
      filterTimer.current = null;
      void searchRef.current(query, kind, false, next, true);
    };
    if (delay > 0)
      filterTimer.current = window.setTimeout(run, delay);
    else run();
  }
  function changeFilters(patch: Partial<SearchFilters>) {
    const next = { ...filters, ...patch };
    setFilters(next);
    setLimit(24);
    app.navigate(filterParams(committed, kind, next, format), { replace: true });
    launchFilterSearch(next, "author" in patch ? 300 : 0);
  }
  function clearFilters() {
    const next = emptyFilters();
    setFilters(next);
    setLimit(24);
    app.navigate(filterParams(committed, kind, next, format), { replace: true });
    launchFilterSearch(next);
  }
  async function search(
    q = query,
    filter = kind,
    restoring = false,
    active: SearchFilters = filters,
    keepItems = false,
    formatFilter = format,
  ) {
    q = q.trim();
    formatFilter = filter === "manga" ? formatFilter : "";
    setFormat(formatFilter);
    app.navigate(filterParams(q, filter, active, formatFilter), {
      replace: true,
    });
    if (!restoring) setLimit(24);
    if (!hasSearchCriteria(q, filter, active)) {
      cancel();
      setItems([]);
      setStates({});
      return;
    }
    controller.current?.abort();
    const g = ++generation.current;
    controller.current = new AbortController();
    const signal = controller.current.signal;
    setBusy(true);
    setComplete(false);
    const genreKinds = active.genre
      ? new Set<string>(kindsForGenre(active.genre))
      : null;
    const accepts = (type: string) =>
      (!filter || type === filter) &&
      allowedKind(type) &&
      (!genreKinds || genreKinds.size === 0 || genreKinds.has(type));
    const entryMap = new Map(app.entries.map((e) => [e.media.id, e]));
    const qLower = q.toLowerCase();
    const local = [...app.entries.map((e) => e.media), ...catalog].filter(
      (m) =>
        (accepts(m.kind) || (!videoAllowed && !!m.localFile)) &&
        matchesMangaFormat(m, formatFilter) &&
        matchesMediaFilters(m, active, entryMap) &&
        (!q ||
          [m.title, m.creator, ...(m.alternateTitles || [])].some((t) =>
            t?.toLowerCase().includes(qLower),
          )),
    );
    const localItems = [
      ...new Map(local.map((m) => [m.id + "@" + m.source, m])).values(),
    ];
    if (!restoring && !keepItems) setItems(localItems);
    else if (!restoring && keepItems)
      setItems((v) => {
        const map = new Map(v.map((m) => [m.id + "@" + m.source, m]));
        localItems.forEach((m) => map.set(m.id + "@" + m.source, m));
        return [...map.values()];
      });
    const options = providerOptions(active);
    const jobs: { name: string; run: () => Promise<Media[]> }[] = [];
    const browseProviders = Boolean(
      q || filter || options.genre || options.lang || options.decade || options.sort,
    );
    if (app.online && browseProviders) {
      if (accepts("book")) {
        const bookParams = new URLSearchParams({ q });
        if (options.genre) bookParams.set("genre", options.genre);
        if (options.lang) bookParams.set("lang", options.lang);
        if (options.sort) bookParams.set("sort", options.sort);
        jobs.push({
          name: "Gutenberg",
          run: async () =>
            (
              await cachedSearchApi<{ items: Media[] }>(
                "/books/public?" + bookParams,
                signal,
              )
            ).items,
        });
      }
      const sources = [
        ...mangaSources
          .slice()
          .sort(
            (a, b) =>
              mangaSourcePriority(a, uiLanguage) -
              mangaSourcePriority(b, uiLanguage),
          ),
        ...app.workspace.mangaAddons.filter((a) => a.enabled),
      ];
      const mangaParams: Record<string, string> = { q };
      if (formatFilter) mangaParams.format = formatFilter;
      if (options.genre) mangaParams.genre = options.genre;
      if (options.lang) mangaParams.lang = options.lang;
      if (options.decade) mangaParams.decade = options.decade;
      if (options.sort) mangaParams.sort = options.sort;
      function addManga(s: (typeof sources)[number]) {
        if (accepts("manga"))
          jobs.push({
            name: s.name,
            run: async () => {
              const sourceParams =
                s.id === "mangadex" &&
                !mangaParams.lang &&
                uiMangaLanguage
                  ? { ...mangaParams, lang: uiMangaLanguage }
                  : mangaParams;
              return (
                await mangaApi<{ items: Media[] }>(
                  s.id,
                  "search",
                  sourceParams,
                  signal,
                )
              ).items;
            },
          });
      }
      addManga(sources[0]);
      for (const a of app.addons.filter((a) => a.enabled)) {
        const searchable = a.catalogs.filter(
          (c) => accepts(c.type) && c.extra?.some((x) => x.name === "search"),
        );
        const types = new Set<string>();
        for (const c of searchable) {
          if (types.has(c.type)) continue;
          types.add(c.type);
          jobs.push({
            name: a.name + " · " + c.type,
            run: () => addonCatalog(a, c, q, signal),
          });
        }
      }
      const providerTypes: [string, string][] = [
        ...(videoAllowed
          ? [
              ["anime", "MAL / Kitsu · anime"] as [string, string],
              ["movie", "Cinemeta · movie"] as [string, string],
              ["series", "Cinemeta · series"] as [string, string],
            ]
          : []),
        ["manga", "MAL / Kitsu · manga"],
        ["paper", "Crossref"],
        ["book", "Open Library"],
      ];
      for (const [type, name] of providerTypes) {
        if (accepts(type))
          jobs.push({
            name,
            run: async () =>
              (await searchProvider(type, q, signal, 0, options)).items,
          });
      }
      sources.slice(1).forEach(addManga);
      for (const source of [
        "standardebooks",
        "archive",
        "arxiv",
        "europepmc",
        "openalex",
      ]) {
        if (
          accepts(
            ["standardebooks", "archive"].includes(source) ? "book" : "paper",
          )
        ) {
          const catalogParams = new URLSearchParams({ source, q });
          if (options.genre) catalogParams.set("genre", options.genre);
          if (options.lang) catalogParams.set("lang", options.lang);
          if (options.decade) catalogParams.set("decade", options.decade);
          if (options.sort) catalogParams.set("sort", options.sort);
          jobs.push({
            name: source,
            run: async () =>
              (
                await cachedSearchApi<{ items: Media[] }>(
                  "/catalogs?" + catalogParams,
                  signal,
                )
              ).items,
          });
        }
      }
    }
    if (restoring) {
      for (let i = jobs.length - 1; i >= 0; i--) {
        const status = states[jobs[i].name];
        if (status && status !== "Searching…") jobs.splice(i, 1);
      }
    }
    setStates({
      ...(restoring ? states : {}),
      ...Object.fromEntries(jobs.map((j) => [j.name, "Searching…"])),
    });
    let next = 0;
    const worker = async () => {
      while (!signal.aborted) {
        const j = jobs[next++];
        if (!j) return;
        try {
          const result = (await j.run()).filter(
            (m) =>
              m &&
              typeof m.title === "string" &&
              typeof m.id === "string" &&
              accepts(m.kind) &&
              matchesMangaFormat(m, formatFilter),
          );
          if (g !== generation.current) return;
          setItems((v) => {
            const map = new Map(v.map((m) => [m.id + "@" + m.source, m]));
            result.forEach((m) => map.set(m.id + "@" + m.source, m));
            return [...map.values()].slice(0, 1000);
          });
          setStates((v) => ({ ...v, [j.name]: result.length + " editions" }));
        } catch (e) {
          if (g === generation.current)
            setStates((v) => ({
              ...v,
              [j.name]: "Unavailable · " + (e as Error).message,
            }));
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(6, jobs.length) }, worker));
    if (g === generation.current) {
      setBusy(false);
      setComplete(true);
    }
  }
  const searchRef = useRef(search);
  searchRef.current = search;
  const inputRef = useRef<HTMLInputElement>(null);
  const committedRef = useRef(committed);
  committedRef.current = committed;
  const lastUrlQuery = useRef(committed);
  // Live typing in the header search bar lands here: keep the caret going.
  useEffect(() => {
    try {
      if (sessionStorage.getItem("mochi.autofocus-search") !== "1") return;
      sessionStorage.removeItem("mochi.autofocus-search");
      const input = inputRef.current;
      if (input) {
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
      }
    } catch {}
  }, []);
  // Live search: wait for a short pause in typing, then search automatically.
  useEffect(() => {
    const q = query.trim();
    if (q === committed.trim()) return;
    clearAuto();
    autoTimer.current = window.setTimeout(() => {
      autoTimer.current = null;
      // Enter/the Search button may have already started this exact query.
      if (q === committedRef.current.trim()) return;
      void searchRef.current(q);
    }, 350);
    return clearAuto;
  }, [query]);
  // The URL can also change from outside while this page is mounted, e.g. live
  // typing in the header search bar. Follow it unless our own search did it.
  useEffect(() => {
    if (committed === lastUrlQuery.current) return;
    lastUrlQuery.current = committed;
    const next = committed.trim();
    if (next === query.trim()) return;
    clearAuto();
    setQuery(committed);
    void searchRef.current(next);
  }, [committed]);
  useEffect(() => {
    if (hasSearchCriteria(committed, kind, filters) && !complete)
      void search(
        committed,
        kind,
        items.length > 0 || Object.keys(states).length > 0,
      );
    return () => {
      clearAuto();
      clearFilterTimer();
      generation.current++;
      controller.current?.abort();
    };
  }, []);
  const entries = new Map(app.entries.map((e) => [e.media.id, e]));
  const activeFilters = activeFilterCount(filters);
  const hasCriteria = hasSearchCriteria(committed, kind, filters);
  const manhwaIntent =
    /^manhwa$/i.test(committed.trim()) || /browse\s+manhwa/i.test(committed);
  const genreGroups = genreGroupsForKind(kind);
  const hasSelectedGenre = genreGroups.some((group) =>
    group.genres.includes(filters.genre),
  );
  const shownGenreGroups =
    filters.genre && !hasSelectedGenre
      ? [{ label: "Selected", genres: [filters.genre] }, ...genreGroups]
      : genreGroups;
  const languageGroupsList = languageGroups();
  const hasSelectedLanguage = languageGroupsList.some((group) =>
    group.languages.some((language) => language.code === filters.lang),
  );
  const shownLanguageGroups =
    filters.lang && !hasSelectedLanguage
      ? [
          {
            label: "Selected",
            languages: [{ code: filters.lang, label: filters.lang }],
          },
          ...languageGroupsList,
        ]
      : languageGroupsList;
  const sortOptions = sortOptionsForKind(kind);
  const hasSelectedSort = sortOptions.some(
    (option) => option.value === filters.sort,
  );
  if (!hasSelectedSort && filters.sort)
    sortOptions.push({ value: filters.sort, label: filters.sort });
  const universe = [
    ...items,
    ...app.entries.map((e) => e.media),
    ...catalog,
  ].filter((m) => allowedKind(m.kind) || !!m.localFile);
  const authors = new Set<string>();
  for (const m of universe) if (m.creator) authors.add(m.creator);
  const authorOptions = [...authors]
    .sort((a, b) => a.localeCompare(b))
    .slice(0, 200);
  const scoreOf = (m: Media) => {
    const value = parseFloat(m.score || "");
    return Number.isFinite(value) ? value : -1;
  };
  const citationsOf = (m: Media) => {
    const value = Number(m.citations);
    return Number.isFinite(value) ? value : 0;
  };
  const metricOf = (m: Media) => {
    const score = scoreOf(m);
    return score >= 0 ? score : citationsOf(m);
  };
  const popularityOf = (m: Media) => {
    const value = Number(m.popularity);
    return Number.isFinite(value) ? value : 0;
  };
  const groups = new Map<string, Media[]>();
  const rank = (m: Media) => {
    const e = entries.get(m.id);
    return (
      (e?.reader || e?.position ? 8 : 0) +
      (e?.offline ||
      m.localFile ||
      m.mangaSource === "mochi" ||
      m.textUrl?.startsWith("/assets/")
        ? 4
        : 0) +
      (m.mangaSource || m.textUrl || m.addonId ? 2 : 0) +
      (e ? 1 : 0)
    );
  };
  for (const m of items) {
    if (!matchesMangaFormat(m, format)) continue;
    if (!matchesMediaFilters(m, filters, entries)) continue;
    const key = titleKey(m);
    const list = groups.get(key);
    if (list) list.push(m);
    else groups.set(key, [m]);
  }
  const searchTerm = committed.trim().toLowerCase();
  const ranked = [...groups.entries()]
    .map(([key, editions]) => {
      editions.sort((a, b) => rank(b) - rank(a));
      const first = editions[0];
      const term = searchTerm
        ? titleKey({ ...first, title: committed }).split(":")[1]
        : "";
      const title = key.split(":")[1];
      const years = editions.map((m) => m.year || 0).filter((year) => year > 0);
      return {
        key,
        editions,
        score:
          (term === "" ? 0 : title === term ? 100 : title.includes(term) ? 30 : 0) +
          rank(first),
        bestMetric: Math.max(...editions.map(metricOf)),
        bestPopularity: Math.max(...editions.map(popularityOf)),
        newestYear: years.length ? Math.max(...years) : 0,
        oldestYear: years.length ? Math.min(...years) : Number.POSITIVE_INFINITY,
      };
    })
    .sort((a, b) => {
      if (filters.sort === "title")
        return (
          a.editions[0].title.localeCompare(b.editions[0].title) ||
          b.score - a.score
        );
      if (filters.sort === "newest")
        return b.newestYear - a.newestYear || b.score - a.score;
      if (filters.sort === "oldest")
        return a.oldestYear - b.oldestYear || b.score - a.score;
      if (filters.sort === "score")
        return (
          b.bestMetric - a.bestMetric ||
          b.bestPopularity - a.bestPopularity ||
          b.score - a.score
        );
      if (filters.sort === "popular")
        return (
          b.bestPopularity - a.bestPopularity ||
          b.bestMetric - a.bestMetric ||
          b.score - a.score
        );
      return b.score - a.score;
    });
  const statesList = Object.entries(states),
    unavailable = statesList.filter(([, v]) =>
      v.startsWith("Unavailable"),
    ).length;
  const starter = catalog
    .filter(
      (m) =>
        allowedKind(m.kind) &&
        (!kind || kind === m.kind) &&
        matchesMangaFormat(m, format) &&
        matchesMediaFilters(m, filters, entries),
    )
    .sort((a, b) => rank(b) - rank(a))
    .slice(0, 4);
  const tabEntries: [string, string][] = [["", "All"]];
  for (const [k, label] of visibleKinds) {
    tabEntries.push([k, label]);
    if (k === "manga") tabEntries.push(["manhwa", "Manhwa"]);
  }
  return (
    <>
      <div
        className="shelf-options search-scope"
        role="group"
        aria-label={t("Search scope")}
      >
        <button
          className="button"
          onClick={() => {
            const query = new URLSearchParams();
            if (kind) query.set("kind", kind);
            if (format) query.set("format", format);
            if (query.toString())
              app.navigate("/explore?" + query.toString());
            else app.navigate("/explore");
          }}
        >
          {t("Browse a shelf")}
        </button>
        <button className="button" aria-pressed="true">
          {t("All sources")}
        </button>
      </div>
      <div
        className="category-tabs search-kinds"
        role="group"
        aria-label={t("Search format")}
      >
        {tabEntries.map(([k, label]) => {
          const active =
            k === "manhwa"
              ? kind === "manga" && format === "manhwa"
              : k === "manga"
                ? kind === "manga" && format !== "manhwa"
                : kind === k;
          return (
            <button
              key={k}
              className={active ? "active" : ""}
              aria-pressed={active}
              onClick={() => {
                if (active) return;
                clearAuto();
                if (k === "manhwa")
                  void search(query, "manga", false, filters, false, "manhwa");
                else void search(query, k, false, filters, false, "");
              }}
            >
              <FormatStamp kind={k === "manhwa" ? "manga" : k} />
              {k === "" ? "All" : t(label)}
            </button>
          );
        })}
      </div>
      <form
        className="discover-search"
        onSubmit={(e) => {
          e.preventDefault();
          clearAuto();
          clearProviderSearchCaches();
          clearMangaSearchCache();
          void search();
        }}
      >
        <Search size={20} />
        <input
          ref={inputRef}
          type="search"
          aria-label={t("Search all sources")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          maxLength={150}
          placeholder={
            kind === "manga"
              ? t("Find manga or manhwa… (leave empty to browse filters)")
              : t("A title, author or idea… (or pick a filter below)")
          }
        />
        <button className="button primary">
          {busy
            ? t("Search this instead")
            : query.trim()
              ? kind
                ? t("Search")
                : t("Search everywhere")
              : hasCriteria
                ? t("Refresh results")
                : t("Search everywhere")}
        </button>
        {busy && (
          <button className="button" type="button" onClick={cancel}>
            {t("Cancel search")}
          </button>
        )}
      </form>
      {manhwaIntent && (
        <div className="reader-notice manhwa-intent">
          <p>
            {t(
              "Looking for manhwa? Open the Manhwa shelf to browse manhwa sources in one place.",
            )}
          </p>
          <button
            className="button primary"
            onClick={() => app.navigate("/explore?kind=manga&format=manhwa")}
          >
            {t("Browse Manhwa")}
          </button>
          <button className="button" onClick={() => app.navigate("/manga")}>
            {t("Browse by manga source")}
          </button>
        </div>
      )}
      <section
        className="search-filter-shell"
        aria-label={t("Search filters")}
      >
        <div className="search-filter-heading">
          <div>
            <strong>{t("Refine results")}</strong>
            <span>
              {kind
                ? t("{kind} filters", {
                    kind: t(kindLabels[kind as keyof typeof kindLabels]),
                  })
                : t("Filters apply to every format")}
            </span>
          </div>
          {(activeFilters > 0 || filters.sort !== "relevance") && (
            <button className="button" type="button" onClick={clearFilters}>
              {t("Clear filters")}
            </button>
          )}
        </div>
        <div
          className="filter-bar search-filters"
          role="group"
          aria-label={t("Search filters")}
        >
          <label>
            {t("Author")}
            <input
              type="search"
              aria-label={t("Filter by author")}
              list="search-author-options"
              placeholder={t("Any author")}
              value={filters.author}
              maxLength={120}
              onChange={(e) => changeFilters({ author: e.target.value })}
            />
            <datalist id="search-author-options">
              {authorOptions.map((a) => (
                <option key={a} value={a} />
              ))}
            </datalist>
          </label>
          <label>
            {t("Genre")}
            <select
              aria-label={t("Filter by genre")}
              value={filters.genre}
              onChange={(e) => changeFilters({ genre: e.target.value })}
            >
              <option value="">{t("All genres")}</option>
              {shownGenreGroups.map((group) => (
                <optgroup key={group.label} label={t(group.label)}>
                  {group.genres.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
          <label>
            {t("Decade")}
            <select
              aria-label={t("Filter by decade")}
              value={filters.decade}
              onChange={(e) => changeFilters({ decade: e.target.value })}
            >
              <option value="">{t("Any year")}</option>
              {decades.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t("Language")}
            <select
              aria-label={t("Filter by language")}
              value={filters.lang}
              onChange={(e) => changeFilters({ lang: e.target.value })}
            >
              <option value="">{t("Any language")}</option>
              {shownLanguageGroups.map((group) => (
                <optgroup key={group.label} label={t(group.label)}>
                  {group.languages.map((language) => (
                    <option key={language.code} value={language.code}>
                      {language.label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
          <label>
            {t("Availability")}
            <select
              aria-label={t("Filter by availability")}
              value={filters.avail}
              onChange={(e) => changeFilters({ avail: e.target.value })}
            >
              <option value="">{t("Any availability")}</option>
              <option value="readable">{t("Read in Mochi")}</option>
              <option value="library">{t("In my library")}</option>
              <option value="offline">{t("Offline / downloaded")}</option>
            </select>
          </label>
          <label>
            {t("Sort")}
            <select
              aria-label={t("Sort search results")}
              value={filters.sort}
              onChange={(e) => changeFilters({ sort: e.target.value })}
            >
              {sortOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {t(option.label)}
                </option>
              ))}
            </select>
          </label>
        </div>
        {(activeFilters > 0 || filters.sort !== "relevance") && (
          <div
            className="search-filter-chips"
            aria-label={t("Active filters")}
          >
            {filters.author.trim() && (
              <button
                type="button"
                className="pill filter-chip"
                onClick={() => changeFilters({ author: "" })}
              >
                {t("Author: {value}", { value: filters.author.trim() })}{" "}
                <span aria-hidden>×</span>
              </button>
            )}
            {filters.genre && (
              <button
                type="button"
                className="pill filter-chip"
                onClick={() => changeFilters({ genre: "" })}
              >
                {t("Genre: {value}", { value: filters.genre })}{" "}
                <span aria-hidden>×</span>
              </button>
            )}
            {filters.decade && (
              <button
                type="button"
                className="pill filter-chip"
                onClick={() => changeFilters({ decade: "" })}
              >
                {t("Year: {value}", {
                  value:
                    decades.find(([value]) => value === filters.decade)?.[1] ||
                    filters.decade,
                })}{" "}
                <span aria-hidden>×</span>
              </button>
            )}
            {filters.lang && (
              <button
                type="button"
                className="pill filter-chip"
                onClick={() => changeFilters({ lang: "" })}
              >
                {t("Language: {value}", {
                  value:
                    languageGroupsList
                      .flatMap((group) => group.languages)
                      .find((language) => language.code === filters.lang)
                      ?.label || filters.lang,
                })}{" "}
                <span aria-hidden>×</span>
              </button>
            )}
            {filters.avail && (
              <button
                type="button"
                className="pill filter-chip"
                onClick={() => changeFilters({ avail: "" })}
              >
                {t("Availability: {value}", {
                  value:
                    filters.avail === "readable"
                      ? t("Read in Mochi")
                      : filters.avail === "library"
                        ? t("In my library")
                        : t("Offline / downloaded"),
                })}{" "}
                <span aria-hidden>×</span>
              </button>
            )}
            {filters.sort !== "relevance" && (
              <button
                type="button"
                className="pill filter-chip"
                onClick={() => changeFilters({ sort: "relevance" })}
              >
                {t("Sort: {value}", {
                  value: t(
                    sortOptions.find((option) => option.value === filters.sort)
                      ?.label || filters.sort,
                  ),
                })}{" "}
                <span aria-hidden>×</span>
              </button>
            )}
          </div>
        )}
      </section>
      {!hasCriteria && (
        <section className="search-start">
          <div className="shelf-options">
            <h2>
              {kind === "manga" ? t("Manga & manhwa") : t("From your shelves")}
            </h2>
            <button
              className="text-link"
              onClick={() =>
                app.navigate(
                  kind === "manga"
                    ? "/manga"
                    : withParams("/explore", { kind }),
                )
              }
            >
              {kind === "manga"
                ? t("Browse by manga source")
                : t("Browse popular titles")}{" "}
              →
            </button>
          </div>
          <div className="media-grid home-grid">
            {starter.map((m, index) => (
              <MediaCard
                key={m.id}
                media={m}
                entry={entries.get(m.id)}
                onOpen={app.setSelected}
                onAdd={app.add}
                priority={index < 4}
              />
            ))}
          </div>
        </section>
      )}
      {hasCriteria && (
        <div className="search-feedback">
          <p role="status">
            {t("{count} titles", { count: groups.size })}
            {(() => {
              const total =
                activeFilters + (filters.sort !== "relevance" ? 1 : 0);
              return total
                ? " · " +
                    total +
                    (total === 1 ? " " + t("filter") : " " + t("filters"))
                : "";
            })()}{" "}
            {busy
              ? " · " + t("Searching…")
              : statesList.some(([, v]) => v === "Cancelled")
                ? " · " + t("Cancelled")
                : ""}
          </p>
          {statesList.length > 0 && (
            <details>
              <summary>
                {t("Sources")} · {statesList.length}
                {unavailable
                  ? " · " + unavailable + " " + t("unavailable")
                  : ""}
              </summary>
              <div className="source-search-status">
                {statesList.map(([name, state]) => (
                  <span className="pill" key={name}>
                    {name} · {state}
                  </span>
                ))}
              </div>
            </details>
          )}
        </div>
      )}
      {!app.online && (
        <p>{t("Offline search covers your library and included titles.")}</p>
      )}
      <div className="edition-groups">
        {ranked.slice(0, limit).map(({ key, editions }) => {
          const main = editions[0];
          const row = (m: Media, i: number) => {
            const e = entries.get(m.id),
              action = actionLabel(m, e);
            return (
              <div className="edition-choice" key={m.id + "@" + m.source}>
                <div>
                  <strong>{m.source}</strong>
                  <p>
                    {t(kindLabels[m.kind])}
                    {m.year ? " · " + m.year : ""}
                    {m.mangaSource || m.textUrl || m.localFile
                      ? " · " + t("Reader available")
                      : action === "Find editions"
                        ? " · " + t("Metadata")
                        : ""}
                    {m.score && Number.isFinite(parseFloat(m.score))
                      ? " · ★ " +
                        m.score +
                        (m.ratingSource && m.ratingSource !== m.source
                          ? " " + m.ratingSource
                          : "")
                      : m.citations
                        ? " · " +
                          t("{count} citations", {
                            count: shortNumber(m.citations),
                          }) +
                          (m.ratingSource && m.ratingSource !== m.source
                            ? " · " + m.ratingSource
                            : "")
                        : ""}
                    {e?.offline ? " · " + t("On this device") : ""}
                  </p>
                  {m.tags?.length ? (
                    <p className="edition-tags">
                      {m.tags
                        .filter((tag) => tag !== "Read in Mochi")
                        .slice(0, 5)
                        .join(" · ")}
                    </p>
                  ) : null}
                </div>
                <div className="edition-actions">
                  {action !== "Find editions" && (
                    <button
                      className="button primary"
                      onClick={() => app.resume(m)}
                    >
                      {t(action)}
                    </button>
                  )}
                  <button className="button" onClick={() => app.setSelected(m)}>
                    {t("Edition details")}
                  </button>
                  {i > 0 && (
                    <button
                      className="text-link"
                      onClick={() => {
                        const canonical = discussionWork(
                          editions[0],
                          app.workspace.editionLinks,
                        );
                        app.setWorkspace((w) => ({
                          ...w,
                          editionLinks: {
                            ...w.editionLinks,
                            [m.id]: canonical,
                            [editions[0].id]: canonical,
                          },
                        }));
                        app.toast(t("Editions share one discussion ♡"));
                      }}
                    >
                      {t("Link to this work")}
                    </button>
                  )}
                </div>
              </div>
            );
          };
          return (
            <article className="edition-result" key={key}>
              <button
                className="cover-button"
                data-title-id={main.id}
                onClick={() => app.setSelected(main)}
                aria-label={"Open " + main.title}
              >
                <Cover media={main} />
              </button>
              <div>
                <h3>{main.title}</h3>
                {row(main, 0)}
                {editions.length > 1 && (
                  <details>
                    <summary>
                      {editions.length - 1}{" "}
                      {editions.length === 2
                        ? t("other edition")
                        : t("other editions")}
                    </summary>
                    {editions.slice(1).map((m, i) => row(m, i + 1))}
                  </details>
                )}
              </div>
            </article>
          );
        })}
      </div>
      {groups.size > limit && (
        <button className="button" onClick={() => setLimit((n) => n + 24)}>
          {t("Show more titles")}
        </button>
      )}
      {!busy && hasCriteria && complete && !groups.size && (
        <div className="reader-notice">
          {items.length || activeFilters || filters.sort !== "relevance" ? (
            <>
              <h3>{t("No titles match these filters")}</h3>
              <p>
                {t("Try loosening the author, genre, decade or availability filters.")}
              </p>
              <button className="button" onClick={clearFilters}>
                {t("Clear filters")}
              </button>
            </>
          ) : (
            <>
              <h3>{t("No editions found yet ✿")}</h3>
              <p>
                {t("Try an alternate title or check the source status above.")}
              </p>
              {kind && (
                <button
                  className="button"
                  onClick={() => {
                    clearAuto();
                    void search(query, "");
                  }}
                >
                  {t("Search all formats")}
                </button>
              )}{" "}
              <button
                className="button"
                onClick={() => app.navigate("/sources")}
              >
                {t("Manage sources")}
              </button>
            </>
          )}
        </div>
      )}
    </>
  );
}
