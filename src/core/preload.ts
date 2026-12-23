import type { Media } from "./types";
import { preloadMediaArtwork } from "./artwork";
import {
  prefetchMangaChapter,
  prefetchMangaTitleData,
} from "../providers/manga";

// Reader screens are lazy routes; loading their chunk on intent (hover, touch
// or keyboard focus) makes opening a title feel instant without paying for the
// reader bundle on unrelated pages.
let mangaReader: Promise<typeof import("../features/MangaReader")> | null =
  null;
let bookReader: Promise<typeof import("../features/Reader")> | null = null;
let mangaTitle: Promise<typeof import("../features/Manga")> | null = null;

export function preloadMangaReader() {
  mangaReader ||= import("../features/MangaReader").catch((error) => {
    mangaReader = null;
    throw error;
  });
  return mangaReader;
}

export function preloadBookReader() {
  bookReader ||= import("../features/Reader").catch((error) => {
    bookReader = null;
    throw error;
  });
  return bookReader;
}

export function preloadDetails() {
  return import("../features/Details");
}

export function preloadMangaTitle() {
  mangaTitle ||= import("../features/Manga").catch((error) => {
    mangaTitle = null;
    throw error;
  });
  return mangaTitle;
}

/** Warm the reader chunk that `resumePath` is about to open for this media. */
export function preloadReaderFor(media?: Media | null) {
  if (!media) return;
  preloadMediaArtwork(media);
  if (media.kind === "manga" || media.id === "mochi:delivery") {
    void preloadMangaReader();
    return;
  }
  if (["anime", "movie", "series"].includes(media.kind)) return;
  void preloadBookReader();
}

type IntentProps = {
  onPointerEnter?: () => void;
  onPointerDown?: () => void;
  onFocus?: () => void;
};

/** Spread onto a button that opens a reader. */
export function preloadIntent(media?: Media | null): IntentProps {
  const warm = () => preloadReaderFor(media);
  return { onPointerEnter: warm, onPointerDown: warm, onFocus: warm };
}

/** Warm the title route chunk and its first API calls for a manga card. */
export function preloadTitleFor(media?: Media | null) {
  if (!media) return;
  preloadMediaArtwork(media);
  if (
    media.kind === "manga" ||
    media.mangaSource ||
    media.id === "mochi:delivery"
  ) {
    void preloadMangaTitle().catch(() => {});
    if (media.mangaSource && media.sourceId && media.mangaSource !== "mochi")
      void prefetchMangaTitleData(media.mangaSource, media.sourceId).catch(
        () => {},
      );
  }
}

type TitleIntentProps = IntentProps & {
  onPointerLeave?: () => void;
  onPointerCancel?: () => void;
};

/** Warm the reader chunk and page manifest when a chapter row is hovered. */
export function chapterIntentProps(
  source: string,
  chapter: string,
): TitleIntentProps {
  if (!source || !chapter) return {};
  let timer: ReturnType<typeof setTimeout> | undefined;
  const cancel = () => {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
  };
  const warm = () => {
    cancel();
    void preloadMangaReader().catch(() => {});
    void prefetchMangaChapter(source, chapter);
  };
  const schedule = () => {
    if (timer !== undefined) return;
    timer = setTimeout(() => {
      timer = undefined;
      warm();
    }, 80);
  };
  return {
    onPointerEnter: schedule,
    onPointerLeave: cancel,
    onPointerCancel: cancel,
    onFocus: warm,
    onPointerDown: warm,
  };
}

/** Hover/focus intent for a card: debounce sweeps and cancel on leave. */
export function titleIntentProps(media?: Media | null): TitleIntentProps {
  if (
    !media ||
    !(media.kind === "manga" || media.mangaSource || media.id === "mochi:delivery")
  )
    return {};
  let timer: ReturnType<typeof setTimeout> | undefined;
  const cancel = () => {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
  };
  const warm = () => {
    cancel();
    preloadTitleFor(media);
  };
  const schedule = () => {
    if (timer !== undefined) return;
    timer = setTimeout(() => {
      timer = undefined;
      preloadTitleFor(media);
    }, 80);
  };
  return {
    onPointerEnter: schedule,
    onPointerLeave: cancel,
    onPointerCancel: cancel,
    onFocus: warm,
    onPointerDown: warm,
  };
}
