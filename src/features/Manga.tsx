import { useEffect, useState, useRef } from "react";
import {
  ArrowLeft,
  BookOpen,
  Check,
  ChevronRight,
  Download,
  LayoutGrid,
  List,
  RefreshCw,
  Search,
} from "lucide-react";
import { discussionWork } from "../../shared/media-identity";
import {
  readChapterOrder,
  saveChapterOrder,
  sortChapters,
  type ChapterOrder,
} from "../core/chapterOrder";
import { fileKeys } from "../core/storage";
import { delivery } from "../core/originals";
import { enqueueMany } from "../core/downloads";
import { useViewState, withParams } from "../core/navigation";
import { visitEntry } from "../core/history";
import { useApp } from "../core/Store";
import {
  chapterIntentProps,
  preloadMangaReader,
  titleIntentProps,
} from "../core/preload";
import { Cover } from "../components/ui";
import { Loading } from "../components/Loading";
import {
  mangaSources,
  mangaApi,
  clearMangaSearchCache,
  mangaDetails,
  chapterList,
  mangaPath,
  chapterPath,
  chapterKey,
  cacheJson,
  windowKey,
  preferredLanguage,
  preferredMangaLanguage,
  savePreferredMangaLanguage,
  isRtlLanguage,
  mangaReadingLanguages,
  mangaSourcePriority,
  mangaSourceLanguageMatches,
  supportedMangaLanguage,
  chapterWindow,
  savedChapters,
  saveLanguage,
  type Chapter,
} from "../providers/manga";
import type { Media } from "../core/types";
import { translator } from "../core/i18n";
import { normalizeInterfaceLanguage } from "../../shared/languages";

const HTML_ENTITIES: Record<string, string> = {
  nbsp: " ",
  amp: "&",
  quot: '"',
  apos: "'",
  lt: "<",
  gt: ">",
  hellip: "…",
  mdash: "—",
  ndash: "–",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  middot: "·",
  bull: "•",
};
/** Defensive plain-text fallback for descriptions cached before server cleanup. */
function plainText(value: unknown) {
  const strip = (input: string) =>
    input
      .replace(/<(script|style|noscript|template)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<[^>]*>/g, " ");
  const decode = (input: string) =>
    input
      .replace(/&#x([0-9a-f]+);?/gi, (_, code: string) => {
        try {
          return String.fromCodePoint(parseInt(code, 16));
        } catch {
          return "";
        }
      })
      .replace(/&#(\d+);?/g, (_, code: string) => {
        try {
          return String.fromCodePoint(Number(code));
        } catch {
          return "";
        }
      })
      .replace(/&([a-z][a-z0-9]+);/gi, (match, name: string) =>
        HTML_ENTITIES[name.toLowerCase()] ?? match,
      );
  let text = decode(strip(String(value ?? "")));
  text = decode(strip(text));
  return text.replace(/\s+/g, " ").trim();
}
const isMangaLanguageValue = (value: string) =>
  value === "all" ||
  mangaReadingLanguages.some((language) => language.code === value);

export function MangaBrowser({
  initial = "",
  initialSource = "mangafreak",
}: {
  initial?: string;
  initialSource?: string;
}) {
  const app = useApp();
  const t = translator(app.prefs.language);
  const uiLanguage = normalizeInterfaceLanguage(app.prefs.language);
  const params = new URLSearchParams(app.search);
  const request = useRef<AbortController | null>(null);
  const autoTimer = useRef<number | null>(null);
  const inFlight = useRef<{ source: string; query: string } | null>(null);
  const loadedResults = useRef<{ source: string; query: string } | null>(null);
  function clearAuto() {
    if (autoTimer.current !== null) {
      window.clearTimeout(autoTimer.current);
      autoTimer.current = null;
    }
  }
  const initialLanguageFilter = (() => {
    const fromUrl = params.get("lang");
    if (fromUrl && isMangaLanguageValue(fromUrl)) return fromUrl;
    try {
      const stored = localStorage.getItem("mochi.manga.browseLanguage");
      if (stored && isMangaLanguageValue(stored)) return stored;
    } catch {}
    return supportedMangaLanguage(uiLanguage) || "all";
  })();
  const initialSourceAllowed = (id: string) =>
    initialLanguageFilter === "all" ||
    id === "mangadex" ||
    mangaSourceLanguageMatches(
      mangaSources.find((s) => s.id === id) || {},
      initialLanguageFilter,
    );
  const requestedSource = params.get("source") || initialSource;
  // A source chosen by URL, query or installed addon route is intentional:
  // keep it even when it does not match the interface-language default.
  const explicitSource =
    params.has("source") || initialSource !== "mangafreak";
  const defaultSource = explicitSource
    ? requestedSource
    : initialSourceAllowed(requestedSource)
      ? requestedSource
      : initialLanguageFilter !== "all"
        ? "mangadex"
        : requestedSource;
  const [source, setSource] = useViewState("manga-source", defaultSource),
    [search, setSearch] = useViewState(
      "manga-query",
      params.get("q") || initial,
    ),
    [items, setItems] = useViewState<Media[]>("manga-items", []),
    [loading, setLoading] = useState(false),
    [error, setError] = useViewState("manga-error", ""),
    [next, setNext] = useViewState<number | null>("manga-next", null),
    [searched, setSearched] = useViewState("manga-searched", false);
  const [complete, setComplete] = useViewState("manga-complete", false);
  const [failedOffset, setFailedOffset] = useViewState(
    "manga-failed-offset",
    0,
  );
  const [layout, setLayout] = useViewState<"grid" | "list">(
    "manga-layout",
    app.prefs.layout,
  );
  const [languageFilter, setLanguageFilter] = useState(initialLanguageFilter);
  const mangaCatalogs = [
    ...mangaSources
      .slice()
      .sort(
        (a, b) =>
          mangaSourcePriority(a, uiLanguage) -
            mangaSourcePriority(b, uiLanguage) ||
          Number(b.id === initialSource) - Number(a.id === initialSource),
      )
      .filter(
        (s) =>
          languageFilter === "all" ||
          s.id === "mangadex" ||
          mangaSourceLanguageMatches(s, languageFilter),
      ),
    ...app.workspace.mangaAddons.filter((a) => a.enabled),
  ];
  async function run(s = source, q = search, offset = 0, languageOverride?: string) {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const runKey = { source: s, query: q.trim() };
    if (!offset) inFlight.current = runKey;
    setLoading(true);
    setError("");
    setComplete(false);
    setFailedOffset(offset);
    const activeLanguage = languageOverride ?? languageFilter;
    if (!offset) setNext(null);
    app.navigate(
      withParams(app.path, { source: s, q: q.trim(), lang: activeLanguage }),
      { replace: true },
    );
    setSearched(true);
    try {
      const r = await mangaApi<{ items: Media[]; next: number | null }>(
        s,
        "search",
        {
          q,
          offset: String(offset),
          ...(activeLanguage !== "all" ? { lang: activeLanguage } : {}),
        },
        controller.signal,
      );
      if (controller.signal.aborted) return;
      setItems((v) => [
        ...new Map(
          (offset ? [...v, ...r.items] : r.items).map((m) => [m.id, m]),
        ).values(),
      ]);
      setNext(r.next);
      if (!offset) loadedResults.current = runKey;
    } catch (e) {
      if (!controller.signal.aborted) {
        setError((e as Error).message);
        if (!offset) loadedResults.current = null;
      }
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
        setComplete(true);
      }
      if (inFlight.current === runKey) inFlight.current = null;
    }
  }
  useEffect(() => {
    if (!complete) void run(source, search);
    return () => {
      clearAuto();
      request.current?.abort();
    };
  }, [initial, initialSource]);
  const lastUiLanguage = useRef(uiLanguage);
  useEffect(() => {
    if (lastUiLanguage.current === uiLanguage) return;
    lastUiLanguage.current = uiLanguage;
    try {
      if (localStorage.getItem("mochi.manga.browseLanguage")) return;
    } catch {}
    if (new URLSearchParams(app.search).get("lang")) return;
    const next = supportedMangaLanguage(uiLanguage) || "all";
    setLanguageFilter(next);
    const current = mangaSources.find((item) => item.id === source);
    const mustSwitch =
      next !== "all" &&
      current &&
      current.id !== "mangadex" &&
      !mangaSourceLanguageMatches(current, next);
    clearMangaSearchCache();
    if (mustSwitch) {
      clearAuto();
      setSource("mangadex");
      void run("mangadex", search, 0, next);
    } else {
      clearAuto();
      void run(source, search, 0, next);
    }
  }, [uiLanguage]);
  return (
    <>
      <form
        className="discover-search"
        onSubmit={(e) => {
          e.preventDefault();
          clearAuto();
          app.navigate(
            withParams("/search", { kind: "manga", q: search.trim() }),
          );
        }}
      >
        <Search size={20} />
        <input
          aria-label={t("Search manga to read")}
          placeholder={t("Which manga are you looking for?")}
          value={search}
          maxLength={150}
          onChange={(e) => {
            const value = e.target.value;
            setSearch(value);
            clearAuto();
            autoTimer.current = window.setTimeout(() => {
              autoTimer.current = null;
              void run(source, value);
            }, 350);
          }}
        />
        <button
          className="button"
          aria-busy={loading}
          aria-label={t("Search manga")}
          type="button"
          onClick={() => {
            clearAuto();
            const queryKey = search.trim();
            const pending = inFlight.current;
            const loaded = loadedResults.current;
            const samePending =
              pending?.source === source && pending?.query === queryKey;
            const sameLoaded =
              complete &&
              loaded?.source === source &&
              loaded?.query === queryKey;
            // A live auto-search may have already started or completed the
            // exact same query; do not issue a redundant duplicate request.
            if (!error && (samePending || sameLoaded)) return;
            clearMangaSearchCache();
            void run();
          }}
        >
          {t("Search {name}", {
            name:
              mangaCatalogs.find((s) => s.id === source)?.name || "manga",
          })}
        </button>
        <button className="button primary" type="submit">
          {t("Search all manga sources")}
        </button>
      </form>
      <div className="browse-heading">
        <h2>{t("Browse by source")}</h2>
        {loading && items.length > 0 && (
          <span className="chapter-count" role="status">
            {t("Loading…")}
          </span>
        )}
        <div className="view-switch" role="group" aria-label={t("Manga view")}>
          <button
            aria-pressed={layout === "grid"}
            aria-label={t("Cover grid")}
            onClick={() => setLayout("grid")}
          >
            <LayoutGrid size={18} />
          </button>
          <button
            aria-pressed={layout === "list"}
            aria-label={t("Detailed list")}
            onClick={() => setLayout("list")}
          >
            <List size={19} />
          </button>
        </div>
      </div>
      <div className="manga-language-filter">
        <label className="cozy-field">
          <span className="cozy-field-label">{t("Reading language")}</span>
          <select
            aria-label={t("Reading language")}
            value={languageFilter}
            onChange={(e) => {
              const value = isMangaLanguageValue(e.target.value)
                ? e.target.value
                : "all";
              clearAuto();
              setLanguageFilter(value);
              try {
                localStorage.setItem("mochi.manga.browseLanguage", value);
              } catch {}
              // The browse filter is saved as the chapter preference only when
              // the reader explicitly chooses a language in this control.
              if (value !== "all") savePreferredMangaLanguage(value);
              const current = mangaSources.find((s) => s.id === source);
              const nextSource =
                value !== "all" &&
                current &&
                current.id !== "mangadex" &&
                !mangaSourceLanguageMatches(current, value)
                  ? "mangadex"
                  : source;
              if (nextSource !== source) setSource(nextSource);
              clearMangaSearchCache();
              void run(nextSource, search, 0, value);
            }}
          >
            <option value="all">{t("All languages")}</option>
            {mangaReadingLanguages.map((language) => (
              <option key={language.code} value={language.code}>
                {language.label}
              </option>
            ))}
          </select>
        </label>
        {preferredMangaLanguage() !== uiLanguage && (
          <span className="chapter-count">
            {t("Chapters prefer {language}", {
              language:
                mangaReadingLanguages.find(
                  (language) => language.code === preferredMangaLanguage(),
                )?.label || preferredMangaLanguage(),
            })}
          </span>
        )}
      </div>
      <div className="library-tabs" aria-label={t("Manga sources")}>
        {mangaCatalogs.map((s) => (
          <button
            key={s.id}
            className={source === s.id ? "active" : ""}
            aria-pressed={source === s.id}
            onClick={() => {
              clearAuto();
              setSource(s.id);
              setNext(null);
              void run(s.id);
            }}
          >
            {s.name}
          </button>
        ))}
      </div>
      {error && (
        <div className="reader-notice" role="alert">
          <p>{error}</p>
          <button
            className="button"
            onClick={() => void run(source, search, failedOffset)}
          >
            {t("Retry search")}
          </button>
          <p>
            {t("Try another installed source if this one is unavailable.")}
          </p>
        </div>
      )}
      {loading && !items.length && (
        <Loading label={t("Finding manga from your selected source…")} />
      )}
      {!search && (
        <button
          className="delivery-strip"
          onPointerEnter={() => void preloadMangaReader()}
          onFocus={() => void preloadMangaReader()}
          onClick={() => app.resume(delivery)}
        >
          <img src="/assets/sprouts-4.webp" width="46" height="46" alt="" />
          <span>
            <strong>{t("The Last Delivery")}</strong>
            <small>{t("Included · 2 chapters")}</small>
          </span>
          <span>
            {t("Read now")} <ChevronRight size={16} />
          </span>
        </button>
      )}
      <div
        className="manga-results browse-results"
        data-view={layout}
        aria-label={t("Manga results")}
        aria-busy={loading}
      >
        {items.map((m, index) => (
          <button
            className="manga-result"
            key={m.sourceId}
            data-title-id={m.id}
            aria-label={"View chapters: " + m.title + " · " + m.source}
            {...titleIntentProps(m)}
            onClick={() =>
              app.navigate(mangaPath(source, m.sourceId!), { focusTitle: m.id })
            }
          >
            <Cover media={m} priority={index < 4} />
            <span>
              <strong>{m.title}</strong>
              <small>
                {(() => {
                  const creator = plainText(m.creator);
                  return creator && creator !== "Manga source"
                    ? creator
                    : m.source;
                })()}
              </small>
            </span>
            <ChevronRight size={18} />
          </button>
        ))}
      </div>
      {searched && !loading && !error && !items.length && (
        <div className="reader-notice">
          <h3>{t("No matching manga yet")}</h3>
          <p>{t("Try an alternate title or switch source above.")}</p>
        </div>
      )}
      {next !== null && (
        <button
          className="button"
          disabled={loading || search.trim() !== (params.get("q") || "")}
          onClick={() => void run(source, search, next)}
        >
          {t("More manga")}
        </button>
      )}
      {!searched && (
        <div className="reader-notice">
          <BookOpen size={35} />
          <h3>{t("Pick a story, stay a little longer.")}</h3>
          <p>
            {t("The installed sources support chapter lists and our own reader.")}
          </p>
        </div>
      )}
    </>
  );
}

export function MangaTitle({ source, id }: { source: string; id: string }) {
  const app = useApp();
  const t = translator(app.prefs.language);
  const moreRequest = useRef<AbortController | null>(null);
  const [media, setMedia] = useViewState<Media | undefined>(
      "chapter-media",
      undefined,
    ),
    [chapters, setChapters] = useViewState<Chapter[]>("chapter-list", []),
    [language, setLanguage] = useState(() => preferredLanguage(source, id)),
    [next, setNext] = useViewState<number | null>("chapter-next", null),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [retry, setRetry] = useState(0),
    [saved, setSaved] = useState<Set<string>>(new Set()),
    [filter, setFilter] = useViewState("chapter-filter", ""),
    [selected, setSelected] = useState<Set<string>>(new Set()),
    [fallback, setFallback] = useState<{
      requested: string;
      shown: string;
    } | null>(null),
    [order, setOrder] = useState<ChapterOrder>(() => readChapterOrder());
  function changeOrder(next: ChapterOrder) {
    setOrder(next);
    saveChapterOrder(next);
  }
  const [loadedLanguage, setLoadedLanguage] = useViewState(
    "chapter-loaded-language",
    "",
  );
  useEffect(() => {
    if (media && !retry) return;
    const c = new AbortController();
    mangaDetails(source, id, c.signal)
      .then((m) => {
        if (!c.signal.aborted) setMedia(m);
      })
      .catch((e) => {
        if (!c.signal.aborted) setError(e.message);
      });
    return () => c.abort();
  }, [source, id, retry]);
  useEffect(() => {
    const available = (media?.languages || []).filter(Boolean);
    if (!available.length || available.includes(language)) return;
    const next = available.includes("en") ? "en" : available[0];
    if (next && next !== language) {
      saveLanguage(source, id, next);
      setLanguage(next);
    }
  }, [source, id, language, media?.languages?.join("|")]);
  useEffect(() => {
    moreRequest.current?.abort();
    if (loadedLanguage === language && !retry) {
      setLoading(false);
      return;
    }
    const c = new AbortController();
    setLoading(true);
    setError("");
    setLoadedLanguage("");
    saveLanguage(source, id, language);
    (async () => {
      const requested = language;
      let result = !navigator.onLine
        ? await chapterWindow(source, id, "", c.signal)
        : await chapterList(source, id, requested, 0, c.signal);
      if (c.signal.aborted) return;
      if (source !== "mochi") {
        const saved = await savedChapters().catch(() => []);
        if (c.signal.aborted) return;
        const extras = saved
          .filter(
            (item) =>
              item.source === source &&
              item.chapterInfo &&
              (item.mangaId === id || (media?.id && item.mediaId === media.id)),
          )
          .map((item) => item.chapterInfo!);
        if (extras.length)
          result = {
            ...result,
            chapters: [
              ...new Map(
                [...result.chapters, ...extras].map((ch) => [ch.id, ch]),
              ).values(),
            ],
          };
      }
      if (!result.chapters.length && navigator.onLine && requested !== "all") {
        const known = media?.languages?.length
          ? media.languages
          : (await mangaDetails(source, id, c.signal).catch(() => undefined))
              ?.languages || [];
        if (c.signal.aborted) return;
        const available = [...new Set(known.filter(Boolean))].filter(
          (candidate) => candidate !== requested,
        );
        const preferred = preferredMangaLanguage();
        available.sort(
          (a, b) =>
            Number(b === preferred) - Number(a === preferred) ||
            Number(b === "en") - Number(a === "en"),
        );
        for (const candidate of available) {
          try {
            const alt = await chapterList(
              source,
              id,
              candidate,
              0,
              c.signal,
            );
            if (c.signal.aborted) return;
            if (alt.chapters.length) {
              result = alt;
              saveLanguage(source, id, candidate);
              setFallback({ requested, shown: candidate });
              setChapters(alt.chapters);
              setNext(alt.next);
              setLoadedLanguage(candidate);
              setLanguage(candidate);
              return;
            }
          } catch {
            if (c.signal.aborted) return;
          }
        }
      }
      setFallback(null);
      setChapters(result.chapters);
      setNext(result.next);
      setLoadedLanguage(requested);
    })()
      .catch((e) => {
        if (!c.signal.aborted) setError(e.message);
      })
      .finally(() => {
        if (!c.signal.aborted) setLoading(false);
      });
    return () => {
      c.abort();
      moreRequest.current?.abort();
    };
  }, [source, id, language, retry]);
  useEffect(() => {
    if (source === "mochi") {
      setSaved(new Set(chapters.map((c) => c.id)));
      return;
    }
    let active = true;
    // Keys ending in :download are committed chapters. Page and :pending
    // records must never make an incomplete chapter available offline.
    if (!chapters.length) return;
    const refresh = () =>
      fileKeys("manga:" + source + ":")
        .then((keys) => {
          if (!active) return;
          const stored = new Set(keys);
          setSaved(
            new Set(
              chapters
                .filter((c) => stored.has(chapterKey(source, c.id)))
                .map((c) => c.id),
            ),
          );
        })
        .catch(() => {
          if (active) setSaved(new Set());
        });
    void refresh();
    window.addEventListener("mochi:downloaded", refresh);
    return () => {
      active = false;
      window.removeEventListener("mochi:downloaded", refresh);
    };
  }, [chapters, source]);
  async function more() {
    if (
      next === null ||
      loading ||
      (moreRequest.current && !moreRequest.current.signal.aborted)
    )
      return;
    setError("");
    const c = new AbortController();
    moreRequest.current = c;
    setLoading(true);
    try {
      const d = await chapterList(source, id, language, next, c.signal);
      if (c.signal.aborted) return;
      setChapters((v) => [
        ...new Map([...v, ...d.chapters].map((ch) => [ch.id, ch])).values(),
      ]);
      setNext(d.next);
    } catch (e) {
      if (!c.signal.aborted) setError((e as Error).message);
    } finally {
      if (moreRequest.current === c) moreRequest.current = null;
      if (!c.signal.aborted) setLoading(false);
    }
  }
  const [limit, setLimit] = useViewState("chapter-limit", 80);
  const visible = chapters
    .filter((c) => app.online || saved.has(c.id))
    .filter(
      (c) =>
        !filter ||
        [
          c.number,
          c.title,
          c.group,
          c.language,
          c.volume || "",
          c.id,
        ]
          .join(" ")
          .toLowerCase()
          .includes(filter.toLowerCase()),
    );
  const ordered = sortChapters(visible, order);
  const readingOrder = sortChapters(visible, "asc");
  const selectable = source !== "mochi" && app.online;
  const selectedVisible = visible.filter((c) => selected.has(c.id));
  const allSelected =
    visible.length > 0 && visible.every((c) => selected.has(c.id));
  function toggleChapter(chapterId: string) {
    setSelected((previous) => {
      const next = new Set(previous);
      if (next.has(chapterId)) next.delete(chapterId);
      else next.add(chapterId);
      return next;
    });
  }
  function toggleSelectAll() {
    setSelected((previous) => {
      const next = new Set(previous);
      if (visible.every((c) => next.has(c.id)))
        visible.forEach((c) => next.delete(c.id));
      else visible.forEach((c) => next.add(c.id));
      return next;
    });
  }
  useEffect(() => {
    setSelected((previous) => {
      if (!previous.size) return previous;
      const known = new Set(chapters.map((c) => c.id));
      const next = new Set([...previous].filter((id) => known.has(id)));
      return next.size === previous.size ? previous : next;
    });
  }, [chapters]);
  const libraryEntry = media
    ? app.entries.find((e) => e.media.id === media.id)
    : undefined;
  const historyVisit = app.history.find(
    (item) => item.mediaId === (media?.id || source + ":" + id),
  );
  const visit = historyVisit ? visitEntry(historyVisit) : undefined;
  const last = libraryEntry?.reader ?? visit?.reader;
  const resume =
    last?.source === source &&
    last.mangaId === id &&
    visible.find((c) => c.id === last.chapterId);
  const start = resume || readingOrder[0];
  const resumeIndex = resume ? readingOrder.indexOf(resume) : 0;
  const resumedPage =
    resume && typeof last?.page === "number" ? Math.max(0, last.page) + 1 : 0;
  const inLibrary = Boolean(libraryEntry);
  const languageName = (code: string) =>
    new Intl.DisplayNames([app.prefs.language || "en"], {
      type: "language",
    }).of(code) ||
    mangaReadingLanguages.find((language) => language.code === code)?.label ||
    code;
  const description = plainText(media?.description);
  const nextDownloads = readingOrder
    .slice(resumeIndex)
    .filter((c) => !saved.has(c.id))
    .slice(0, 5);
  const queueChapters = (list: Chapter[]) => {
    if (!media || !list.length) return;
    try {
      enqueueMany(
        list.map((c) => ({ media, source, chapter: c.id, chapterInfo: c })),
      );
      if (!app.entries.some((e) => e.media.id === media.id)) app.add(media);
      app.toast(
        t("{count} chapters queued for offline reading ♡", {
          count: list.length,
        }),
      );
    } catch (e) {
      app.toast((e as Error).message);
    }
  };
  function openChapter(c: Chapter) {
    app.toast("");
    void cacheJson(windowKey(source, id, language), {
      chapters,
      next,
    }).catch(() => {});
    app.navigate(chapterPath(source, id, c.id));
  }
  const available = media?.languages?.length ? media.languages : ["en"];
  const rtl = isRtlLanguage(language);
  return (
    <>
      <button
        className="text-link"
        onClick={() => app.back("/manga", "@browse")}
      >
        <ArrowLeft size={16} />
        {app.backLabel || t("Manga sources")}
      </button>
      {media && (
        <div className="manga-title">
          <div className="manga-title-cover">
            <Cover media={media} />
          </div>
          <div>
            <span className="eyebrow">
              {media.source} · {t("YOUR READING CORNER")}
            </span>
            <h2 dir={rtl ? "rtl" : undefined}>{media.title}</h2>
            {description && (
              <p
                className="description"
                dir={rtl ? "rtl" : undefined}
                lang={language || undefined}
              >
                {description}
              </p>
            )}
            <div className="row">
              {start && (
                <button
                  className="button primary"
                  {...chapterIntentProps(source, start.id)}
                  onClick={() => openChapter(start)}
                >
                  <BookOpen size={17} />
                  {resume
                    ? resumedPage > 1
                      ? t("Resume chapter {number} · page {page}", {
                          number: start.number || start.title || "special",
                          page: resumedPage,
                        })
                      : t("Resume chapter {number}", {
                          number: start.number || start.title || "special",
                        })
                    : t("Read chapter {number}", {
                        number: start.number || start.title || "special",
                      })}
                </button>
              )}
              <button
                className="button"
                disabled={inLibrary}
                onClick={() => {
                  if (!inLibrary) app.add(media);
                }}
              >
                {inLibrary ? t("In your library ♡") : t("Add to library")}
              </button>
              <button
                className="button"
                onClick={() =>
                  app.navigate(
                    "/community?media=" +
                      encodeURIComponent(
                        discussionWork(media, app.workspace.editionLinks),
                      ) +
                      "&title=" +
                      encodeURIComponent(media.title),
                  )
                }
              >
                {t("Discuss this manga")}
              </button>
            </div>
          </div>
        </div>
      )}
      <div className="chapter-heading">
        <div className="chapter-heading-copy">
          <span className="eyebrow">{t("YOUR READING LIST")}</span>
          <h2>{t("Chapters")}</h2>
          <span className="chapter-count">
            {ordered.length} {ordered.length === 1 ? "chapter" : "chapters"} ·{" "}
            {order === "desc" ? t("Latest first") : t("Oldest first")}
            {selectedVisible.length > 0
              ? ` · ${selectedVisible.length} selected`
              : ""}
            {loading && chapters.length > 0 ? ` · ${t("Loading…")}` : ""}
          </span>
        </div>
        <div className="chapter-toolbar">
          <div className="chapter-toolbar-fields">
            <label className="cozy-field">
              <span className="cozy-field-label">{t("Language")}</span>
              <select
                aria-label={t("Chapter language")}
                value={language}
                onChange={(e) => {
                  setFilter("");
                  setLimit(80);
                  setSelected(new Set());
                  setFallback(null);
                  setLanguage(e.target.value);
                }}
              >
                {[...new Set(["en", ...available])].map((l) => (
                  <option key={l} value={l}>
                    {new Intl.DisplayNames([app.prefs.language || "en"], {
                      type: "language",
                    }).of(l) || l}
                  </option>
                ))}
              </select>
            </label>
            <label className="cozy-field">
              <span className="cozy-field-label">{t("Order")}</span>
              <select
                aria-label={t("Chapter order")}
                value={order}
                onChange={(e) =>
                  changeOrder(e.target.value === "asc" ? "asc" : "desc")
                }
              >
                <option value="desc">{t("Latest first")}</option>
                <option value="asc">{t("Oldest first")}</option>
              </select>
            </label>
            <label className="cozy-field cozy-field-search">
              <span className="cozy-field-label">{t("Find a chapter")}</span>
              <span className="cozy-input-wrap">
                <Search size={15} aria-hidden="true" />
                <input
                  aria-label={t("Find a chapter")}
                  placeholder={t("Chapter number or title…")}
                  value={filter}
                  onChange={(e) => {
                    setLimit(80);
                    setFilter(e.target.value);
                    setSelected(new Set());
                  }}
                />
              </span>
            </label>
          </div>
          {source !== "mochi" && app.online && visible.length > 0 && (
            <div className="chapter-toolbar-actions">
              {visible.length > 5 && (
                <button
                  className="button"
                  disabled={!media || !nextDownloads.length}
                  onClick={() => queueChapters(nextDownloads)}
                >
                  <Download size={15} />
                  {nextDownloads.length
                    ? t("Save next {count}", { count: nextDownloads.length })
                    : t("Saved offline")}
                </button>
              )}
              <button
                className="button subtle"
                onClick={toggleSelectAll}
                disabled={!visible.length}
              >
                <Check size={15} />
                {allSelected ? t("Deselect all") : t("Select all")}
              </button>
              {selectedVisible.length > 0 && !allSelected && (
                <button
                  className="text-link chapter-clear-selection"
                  onClick={() => setSelected(new Set())}
                >
                  {t("Clear")}
                </button>
              )}
              <button
                className="button primary"
                disabled={
                  !media ||
                  (selectedVisible.length > 0
                    ? !selectedVisible.some((c) => !saved.has(c.id))
                    : !visible.some((c) => !saved.has(c.id)))
                }
                onClick={() => {
                  const target =
                    selectedVisible.length > 0 ? selectedVisible : visible;
                  queueChapters(target.filter((c) => !saved.has(c.id)));
                  if (selectedVisible.length > 0) setSelected(new Set());
                }}
              >
                <Download size={15} />
                {selectedVisible.length > 0
                  ? t("Download selected ({count})", {
                      count: selectedVisible.length,
                    })
                  : t("Download listed chapters")}
              </button>
            </div>
          )}
        </div>
      </div>
      {error && (
        <div className="reader-notice" role="alert">
          <p>{error}</p>
          <button className="button" onClick={() => setRetry((v) => v + 1)}>
            <RefreshCw size={15} />
            {t("Retry")}
          </button>
        </div>
      )}
      {fallback && (
        <div className="reader-notice" role="status">
          <p>
            {t(
              "No {requested} chapters for this edition — showing {shown} instead.",
              {
                requested: languageName(fallback.requested),
                shown: languageName(fallback.shown),
              },
            )}
          </p>
        </div>
      )}
      {loading && !chapters.length && <Loading />}
      <div className="chapter-list" aria-busy={loading}>
        {!visible.length && filter && (
          <button className="button" onClick={() => setFilter("")}>
            {t("No matches · Clear filter")}
          </button>
        )}
        {ordered.slice(0, limit).map((c) => (
          <div
            className={
              "chapter-row-wrap" +
              (selectable ? " is-selectable" : "") +
              (selected.has(c.id) ? " is-selected" : "")
            }
            key={c.id}
          >
            {selectable && (
              <label
                className="chapter-select"
                title={
                  selected.has(c.id)
                    ? t("Remove from download selection")
                    : t("Select for download")
                }
              >
                <input
                  type="checkbox"
                  checked={selected.has(c.id)}
                  aria-label={
                    "Select chapter " + (c.number || c.title || "special")
                  }
                  onChange={() => toggleChapter(c.id)}
                />
                <span className="chapter-select-mark" aria-hidden="true">
                  <Check size={14} strokeWidth={3} />
                </span>
              </label>
            )}
            <button
              className="chapter-row"
              {...chapterIntentProps(source, c.id)}
              onClick={() => openChapter(c)}
            >
              <BookOpen size={19} />
              <span>
                <strong>
                  {t("Chapter {number}", {
                    number: c.number || "special",
                  })}
                  {c.title ? " · " + c.title : ""}
                </strong>
                <small>
                  {c.volume ? t("Vol. {volume}") + " · " : ""}
                  {c.group}
                  {c.pages ? " · " + t("{count} pages", { count: c.pages }) : ""}
                  {saved.has(c.id) ? " · " + t("Saved offline ♡") : ""}
                  {libraryEntry?.chapterProgress?.[c.id]?.completed
                    ? " · " + t("Read")
                    : libraryEntry?.chapterProgress?.[c.id]?.page
                      ? " · " +
                        t("Page {page}", {
                          page: libraryEntry.chapterProgress[c.id].page + 1,
                        })
                      : ""}
                </small>
              </span>
              <ChevronRight size={18} />
            </button>
          </div>
        ))}
      </div>
      {!loading && !error && !chapters.length && (
        <div className="reader-notice">
          <h3>{t("No chapters in this language")}</h3>
          <p>{t("Choose another language above, or try another manga source.")}</p>
          <button
            className="button"
            onClick={() =>
              app.navigate(
                "/manga/search/" + encodeURIComponent(media?.title || ""),
              )
            }
          >
            {t("Find another edition")}
          </button>
        </div>
      )}
      {!app.online && !loading && chapters.length > 0 && saved.size === 0 && (
        <div className="reader-notice">
          <h3>{t("No saved chapters in this language")}</h3>
          <p>
            {t(
              "Choose a language with downloaded chapters, or connect to download this edition.",
            )}
          </p>
        </div>
      )}
      {ordered.length > limit ? (
        <button className="button" onClick={() => setLimit((v) => v + 80)}>
          {t("Show more chapters · {count} remaining", {
            count: ordered.length - limit,
          })}
        </button>
      ) : (
        next !== null &&
        app.online && (
          <button
            className="button"
            disabled={loading}
            onClick={() => void more()}
          >
            {loading ? t("Loading…") : t("Load more chapters")}
          </button>
        )
      )}
    </>
  );
}
