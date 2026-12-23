import {
  BookOpen,
  Bookmark,
  BookmarkCheck,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Mail,
  Clock3,
  type LucideIcon,
} from "lucide-react";
import { useRef } from "react";
import { useApp } from "../core/Store";
import { useViewState } from "../core/navigation";
import { preloadIntent } from "../core/preload";
import { catalog } from "../core/catalog";
import { delivery } from "../core/originals";
import { canWatchVideo, isVideoKind } from "../core/nativeStreaming";
import { translator } from "../core/i18n";
import type { Media } from "../core/types";

type Story = {
  media: Media | null;
  label: string;
  detail: string;
  icon: LucideIcon;
  art: string;
  title: string;
  line: string;
  href?: string;
  action?: string;
};
const baseStories: Story[] = [
  {
    media: delivery,
    label: "Mochi Original",
    detail: "Manga · 2 chapters",
    icon: Mail,
    art: "mochi-journey",
    title: delivery.title,
    line: "A midnight letter, a missing platform and one tiny postal cat racing the sunrise.",
  },
  {
    media: catalog.find((m) => m.id === "gutenberg:11")!,
    label: "Book club",
    detail: "Lewis Carroll",
    icon: Clock3,
    art: "rabbit",
    title: "Alice in Wonderland",
    line: "A pocket watch, a very late rabbit and a little girl who can’t resist following him.",
  },
];
const cinemaStory: Story = {
  media: null,
  label: "Open cinema",
  detail: "Short films",
  icon: Clapperboard,
  art: "movietime",
  title: "Movie night",
  line: "Grab some popcorn and stream a short film from the Blender Studio collection.",
};
const appsStory: Story = {
  media: null,
  label: "Mochi apps",
  detail: "Android · iOS · Desktop",
  icon: Clapperboard,
  art: "movietime",
  title: "Watch in the Mochi apps",
  line: "Films and anime live in the Mochi apps for Android, iOS and desktop. This web garden is for reading.",
  href: "/guide?q=watch",
  action: "Watch in Mochi apps",
};
export function Hero() {
  const app = useApp();
  const t = translator(app.prefs.language);
  const [index, setIndex] = useViewState("spotlight", 0);
  const video = canWatchVideo();
  const available = video
    ? [...baseStories, cinemaStory]
    : [
        ...baseStories.filter((story) => !story.media || !isVideoKind(story.media.kind)),
        appsStory,
      ];
  const activeIndex = Math.min(Math.max(0, index), available.length - 1);
  const { media, label, detail, icon: Icon, art, title, line, href, action } =
    available[activeIndex];
  const entry = app.entries.find((e) => e.media.id === media?.id);
  const labelText = href ? t(action || "Watch in Mochi apps") : !media
    ? t("Browse films")
    : entry?.reader || entry?.position
      ? t("Continue")
      : t("Read now");
  const openFilms =
    video &&
    app.online &&
    app.addons.some((a) => a.id === "org.mochi.open-cinema" && a.enabled);
  const cinemaFallback = !media && !href && !openFilms;
  const image =
    activeIndex === 0 && app.prefs.theme === "midnight" ? "mochi-night" : art;
  const turn = (step: number) =>
    setIndex((i) => (i + step + available.length) % available.length);
  const start = useRef<[number, number] | null>(null);
  return (
    <section
      aria-roledescription="carousel"
      aria-label={t("Featured stories")}
      className={"spotlight " + image}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
          e.preventDefault();
          turn(e.key === "ArrowLeft" ? -1 : 1);
        }
      }}
      onTouchStart={(e) => {
        const touch = e.touches[0];
        start.current =
          e.touches.length === 1 ? [touch.clientX, touch.clientY] : null;
      }}
      onTouchEnd={(e) => {
        if (!start.current) return;
        const t = e.changedTouches[0],
          dx = t.clientX - start.current[0],
          dy = t.clientY - start.current[1];
        start.current = null;
        if (Math.abs(dx) > Math.max(55, Math.abs(dy) * 1.5))
          turn(dx < 0 ? 1 : -1);
      }}
    >
      <div className="scene" key={image}>
        <img src={"/assets/" + image + ".webp"} fetchPriority="high" alt="" />
        {activeIndex === 0 && (
          <div className="petals" aria-hidden="true">
            <i />
            <i />
            <i />
            <i />
          </div>
        )}
      </div>
      <div className="story-copy">
        <div aria-live="polite" aria-atomic="true">
          <div className="story-label">
            <span>
              <Icon size={16} />
              {cinemaFallback ? t("Spotlight") : t(label)}
            </span>
            {cinemaFallback ? t("Movies") : t(detail)}
          </div>
          <h2>{t(title)}</h2>
          <p>
            {cinemaFallback
              ? t(
                  "Find your next film on the movie shelf, or revisit a favorite from your library.",
                )
              : t(line)}
          </p>
        </div>
        <div className="story-actions">
          <button
            className="start-story"
            aria-label={
              href ? t(action || labelText) : labelText + " " + t(title)
            }
            {...(media ? preloadIntent(media) : {})}
            onClick={() =>
              href
                ? app.navigate(href)
                : media
                  ? app.resume(media)
                  : app.navigate(
                      openFilms
                        ? "/explore?kind=movie&source=org.mochi.open-cinema"
                        : "/explore?kind=movie",
                    )
            }
          >
            {media ? <BookOpen size={20} /> : <Clapperboard size={20} />}
            {labelText}
          </button>
          {media && (
            <button
              className="save-story"
              title={entry ? t("View saved title") : t("Save to library")}
              aria-label={(entry ? t("View saved title") : t("Save to library")) + " " + t(title)}
              onClick={() => (entry ? app.setSelected(media) : app.add(media))}
            >
              {entry ? <BookmarkCheck size={20} /> : <Bookmark size={20} />}
            </button>
          )}
        </div>
      </div>
      <div className="story-dots">
        {available.map((s, i) => (
          <button
            key={s.title}
            aria-label={t("Show {title}", { title: t(s.title) })}
            aria-current={activeIndex === i ? "true" : undefined}
            onClick={() => setIndex(i)}
          >
            <span />
          </button>
        ))}
      </div>
      <div className="scene-nav">
        <button aria-label={t("Previous feature")} onClick={() => turn(-1)}>
          <ChevronLeft />
        </button>
        <button aria-label={t("Next feature")} onClick={() => turn(1)}>
          <ChevronRight />
        </button>
      </div>
    </section>
  );
}
