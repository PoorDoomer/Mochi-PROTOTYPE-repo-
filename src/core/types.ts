export type MediaKind =
  "anime" | "manga" | "book" | "movie" | "series" | "paper";
export type Shelf = "Planned" | "In progress" | "Completed" | "On hold";
/**
 * The reader's own 1-5 star verdict. Strictly personal and separate from
 * `Media.score`, which is the third-party catalogue score shown on covers.
 */
export type Rating = 1 | 2 | 3 | 4 | 5;
export interface Media {
  id: string;
  title: string;
  kind: MediaKind;
  format?: "manga" | "manhwa" | "manhua" | "comic";
  alternateTitles?: string[];
  creator: string;
  cover: string;
  coverWidth?: number;
  coverHeight?: number;
  /** Transparent title logo artwork from Stremio/addon metadata, if any. */
  logo?: string;
  /** Wide backdrop artwork used behind loading and player screens. */
  background?: string;
  year: number;
  score?: string;
  /** Human-readable source of `score`, e.g. MyAnimeList or Open Library. */
  ratingSource?: string;
  /** Platform popularity/followers count used for "most popular" sorting. */
  popularity?: number;
  /** Citation count used by research providers. */
  citations?: number;
  description: string;
  tags: string[];
  source: string;
  total: number;
  unit: string;
  url?: string;
  textUrl?: string;
  localFile?: boolean;
  fileType?: string;
  addonId?: string;
  sourceId?: string;
  sourceType?: string;
  mangaSource?: string;
  languages?: string[];
  canonicalId?: string;
  identifiers?: {
    doi?: string;
    isbn?: string;
    mal?: number;
    anilist?: number;
    imdb?: string;
    arxiv?: string;
  };
  downloadEndpoint?: string;
}
/** Device-local anchor reference stored in a synced position: never the text. */
export interface AnchorRef {
  id: string;
  v: number;
  format: "epub" | "pdf" | "comic";
}
/**
 * Per-chapter reading state, keyed by chapter id. `page` is the 0-based index
 * of the current page (same as `Entry.reader.page`); `pages` is the chapter's
 * page count.
 */
export interface ChapterProgressEntry {
  page: number;
  pages: number;
  completed: boolean;
  updatedAt?: string;
}
export interface Entry {
  media: Media;
  progress: number;
  shelf: Shelf;
  favorite: boolean;
  offline?: boolean;
  addedAt: string;
  reader?: {
    source: string;
    mangaId: string;
    chapterId: string;
    page: number;
    /** 1-based chapter number within the work, when the source exposes it. */
    chapterNumber?: number;
    /** Total chapters in the work, when the source exposes it. */
    chapterTotal?: number;
    /** Durable anchor reference for the saved page (see core/anchors). */
    anchor?: AnchorRef;
  };
  /** Bounded map of chapter id -> per-chapter reading state. */
  chapterProgress?: Record<string, ChapterProgressEntry>;
  position?: {
    kind: "file" | "video";
    page?: number;
    textOffset?: number;
    seconds?: number;
    duration?: number;
    scroll?: number;
    mediaKey?: string;
      /**
     * Durable anchor reference. Only the id is synced; the passage text lives
     * in the device-local anchor store.
     */
    anchor?: AnchorRef;
  };
  videoPositions?: Record<string, { seconds: number; duration: number }>;
  collections?: string[];
  customTags?: string[];
  /** Personal star rating. Never merged into `media.score`. */
  rating?: Rating;
  lastOpenedAt?: string;
  updatedAt?: string;
}
export interface Preferences {
  /** Interface language: en, fr, es, ar, ru. */
  language: string;
  theme: "sakura" | "matcha" | "lavender" | "midnight";
  density: "comfortable" | "compact";
  layout: "grid" | "list";
  reducedMotion: boolean;
  hero: boolean;
  mascot: boolean;
  fontSize: number;
  accent: string;
  roundness: number;
  player: "mochi" | "native" | "mpv" | "vlc";
  comicSpreads?: boolean;
  cardSize: "small" | "medium" | "large";
  homeOrder: string[];
  hiddenHome: string[];
  mascotStyle: "cat" | "bunny" | "mochi";
  readingFont: "serif" | "sans" | "dyslexic";
  readingSize: number;
  readingLineHeight: number;
  readingWidth: number;
  videoVolume: number;
  videoSpeed: number;
  subtitleOffset: number;
  videoAudioLanguage?: string;
  videoQuality?: "auto" | "data-saver" | "stable" | "720p" | "1080p";
}
export interface Addon {
  id: string;
  name: string;
  description?: string;
  types: string[];
  resources: (
    string | { name: string; types?: string[]; idPrefixes?: string[] }
  )[];
  catalogs: {
    id: string;
    type: string;
    name?: string;
    extra?: { name: string }[];
  }[];
  endpoint: string;
  enabled: boolean;
  version: string;
}
export interface User {
  id: string;
  name: string;
  email: string;
  admin: boolean;
  banned?: boolean;
}
export interface Thread {
  id: string;
  media_id?: string;
  media_title?: string;
  title: string;
  body: string;
  author: string;
  category: string;
  spoiler: number;
  locked: number;
  created_at: string;
  votes: number;
  replies: number;
  sample?: boolean;
  scope?: string;
  channel?: string;
  subscribed?: number;
}
