import { useEffect, useRef, useState } from "react";
import { useApp } from "../core/Store";
import { ZoomSurface } from "../components/ZoomSurface";
import { stripWindow } from "../core/reader-performance";
import { comicUrlWindow } from "../core/reader-formats";

export interface ComicPageAsset {
  name: string;
  type: string;
  /** Eager bytes for small in-memory maps; streamed archives use `load`. */
  bytes?: Uint8Array;
  load?: () => Promise<Uint8Array>;
}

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
  const cacheRef = useRef(new Map<number, string>());
  const pendingRef = useRef(new Set<number>());
  const keepRef = useRef(new Set<number>());
  const lastPagesRef = useRef<ComicPageAsset[] | null>(null);
  const mountedRef = useRef(true);
  const stripRef = useRef<HTMLDivElement>(null);
  const [urls, setUrls] = useState<Record<number, string>>({});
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
  const spread = mode === "paged" && !!app.prefs.comicSpreads && wide;
  const safePage = Math.max(0, Math.min(Math.max(0, pages.length - 1), page));

  useEffect(() => {
    try {
      localStorage.setItem("mochi.comic.layout", mode);
    } catch {}
  }, [mode]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      for (const url of cacheRef.current.values()) URL.revokeObjectURL(url);
      cacheRef.current.clear();
      pendingRef.current.clear();
      keepRef.current.clear();
    };
  }, []);

  // Only the current pages and a bounded neighborhood keep object URLs alive.
  // Archive assets are streamed lazily on demand and revoked outside the window.
  useEffect(() => {
    if (!pages.length) return;
    if (lastPagesRef.current !== pages) {
      for (const url of cacheRef.current.values()) URL.revokeObjectURL(url);
      cacheRef.current.clear();
      pendingRef.current.clear();
      lastPagesRef.current = pages;
    }
    const window =
      mode === "paged"
        ? comicUrlWindow({
            page: safePage,
            count: pages.length,
            radius: 2,
            spread,
          })
        : (() => {
            const range = stripWindow(safePage, pages.length, 2);
            const indices: number[] = [];
            for (let i = range.start; i <= range.end; i++) indices.push(i);
            return indices;
          })();
    const keep = new Set(window);
    keepRef.current = keep;
    let changed = false;
    for (const [index, url] of [...cacheRef.current]) {
      if (keep.has(index)) continue;
      URL.revokeObjectURL(url);
      cacheRef.current.delete(index);
      changed = true;
    }
    const commit = (index: number, asset: ComicPageAsset, bytes: Uint8Array) => {
      if (!mountedRef.current || !keepRef.current.has(index)) return;
      if (cacheRef.current.has(index)) return;
      const url = URL.createObjectURL(
        new Blob([bytes as BlobPart], { type: asset.type }),
      );
      cacheRef.current.set(index, url);
      setUrls(Object.fromEntries(cacheRef.current));
    };
    for (const index of window) {
      if (cacheRef.current.has(index) || pendingRef.current.has(index)) continue;
      const asset = pages[index];
      if (!asset) continue;
      if (asset.bytes) {
        commit(index, asset, asset.bytes);
        changed = true;
      } else if (asset.load) {
        pendingRef.current.add(index);
        void asset
          .load()
          .then((bytes) => commit(index, asset, bytes))
          .catch(() => {})
          .finally(() => pendingRef.current.delete(index));
      }
    }
    if (changed || Object.keys(urls).length !== cacheRef.current.size)
      setUrls(Object.fromEntries(cacheRef.current));
    // `urls` intentionally omitted: this effect owns the URL cache.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pages, safePage, mode, spread]);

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

  return (
    <div
      className="comic-reader"
      data-comic-total-pages={pages.length}
      data-comic-live-urls={Object.keys(urls).length}
      data-comic-layout={mode}
    >
      <div className="comic-controls">
        <label>
          <input
            type="checkbox"
            checked={!!app.prefs.comicSpreads}
            onChange={(e) =>
              app.setPrefs({ comicSpreads: e.target.checked })
            }
          />{" "}
          Double-page comic spreads on wide screens
        </label>
        <label>
          Layout
          <select
            aria-label="Comic layout"
            value={mode}
            onChange={(e) => setMode(e.target.value as "paged" | "vertical")}
          >
            <option value="paged">Paged</option>
            <option value="vertical">Vertical strip</option>
          </select>
        </label>
      </div>
      {mode === "paged" ? (
        <ZoomSurface pageKey={mediaId + ":" + safePage} controls={!immersive}>
          <div className="comic-spread">
            {urls[safePage] ? (
              <img
                key={"page-" + safePage}
                src={urls[safePage]}
                alt={"Comic page " + (safePage + 1)}
                decoding="async"
                fetchPriority="high"
                onLoad={(e) => recordRatio(safePage, e.currentTarget)}
              />
            ) : (
              <div className="comic-placeholder" aria-hidden="true" />
            )}
            {spread && pages[safePage + 1] && (
              <img
                key={"page-" + (safePage + 1)}
                src={urls[safePage + 1]}
                alt={"Comic page " + (safePage + 2)}
                decoding="async"
                onLoad={(e) => recordRatio(safePage + 1, e.currentTarget)}
              />
            )}
          </div>
        </ZoomSurface>
      ) : (
        <div className="comic-strip" ref={stripRef} tabIndex={0}>
          {Array.from({ length: pages.length }, (_, index) => {
            const active = strip ? index >= strip.start && index <= strip.end : false;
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
                    alt={"Comic page " + (index + 1)}
                    loading="lazy"
                    decoding="async"
                    onLoad={(e) => recordRatio(index, e.currentTarget)}
                  />
                ) : active ? (
                  <div className="comic-placeholder" aria-hidden="true" />
                ) : null}
              </figure>
            );
          })}
        </div>
      )}
    </div>
  );
}
