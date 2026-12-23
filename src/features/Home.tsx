import {
  canWatchVideo,
  isVideoKind,
  requiresNativePlayback,
} from "../core/nativeStreaming";
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Sparkles,
  History,
  Palette,
} from "lucide-react";
import { useLayoutEffect, useRef } from "react";
import { useViewState } from "../core/navigation";
import { useApp } from "../core/Store";
import { catalog } from "../core/catalog";
import { Mascot } from "../components/Mascot";
import { Hero } from "../components/Hero";
import { MediaCard, Cover } from "../components/ui";
import { mediaFromHistory } from "../core/history";
import { translator } from "../core/i18n";

const formats = [
  ["Manga", "/manga", "manga", 0],
  ["Manhwa", "/explore?kind=manga&format=manhwa", "manga", 0],
  ["Books", "/explore?kind=book", "book", 1],
  ["Movies", "/explore?kind=movie", "movie", 2],
  ["Series", "/explore?kind=series", "series", 3],
  ["Anime", "/explore?kind=anime", "anime", 4],
  ["Papers", "/explore?kind=paper", "paper", 5],
] as const;
const lineup = [
  "mal:anime:52991",
  "mal:manga:100035",
  "imdb:tt5311514",
  "mal:manga:2",
  "imdb:tt0245429",
  "mal:anime:21",
  "isbn:9780099458326",
  "mal:anime:38000",
  "gutenberg:11",
  "isbn:9780141439518",
  "doi:10.48550/arXiv.1706.03762",
  "mal:anime:1735",
];
function Picks() {
  const app = useApp();
  const t = translator(app.prefs.language);
  const shelf = useRef<HTMLDivElement>(null);
  const [offset] = useViewState("picks-scroll", () => ({ left: 0 }));
  useLayoutEffect(() => {
    if (shelf.current) shelf.current.scrollLeft = offset.left;
  }, [offset]);
  function scroll(direction: number) {
    const row = shelf.current;
    if (!row) return;
    const max = row.scrollWidth - row.clientWidth;
    const left =
      direction > 0 && row.scrollLeft >= max - 2
        ? 0
        : direction < 0 && row.scrollLeft <= 2
          ? max
          : row.scrollLeft + direction * row.clientWidth;
    row.scrollTo({
      left,
      behavior:
        matchMedia("(prefers-reduced-motion: reduce)").matches ||
        document.documentElement.dataset.motion === "reduced"
          ? "instant"
          : "smooth",
    });
  }
  const video = canWatchVideo();
  const picks = (app.prefs.hero ? lineup : ["mochi:delivery", ...lineup])
    .map((id) => catalog.find((m) => m.id === id))
    .filter((m): m is NonNullable<typeof m> => !!m && (video || !isVideoKind(m.kind)));
  return (
    <section aria-labelledby="picks-heading">
      <div className="shelf-cap">
        <h2 id="picks-heading">
          <Sparkles />
          {t("Mochi's picks")}
        </h2>
        <button className="text-link" onClick={() => app.navigate("/explore")}>
          {t("Discover all")}
          <ArrowRight size={16} />
        </button>
        <div className="shelf-turn">
          <button aria-label={t("Previous picks")} onClick={() => scroll(-1)}>
            <ChevronLeft />
          </button>
          <button aria-label={t("Next picks")} onClick={() => scroll(1)}>
            <ChevronRight />
          </button>
        </div>
      </div>
      <div
        className="new-shelf"
        ref={shelf}
        onScroll={(e) => {
          offset.left = e.currentTarget.scrollLeft;
        }}
      >
        {picks.map((m) => (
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
  );
}
export function Home() {
  const app = useApp();
  const t = translator(app.prefs.language);
  const reading = app.entries
    .filter((e) => e.shelf === "In progress" && !requiresNativePlayback(e.media))
    .sort((a, b) =>
      (b.updatedAt || b.lastOpenedAt || b.addedAt).localeCompare(
        a.updatedAt || a.lastOpenedAt || a.addedAt,
      ),
    )
    .slice(0, 4);
  // Opening a title no longer saves it, so unsaved history stays visible even
  // when the library already has titles in progress.
  const readingIds = new Set(reading.map((entry) => entry.media.id));
  const recent = app.history
    .filter(
      (item) =>
        !readingIds.has(item.mediaId) &&
        !requiresNativePlayback(mediaFromHistory(item)),
    )
    .slice(0, reading.length >= 4 ? 1 : 4 - reading.length);
  function shortcut(
    path: string,
    icon: number,
    title: React.ReactNode,
    detail: React.ReactNode,
  ) {
    return (
      <button className="postcard" onClick={() => app.navigate(path)}>
        {app.prefs.mascot &&
          (icon === 2 && app.prefs.mascotStyle !== "cat" ? (
            <Mascot />
          ) : (
            <img
              src={"/assets/sprouts-" + icon + ".webp"}
              width={94}
              height={94}
              alt=""
              loading="lazy"
            />
          ))}
        <span>
          <strong>{title}</strong>
          {detail}
        </span>
        <ChevronRight />
      </button>
    );
  }
  const blocks: Record<string, React.ReactNode> = {
    continue: (reading.length > 0 || recent.length > 0) && (
      <section className="home-resume">
        <div className="shelf-cap">
          <h2>
            <History />
            {t("Pick up where you left off")}
          </h2>
          <button
            className="text-link"
            onClick={() => app.navigate(reading.length ? "/library" : "/history")}
          >
            {reading.length ? t("My library") : t("History")}
            <ArrowRight size={15} />
          </button>
        </div>
        <div className="resume-line">
          {reading.map(({ media, progress, reader }) => (
            <button
              key={media.id}
              data-title-id={media.id}
              onClick={() => app.resume(media)}
            >
              <Cover media={media} />
              <span>
                <strong>{media.title}</strong>
                <small>
                  {media.unit === "%"
                    ? Math.round(progress) + "%"
                    : progress + " / " + media.total + " " + media.unit}
                  {reader
                    ? " · " +
                      t("Chapter {number}", {
                        number: reader.chapterNumber || reader.chapterId,
                      }) +
                      " · " +
                      t("Page {page}", { page: (reader.page || 0) + 1 })
                    : ""}
                </small>
                <span className="progress-track">
                  <span
                    style={{
                      width:
                        Math.min(
                          100,
                          (100 * progress) / Math.max(1, media.total),
                        ) + "%",
                    }}
                  />
                </span>
              </span>
              <ChevronRight />
            </button>
          ))}
          {recent.map((item) => (
            <button
              key={item.mediaId}
              data-title-id={item.mediaId}
              onClick={() => app.resume(mediaFromHistory(item))}
            >
              <Cover media={mediaFromHistory(item)} />
              <span>
                <strong>{item.media.title}</strong>
                <small>
                  {t("Recently opened")}
                  {item.reader
                    ? " · " +
                      t("Chapter {number}", {
                        number: item.reader.chapterNumber || item.reader.chapterId,
                      }) +
                      " · " +
                      t("Page {page}", { page: (item.reader.page || 0) + 1 })
                    : typeof item.progress === "number" && item.progress > 0
                      ? " · " + Math.round(item.progress) + "%"
                      : ""}
                  {item.rating ? " · " + item.rating + "/5" : ""}
                </small>
              </span>
              <ChevronRight />
            </button>
          ))}
        </div>
      </section>
    ),
    picks: <Picks />,
    community: (
      <div className="postcards">
        {shortcut(
          "/library",
          2,
          t("My library"),
          app.entries.length
            ? t("{count} saved · {fav} favorites", {
                count: app.entries.length,
                fav: app.entries.filter((e) => e.favorite).length,
              })
            : t("Save a title or import your own files"),
        )}
        {shortcut(
          "/community",
          5,
          t("Community"),
          t("Join the discussion on a title or chapter"),
        )}
      </div>
    ),
    sources: shortcut(
      "/sources",
      4,
      t("Sources & addons"),
      t("{count} active addons · Browse catalogs or connect your own", {
        count: app.addons.filter(
          (a) =>
            a.enabled &&
            (canWatchVideo() ||
              (!a.types.some(isVideoKind) &&
                !a.catalogs.some((catalog) => isVideoKind(catalog.type)))),
        ).length,
      }),
    ),
  };
  const visibleFormats = formats.filter(
    ([, , kind]) => canWatchVideo() || !isVideoKind(kind),
  );
  return (
    <>
      {app.prefs.hero && <Hero />}
      <nav
        className="format-rail"
        aria-label={t("Browse by format")}
        data-count={visibleFormats.length}
      >
        {visibleFormats.map(([label, path, kind, stamp]) => (
          <button
            key={label}
            data-format={kind === "manga" && label === "Manhwa" ? "manhwa" : undefined}
            onClick={() => app.navigate(path)}
          >
            <img
              width={64}
              height={64}
              alt=""
              src={"/assets/mochi-stamps-" + stamp + ".webp"}
            />
            {t(label)}
            <ChevronRight size={17} />
          </button>
        ))}
      </nav>
      {app.prefs.homeOrder
        .filter((s) => !app.prefs.hiddenHome.includes(s) && blocks[s])
        .map((s) => (
          <div className="studio-section" key={s} data-home-section={s}>
            {blocks[s]}
          </div>
        ))}
      <button
        className="tune-home text-link"
        onClick={() => app.navigate("/appearance")}
      >
        <Palette size={17} /> {t("Customize home")}
      </button>
    </>
  );
}
