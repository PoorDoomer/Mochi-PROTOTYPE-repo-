import type { Entry, Preferences, Addon } from "../src/core/types.ts";
import { INTERFACE_LANGUAGE_CODES } from "./languages.ts";
export interface Annotation {
  id: string;
  mediaId: string;
  page: number;
  textOffset?: number;
  quote: string;
  note: string;
  color: string;
  kind: "highlight" | "note" | "bookmark";
  start?: number;
  end?: number;
  createdAt: string;
  updatedAt: string;
}
export interface MangaAddon {
  id: string;
  name: string;
  version: string;
  schemaVersion: 1;
  endpoint: string;
  enabled: boolean;
  language: string;
  description: string;
  imageHosts: { host: string; pathPrefix: string }[];
  resources: string[];
}
export interface ReadingSession {
  id: string;
  mediaId: string;
  title: string;
  kind: string;
  seconds: number;
  startedAt: string;
}
export interface LibrarySearch {
  id: string;
  name: string;
  query: string;
  kind: string;
  shelf: string;
  collection: string;
  tag: string;
  offline: boolean;
  favorite: boolean;
}
export interface Workspace {
  collections: string[];
  savedSearches: LibrarySearch[];
  annotations: Annotation[];
  history: ReadingSession[];
  mangaAddons: MangaAddon[];
  presets: { id: string; name: string; preferences: Preferences }[];
  goal: { enabled: boolean; minutes: number };
  deleted: Record<string, string>;
  editionLinks: Record<string, string>;
}
export const emptyWorkspace = (): Workspace => ({
  collections: [],
  savedSearches: [],
  annotations: [],
  history: [],
  mangaAddons: [],
  presets: [],
  goal: { enabled: false, minutes: 20 },
  deleted: {},
  editionLinks: {},
});
export interface Snapshot {
  schemaVersion: 2;
  entries: Entry[];
  preferences: Preferences;
  addons: Addon[];
  workspace: Workspace;
  exportedAt: string;
}
export function validateSnapshot(raw: unknown): Snapshot {
  if (!raw || typeof raw !== "object")
    throw new Error("This is not a Mochi backup.");
  const s = raw as Record<string, unknown>;
  if (
    s.schemaVersion !== 2 ||
    !Array.isArray(s.entries) ||
    s.entries.length > 10000 ||
    !s.preferences ||
    !s.workspace ||
    !Array.isArray(s.addons)
  )
    throw new Error("Unsupported or oversized Mochi backup.");
  const kinds = new Set(["anime", "manga", "book", "movie", "series", "paper"]);
  const ids = new Set<string>();
  for (const e of s.entries as Entry[]) {
    if (
      !e?.media ||
      typeof e.media.id !== "string" ||
      !e.media.id ||
      e.media.id.length > 500 ||
      ids.has(e.media.id) ||
      typeof e.media.title !== "string" ||
      e.media.title.length > 2000 ||
      !kinds.has(e.media.kind) ||
      !Number.isFinite(e.progress) ||
      e.progress < 0 ||
      !Number.isFinite(e.media.total) ||
      e.media.total <= 0 ||
      !Array.isArray(e.media.tags)
    )
      throw new Error("Invalid library entry in backup.");
    ids.add(e.media.id);
  }
  const w = s.workspace as Workspace;
  if (
    !Array.isArray(w.annotations) ||
    !Array.isArray(w.history) ||
    !Array.isArray(w.collections) ||
    !Array.isArray(w.mangaAddons)
  )
    throw new Error("Invalid workspace in backup.");
  const p = s.preferences as Preferences;
  if (
    p.videoQuality !== undefined &&
    !["auto", "data-saver", "stable", "720p", "1080p"].includes(p.videoQuality)
  )
    throw Error("Invalid video quality preference.");
  if (
    p.videoAudioLanguage !== undefined &&
    (typeof p.videoAudioLanguage !== "string" ||
      !/^[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{2,8})*$/.test(p.videoAudioLanguage))
  )
    throw Error("Invalid audio language preference.");
  if (
    p.language !== undefined &&
    !(INTERFACE_LANGUAGE_CODES as readonly string[]).includes(p.language)
  )
    throw Error("Invalid interface language preference.");
  const options: Record<string, string[]> = {
    theme: ["sakura", "matcha", "lavender", "midnight"],
    density: ["comfortable", "compact"],
    layout: ["grid", "list"],
    player: ["mochi", "native", "mpv", "vlc"],
    cardSize: ["small", "medium", "large"],
    mascotStyle: ["cat", "bunny", "mochi"],
    readingFont: ["serif", "sans", "dyslexic"],
  };
  for (const [k, values] of Object.entries(options))
    if (!values.includes((p as any)[k]))
      throw Error("Invalid appearance preferences.");
  for (const [k, min, max] of [
    ["fontSize", 14, 19],
    ["roundness", 4, 32],
    ["readingSize", 14, 30],
    ["readingLineHeight", 1.3, 2.5],
    ["readingWidth", 400, 1000],
    ["videoVolume", 0, 1],
    ["videoSpeed", 0.5, 2],
    ["subtitleOffset", -60, 60],
  ] as [keyof Preferences, number, number][])
    if (
      typeof p[k] !== "number" ||
      !Number.isFinite(p[k]) ||
      Number(p[k]) < min ||
      Number(p[k]) > max
    )
      throw Error("Invalid preference range.");
  if (
    !Array.isArray(p.homeOrder) ||
    p.homeOrder.length !== 4 ||
    new Set(p.homeOrder).size !== 4 ||
    p.homeOrder.some(
      (x) => !["continue", "picks", "community", "sources"].includes(x),
    ) ||
    !Array.isArray(p.hiddenHome) ||
    p.hiddenHome.some((x) => !p.homeOrder.includes(x))
  )
    throw Error("Invalid home configuration.");
  if (
    w.annotations.length > 10000 ||
    w.history.length > 2000 ||
    w.collections.length > 200 ||
    w.mangaAddons.length > 100 ||
    !Array.isArray(w.savedSearches) ||
    !Array.isArray(w.presets) ||
    !w.goal ||
    !Number.isFinite(w.goal.minutes) ||
    w.goal.minutes < 1 ||
    w.goal.minutes > 240
  )
    throw Error("Oversized or invalid workspace.");
  for (const a of w.annotations)
    if (
      !a ||
      typeof a.id !== "string" ||
      typeof a.mediaId !== "string" ||
      !Number.isInteger(a.page) ||
      a.page < 0 ||
      (a.textOffset !== undefined &&
        (!Number.isSafeInteger(a.textOffset) || a.textOffset < 0)) ||
      typeof a.quote !== "string" ||
      a.quote.length > 4000 ||
      typeof a.note !== "string" ||
      a.note.length > 4000 ||
      !["highlight", "note", "bookmark"].includes(a.kind)
    )
      throw Error("Invalid annotation.");
  for (const h of w.history)
    if (
      !h ||
      typeof h.id !== "string" ||
      !Number.isFinite(h.seconds) ||
      h.seconds < 0 ||
      h.seconds > 86400 ||
      typeof h.startedAt !== "string"
    )
      throw Error("Invalid reading session.");
  for (const c of w.collections)
    if (typeof c !== "string" || c.length > 80)
      throw Error("Invalid collection.");
  if (
    (s.addons as Addon[]).length > 100 ||
    (s.addons as Addon[]).some(
      (a) =>
        !a ||
        typeof a.endpoint !== "string" ||
        !Array.isArray(a.resources) ||
        !Array.isArray(a.catalogs),
    )
  )
    throw Error("Invalid addon list.");
  if (p.comicSpreads !== undefined && typeof p.comicSpreads !== "boolean")
    throw Error("Invalid comic preference.");
  const string = (x: unknown, max = 2000) =>
    typeof x === "string" && x.length <= max;
  const strings = (x: unknown, max = 200) =>
    Array.isArray(x) && x.length <= max && x.every((v) => string(v, 500));
  const record = (x: unknown) =>
    !!x &&
    typeof x === "object" &&
    !Array.isArray(x) &&
    Object.keys(x).length <= 20000 &&
    Object.entries(x).every(([k, v]) => string(k, 1000) && string(v, 1000));
  for (const e of s.entries as Entry[]) {
    const m = e.media;
    if (
      !string(m.creator) ||
      !string(m.description, 100000) ||
      !string(m.cover, 4000) ||
      !string(m.source) ||
      !string(m.unit, 100) ||
      !strings(m.tags) ||
      (m.languages !== undefined && !strings(m.languages, 100)) ||
      [
        "url",
        "textUrl",
        "canonicalId",
        "fileType",
        "sourceId",
        "addonId",
        "mangaSource",
      ].some(
        (k) =>
          (m as unknown as Record<string, unknown>)[k] !== undefined &&
          !string((m as unknown as Record<string, unknown>)[k], 4000),
      ) ||
      !["Planned", "In progress", "Completed", "On hold"].includes(e.shelf) ||
      typeof e.favorite !== "boolean" ||
      !string(e.addedAt, 100) ||
      (e.updatedAt !== undefined && !string(e.updatedAt, 100)) ||
      (e.lastOpenedAt !== undefined && !string(e.lastOpenedAt, 100)) ||
      (e.collections !== undefined && !strings(e.collections)) ||
      (e.customTags !== undefined && !strings(e.customTags))
    )
      throw Error("Invalid library metadata.");
    if (e.position) {
      const r = e.position;
      if (
        !["file", "video"].includes(r.kind) ||
        (r.mediaKey !== undefined && !string(r.mediaKey, 4000)) ||
        [r.page, r.textOffset, r.seconds, r.duration, r.scroll].some(
          (n) =>
            n !== undefined && (!Number.isFinite(n) || n < 0 || n > 100000000),
        )
      )
        throw Error("Invalid reading position.");
    }
    if (e.videoPositions !== undefined) {
      if (
        !e.videoPositions ||
        typeof e.videoPositions !== "object" ||
        Array.isArray(e.videoPositions) ||
        Object.keys(e.videoPositions).length > 200 ||
        Object.entries(e.videoPositions).some(
          ([key, value]) =>
            !string(key, 4000) ||
            !value ||
            typeof value !== "object" ||
            !Number.isFinite(value.seconds) ||
            value.seconds < 0 ||
            !Number.isFinite(value.duration) ||
            value.duration <= 0 ||
            value.duration > 100000000 ||
            value.seconds > value.duration,
        )
      )
        throw Error("Invalid episode playback positions.");
    }
    if (
      e.reader &&
      (!string(e.reader.source, 500) ||
        !string(e.reader.mangaId, 500) ||
        !string(e.reader.chapterId, 500) ||
        !Number.isInteger(e.reader.page) ||
        e.reader.page < 0 ||
        (e.reader.chapterNumber !== undefined &&
          (!Number.isInteger(e.reader.chapterNumber) ||
            e.reader.chapterNumber < 1 ||
            e.reader.chapterNumber > 100000)) ||
        (e.reader.chapterTotal !== undefined &&
          (!Number.isInteger(e.reader.chapterTotal) ||
            e.reader.chapterTotal < 1 ||
            e.reader.chapterTotal > 100000)))
    )
      throw Error("Invalid manga position.");
    if (e.chapterProgress !== undefined) {
      const progress = e.chapterProgress;
      if (
        !progress ||
        typeof progress !== "object" ||
        Array.isArray(progress) ||
        Object.keys(progress).length > 2000
      )
        throw Error("Invalid chapter progress.");
      for (const [key, value] of Object.entries(progress)) {
        if (!key || key.length > 300)
          throw Error("Invalid chapter progress.");
        if (!value || typeof value !== "object" || Array.isArray(value))
          throw Error("Invalid chapter progress.");
        const entry = value as unknown as Record<string, unknown>;
        if (
          !Number.isInteger(entry.page) ||
          (entry.page as number) < 0 ||
          (entry.page as number) > 100000 ||
          !Number.isInteger(entry.pages) ||
          (entry.pages as number) < 0 ||
          (entry.pages as number) > 100000 ||
          typeof entry.completed !== "boolean" ||
          (entry.updatedAt !== undefined &&
            (typeof entry.updatedAt !== "string" || entry.updatedAt.length > 60))
        )
          throw Error("Invalid chapter progress.");
      }
    }
  }
  for (const k of ["reducedMotion", "hero", "mascot"] as const)
    if (typeof p[k] !== "boolean") throw Error("Invalid appearance switch.");
  if (
    !string(p.accent, 100) ||
    typeof w.goal.enabled !== "boolean" ||
    !record(w.deleted) ||
    !record(w.editionLinks) ||
    w.savedSearches.length > 100 ||
    w.presets.length > 20
  )
    throw Error("Invalid workspace configuration.");
  for (const a of w.annotations)
    if (
      !string(a.id, 500) ||
      !string(a.mediaId, 500) ||
      !string(a.color, 100) ||
      !string(a.createdAt, 100) ||
      !string(a.updatedAt, 100)
    )
      throw Error("Invalid annotation metadata.");
  for (const h of w.history)
    if (!string(h.mediaId, 500) || !string(h.title) || !string(h.kind, 100))
      throw Error("Invalid reading history.");
  for (const search of w.savedSearches)
    if (
      !search ||
      !["id", "name", "query", "kind", "shelf", "collection", "tag"].every(
        (k) => string((search as any)[k]),
      ) ||
      typeof search.favorite !== "boolean" ||
      typeof search.offline !== "boolean"
    )
      throw Error("Invalid saved search.");
  for (const preset of w.presets) {
    if (!preset || !string(preset.id, 500) || !string(preset.name, 80))
      throw Error("Invalid appearance preset.");
    validateSnapshot({
      schemaVersion: 2,
      entries: [],
      preferences: preset.preferences,
      addons: [],
      workspace: emptyWorkspace(),
    });
  }
  for (const a of w.mangaAddons)
    if (
      !a ||
      a.schemaVersion !== 1 ||
      !string(a.id, 500) ||
      !string(a.name) ||
      !string(a.version, 100) ||
      !string(a.endpoint, 4000) ||
      typeof a.enabled !== "boolean" ||
      !strings(a.resources, 20) ||
      !Array.isArray(a.imageHosts) ||
      a.imageHosts.length > 20 ||
      a.imageHosts.some(
        (h) => !h || !string(h.host, 255) || !string(h.pathPrefix, 1000),
      )
    )
      throw Error("Invalid manga addon.");
  for (const a of s.addons as Addon[])
    if (
      !string(a.id, 500) ||
      !string(a.name) ||
      !string(a.version, 100) ||
      typeof a.enabled !== "boolean" ||
      !strings(a.types, 20) ||
      a.catalogs.length > 100 ||
      a.resources.length > 20 ||
      a.catalogs.some(
        (c) =>
          !c ||
          !string(c.id, 500) ||
          !string(c.type, 100) ||
          (c.extra !== undefined &&
            (!Array.isArray(c.extra) ||
              c.extra.length > 20 ||
              c.extra.some((x) => !x || !string(x.name, 100)))),
      ) ||
      a.resources.some(
        (r) =>
          typeof r !== "string" &&
          (!r ||
            !string(r.name, 100) ||
            (r.types !== undefined && !strings(r.types, 20)) ||
            (r.idPrefixes !== undefined && !strings(r.idPrefixes, 100))),
      )
    )
      throw Error("Invalid addon metadata.");
  return s as unknown as Snapshot;
}
