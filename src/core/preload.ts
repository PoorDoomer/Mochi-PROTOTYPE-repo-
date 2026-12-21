import type { Media } from "./types";

// Reader screens are lazy routes; loading their chunk on intent (hover, touch
// or keyboard focus) makes opening a title feel instant without paying for the
// reader bundle on unrelated pages.
let mangaReader: Promise<typeof import("../features/MangaReader")> | null =
  null;
let bookReader: Promise<typeof import("../features/Reader")> | null = null;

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

/** Warm the reader chunk that `resumePath` is about to open for this media. */
export function preloadReaderFor(media?: Media | null) {
  if (!media) return;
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
