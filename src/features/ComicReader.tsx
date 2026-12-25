import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useApp } from "../core/Store";
import { translator } from "../core/i18n";
import { ZoomSurface } from "../components/ZoomSurface";
import { stripWindow } from "../core/reader-performance";
import { comicUrlWindow } from "../core/reader-formats";
import {
  comicStripWindow,
  smartComicSpreads,
} from "../core/reader/reader-interaction";
import { createComicAssetCache } from "../core/reader/comic-assets";
import type { ComicPageAsset } from "../core/reader/comic-assets";

export type { ComicPageAsset } from "../core/reader/comic-assets";

export function ComicReader({
  pages,
  page,
  mediaId,
  onPage,
  immersive,
  wide,
}: {
  pages: ComicPageAsset[];
  page: number;
  mediaId: string;
  onPage: (page: number) => void;
  immersive: boolean;
  wide: boolean;
}) {
  const app = useApp();
  const t = translator(app.prefs.language);
  const stripRef = useRef<HTMLDivElement>(null);
  const [urls, setUrls] = useState<Record<number, string>>({});
  const cacheRef = useRef<ReturnType<typeof createComicAssetCache> | null>(null);
  if (!cacheRef.current)
    cacheRef.current = createComicAssetCache({
      onChange: (next) => setUrls(next),
    });
  const [ratios, setRatios] = useState<Record<number, number>>({});
  const [mode, setMode] = useState<"paged" | "vertical">(() => {
    try {
      return localStorage.getItem("mochi.comic.layout") === "vertical"
        ? "vertical"
        : "paged";
    } catch {
      return "paged";
    }
  });
  const [direction, setDirection] = useState<"rtl" | "ltr">(() => {
    try {
      return localStorage.getItem("mochi.comic.direction") === "rtl"
        ? "rtl"
        : "ltr";
    } catch {
      return "ltr";
    }
  });
  const [coverAlone, setCoverAlone] = useState(() => {
    try {
      return localStorage.getItem("mochi.comic.coverAlone") === "1";
    } catch {
      return false;
    }
  });
  const spread = mode === "paged" && !!app.prefs.comicSpreads && wide;
  const safePage = Math.max(0, Math.min(Math.max(0, pages.length - 1), page));
  const groups = useMemo(
    () =>
      spread
        ? smartComicSpreads(pages.length, (index) => ratios[index], {
            coverAlone,
          })
        : [],
    [spread, pages.length, ratios, coverAlone],
  );
  const activeGroupIndex = spread
    ? Math.max(
        0,
        groups.findIndex((group) => group.includes(safePage)),
      )
    : -1;
  const spreadPages = spread
    ? groups[activeGroupIndex] || [safePage]
    : [safePage];
  const step = spread ? Math.max(1, spreadPages.length) : 1;

  useEffect(() => {
    try {
      localStorage.setItem("mochi.comic.layout", mode);
    } catch {}
  }, [mode]);
  useEffect(() => {
    try {
      localStorage.setItem("mochi.comic.direction", direction);
    } catch {}
  }, [direction]);
  useEffect(() => {
    try {
      localStorage.setItem("mochi.comic.coverAlone", coverAlone ? "1" : "0");
    } catch {}
  }, [coverAlone]);
  useEffect(() => {
    const cache = cacheRef.current;
    return () => {
      cache?.dispose();
    };
  }, []);

  // Only the current pages and a bounded neighborhood keep object URLs alive.
  // Archive assets are streamed lazily on demand and revoked outside the window.
  // The cache invalidates pending loads when the page set changes, so a stale
  // archive read can never resolve into the new chapter.
  useEffect(() => {
    if (!pages.length) return;
    const window =
      mode === "paged"
        ? comicUrlWindow({
            page: safePage,
            count: pages.length,
            radius: 2,
            spread: spreadPages.length > 1,
          })
        : (() => {
            const range = stripWindow(safePage, pages.length, 2);
            const indices: number[] = [];
            for (let i = range.start; i <= range.end; i++) indices.push(i);
            return indices;
          })();
    setUrls(cacheRef.current!.sync(pages, window));
    // `urls` intentionally omitted: the cache owns the URL lifecycle.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pages, safePage, mode, spread, spreadPages.length]);

  // Vertical strip observers report the page currently in the reading band.
  useEffect(() => {
    if (mode !== "vertical") return;
    const node = stripRef.current;
    if (!node) return;
    const visible = new Set<Element>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) visible.add(entry.target);
          else visible.delete(entry.target);
        }
        if (!visible.size) return;
        let best = safePage;
        let bestTop = Number.POSITIVE_INFINITY;
        for (const element of visible) {
          const index = Number((element as HTMLElement).dataset.comicPage);
          const top = (element as HTMLElement).getBoundingClientRect().top;
          if (Number.isFinite(index) && top < bestTop) {
            bestTop = top;
            best = index;
          }
        }
        if (best !== safePage) onPage(best);
      },
      { rootMargin: "-15% 0px -60% 0px" },
    );
    node
      .querySelectorAll<HTMLElement>("[data-comic-page]")
      .forEach((slot) => observer.observe(slot));
    return () => observer.disconnect();
  }, [mode, safePage, onPage, pages.length]);

  useEffect(() => {
    if (mode !== "vertical") return;
    const node = stripRef.current;
    const slot = node?.querySelector<HTMLElement>(
      '[data-comic-page="' + safePage + '"]',
    );
    if (!slot) return;
    const rect = slot.getBoundingClientRect();
    if (rect.top < -12 || rect.bottom > window.innerHeight + 12)
      slot.scrollIntoView({ block: "start" });
  }, [mode, safePage]);

  const recordRatio = (index: number, image: HTMLImageElement) => {
    if (!image.naturalWidth || !image.naturalHeight) return;
    const ratio = image.naturalWidth / image.naturalHeight;
    setRatios((previous) =>
      Math.abs((previous[index] || 0) - ratio) < 0.001
        ? previous
        : { ...previous, [index]: ratio },
    );
  };

  const strip = mode === "vertical" ? stripWindow(safePage, pages.length, 2) : null;
  const stripDom = comicStripWindow({
    page: safePage,
    count: pages.length,
    radius: 2,
  });
  const stepComic = (delta: number) => {
    if (mode !== "paged") return;
    if (spread && groups.length) {
      const current = Math.max(
        0,
        groups.findIndex((group) => group.includes(safePage)),
      );
      const next = current + delta;
      if (next < 0 || next >= groups.length) return;
      onPage(groups[next][0]);
      return;
    }
    const next = safePage + delta * step;
    if (next < 0 || next >= pages.length) return;
    onPage(next);
  };
  const visualStep = (raw: number) =>
    stepComic(direction === "rtl" ? -raw : raw);

  const renderStripPage = (index: number) => {
    const active = Boolean(
      strip && index >= strip.start && index <= strip.end,
    );
    const ratio = ratios[index] || 0.7;
    return (
      <figure
        key={index}
        className="comic-strip-page"
        data-comic-page={index}
        style={active ? undefined : { aspectRatio: ratio }}
      >
        {active && urls[index] ? (
          <img
            src={urls[index]}
            alt={t("Comic page {page}", { page: index + 1 })}
            loading="lazy"
            decoding="async"
            onLoad={(e) => recordRatio(index, e.currentTarget)}
          />
        ) : active ? (
          <div className="comic-placeholder" aria-hidden="true" />
        ) : null}
      </figure>
    );
  };
  const stripIndexes: number[] = [];
  if (!stripDom.virtualized) {
    for (let index = 0; index < pages.length; index++) stripIndexes.push(index);
  } else {
    for (let index = stripDom.start; index <= stripDom.end; index++)
      stripIndexes.push(index);
  }
  const stripSpacer = (count: number) => (
    <div
      key={"spacer-" + count}
      className="comic-strip-spacer"
      aria-hidden="true"
      style={{ height: Math.max(0, Math.round(count * 520)) + "px" }}
    />
  );

  return (
    <div
      className="comic-reader"
      data-comic-total-pages={pages.length}
      data-comic-live-urls={Object.keys(urls).length}
      data-comic-layout={mode}
      data-comic-direction={direction}
      data-comic-smart-spreads={spread ? "1" : "0"}
      data-comic-virtualized={stripDom.virtualized ? "1" : "0"}
    >
      <div
        className="comic-controls"
        role="group"
        aria-label={t("Comic controls")}
      >
        <label>
          <input
            type="checkbox"
            aria-label={t("Double-page comic spreads on wide screens")}
            checked={!!app.prefs.comicSpreads}
            onChange={(e) =>
              app.setPrefs({ comicSpreads: e.target.checked })
            }
          />{" "}
          {t("Double-page comic spreads on wide screens")}
        </label>
        <label>
          {t("Layout")}
          <select
            aria-label={t("Comic layout")}
            style={{ minHeight: 44 }}
            value={mode}
            onChange={(e) => setMode(e.target.value as "paged" | "vertical")}
          >
            <option value="paged">{t("Paged")}</option>
            <option value="vertical">{t("Vertical strip")}</option>
          </select>
        </label>
        <label>
          {t("Direction")}
          <select
            aria-label={t("Comic reading direction")}
            style={{ minHeight: 44 }}
            value={direction}
            onChange={(e) =>
              setDirection(e.target.value as "ltr" | "rtl")
            }
          >
            <option value="ltr">{t("Left to right")}</option>
            <option value="rtl">{t("Right to left · manga")}</option>
          </select>
        </label>
        <label>
          <input
            type="checkbox"
            aria-label={t("Keep cover page solo in spreads")}
            checked={coverAlone}
            onChange={(e) => setCoverAlone(e.target.checked)}
          />{" "}
          {t("Keep cover page solo")}
        </label>
        <div className="comic-nav">
          <button
            type="button"
            className="icon-button"
            aria-label={t("Previous comic page")}
            disabled={safePage <= 0}
            onClick={() => stepComic(-1)}
          >
            <ChevronLeft size={18} />
          </button>
          <span>
            {safePage + 1} / {Math.max(1, pages.length)}
          </span>
          <button
            type="button"
            className="icon-button"
            aria-label={t("Next comic page")}
            disabled={safePage >= pages.length - 1}
            onClick={() => stepComic(1)}
          >
            <ChevronRight size={18} />
          </button>
        </div>
      </div>
      {mode === "paged" ? (
        <ZoomSurface
          pageKey={mediaId + ":" + spreadPages.join("-")}
          controls={!immersive}
          onStep={visualStep}
        >
          <div
            className={"comic-spread" + (direction === "rtl" ? " rtl" : "")}
            role="group"
            aria-label={t("Comic page {page}", { page: safePage + 1 })}
            style={{
              flexDirection: direction === "rtl" ? "row-reverse" : undefined,
            }}
          >
            {spreadPages.map((index, position) =>
              urls[index] ? (
                <img
                  key={"page-" + index}
                  src={urls[index]}
                  alt={t("Comic page {page}", { page: index + 1 })}
                  decoding="async"
                  fetchPriority={position === 0 ? "high" : "auto"}
                  onLoad={(e) => recordRatio(index, e.currentTarget)}
                />
              ) : (
                <div
                  key={"placeholder-" + index}
                  className="comic-placeholder"
                  aria-hidden="true"
                />
              ),
            )}
          </div>
        </ZoomSurface>
      ) : (
        <ZoomSurface
          pageKey={"comic-strip:" + mediaId}
          controls={!immersive}
          className="zoom-surface-strip"
        >
          <div
            className="comic-strip"
            ref={stripRef}
            tabIndex={0}
            role="region"
            aria-label={t("Comic pages")}
          >
            {stripDom.virtualized &&
              stripDom.start > 0 &&
              stripSpacer(stripDom.start)}
            {stripIndexes.map(renderStripPage)}
            {stripDom.virtualized &&
              stripDom.end < pages.length - 1 &&
              stripSpacer(pages.length - 1 - stripDom.end)}
          </div>
        </ZoomSurface>
      )}
    </div>
  );
}
