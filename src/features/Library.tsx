import {
  canWatchVideo,
  isRemoteVideo,
  isVideoKind,
  requiresNativePlayback,
} from "../core/nativeStreaming";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Plus,
  Search,
  Grid2X2,
  List,
  Download,
  BookOpen,
  Heart,
  ArrowUpRight,
  Trash2,
  UploadCloud,
  RotateCcw,
  Clock,
  X,
} from "lucide-react";
import { useUrlState } from "../core/navigation";
import { useApp } from "../core/Store";
import { MediaCard, Empty, Cover, kindLabels } from "../components/ui";
import { RatingStars } from "../components/EntryActions";
import { removalPrompt } from "../core/library";
import type { Entry, Media, Shelf } from "../core/types";
import { LibraryTools } from "./LibraryTools";
import { translator } from "../core/i18n";

const SHELVES: Shelf[] = ["Planned", "In progress", "Completed", "On hold"];
const PAGE_SIZE = 60;

function entrySearchText(entry: Entry) {
  const m = entry.media;
  return [
    m.title,
    ...(m.alternateTitles || []),
    m.creator,
    m.source,
    ...(m.tags || []),
    ...(entry.customTags || []),
    ...(entry.collections || []),
  ]
    .join(" ")
    .toLowerCase();
}

function clamp(value: unknown, max: number) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(0, Math.min(max, n)) : 0;
}

export function Library({ offline = false }: { offline?: boolean }) {
  const app = useApp();
  const t = translator(app.prefs.language);
  const [filters, setFilters] = useUrlState(app, {
    shelf: "All",
    kind: "all",
    q: "",
    sort: "recent",
    collection: "",
    tag: "",
    offline: false as boolean,
    favorite: false as boolean,
    page: 0,
  });
  const { shelf, kind, q: search, sort } = filters;
  const setShelf = (shelf: string) =>
    setFilters((f) => ({ ...f, shelf, page: 0 }));
  const setKind = (kind: string) =>
    setFilters((f) => ({ ...f, kind, page: 0 }));
  const setSearch = (q: string) => setFilters((f) => ({ ...f, q, page: 0 }));
  const setSort = (sort: string) =>
    setFilters((f) => ({ ...f, sort, page: 0 }));
  const organize = {
    collection: filters.collection,
    tag: filters.tag,
    offline: filters.offline,
    favorite: filters.favorite,
  };
  const [confirm, setConfirm] = useState<{ ids: string[] } | null>(null);
  const [undo, setUndo] = useState<{
    message: string;
    revert: () => void;
  } | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const dragDepth = useRef(0);
  const [storageInfo, setStorageInfo] = useState<{
    usage: number;
    quota: number;
  } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const restoreRef = useRef<HTMLInputElement>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const videoAllowed = canWatchVideo();

  useEffect(() => {
    if (!undo) return;
    const timer = window.setTimeout(() => setUndo(null), 6500);
    return () => window.clearTimeout(timer);
  }, [undo]);

  useEffect(() => {
    if (!offline && !organize.offline) return;
    let active = true;
    const storage = navigator.storage;
    if (!storage?.estimate) return;
    void storage
      .estimate()
      .then((estimate) => {
        if (active && estimate.quota)
          setStorageInfo({
            usage: estimate.usage || 0,
            quota: estimate.quota,
          });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [offline, organize.offline, app.entries.length]);

  const libraryBase = app.entries.filter(
    (e) =>
      (videoAllowed || !isRemoteVideo(e.media)) && (!offline || e.offline),
  );

  const needle = search.trim().toLowerCase();
  const entries = libraryBase
    .filter(
      (e) =>
        (!organize.offline || e.offline) &&
        (!organize.favorite || e.favorite) &&
        (!organize.collection ||
          e.collections?.includes(organize.collection)) &&
        (!organize.tag ||
          [...(e.customTags || []), ...e.media.tags].some((t) =>
            t.toLowerCase().includes(organize.tag.toLowerCase()),
          )) &&
        (shelf === "All" ||
          (shelf === "Favorites" && e.favorite) ||
          e.shelf === shelf) &&
        (kind === "all" || e.media.kind === kind) &&
        (!needle || entrySearchText(e).includes(needle)),
    )
    .sort((a, b) => {
      if (sort === "title") return a.media.title.localeCompare(b.media.title);
      if (sort === "progress")
        return (
          b.progress / Math.max(1, b.media.total || 0) -
          a.progress / Math.max(1, a.media.total || 0)
        );
      if (sort === "opened")
        return (b.lastOpenedAt || b.updatedAt || b.addedAt).localeCompare(
          a.lastOpenedAt || a.updatedAt || a.addedAt,
        );
      if (sort === "rating") return (b.rating || 0) - (a.rating || 0);
      if (sort === "unread") {
        const started = (entry: Entry) =>
          entry.progress > 0 ||
          entry.shelf === "In progress" ||
          Object.values(entry.chapterProgress || {}).some(
            (chapter) => chapter.page > 0 || chapter.completed,
          );
        return (
          Number(started(a)) - Number(started(b)) ||
          b.addedAt.localeCompare(a.addedAt)
        );
      }
      if (sort === "year") return (b.media.year || 0) - (a.media.year || 0);
      return b.addedAt.localeCompare(a.addedAt);
    });

  const page = Math.min(
    filters.page,
    Math.max(0, Math.ceil(entries.length / PAGE_SIZE) - 1),
  );
  const visible = entries.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);

  const resumeEntries = useMemo(() => {
    if (offline) return [];
    return app.entries
      .filter(
        (e) =>
          (videoAllowed || !isRemoteVideo(e.media)) &&
          e.shelf !== "Completed" &&
          (e.shelf === "In progress" || e.progress > 0),
      )
      .sort((a, b) =>
        (b.lastOpenedAt || b.updatedAt || b.addedAt).localeCompare(
          a.lastOpenedAt || a.updatedAt || a.addedAt,
        ),
      )
      .slice(0, 4);
  }, [app.entries, offline, videoAllowed]);

  const showResume =
    resumeEntries.length > 0 &&
    shelf === "All" &&
    kind === "all" &&
    !needle &&
    !organize.collection &&
    !organize.tag &&
    !organize.offline &&
    !organize.favorite;

  const tabCounts = useMemo(() => {
    const counts: Record<string, number> = { All: libraryBase.length };
    for (const s of ["In progress", "Planned", "Completed", "On hold"])
      counts[s] = libraryBase.filter((e) => e.shelf === s).length;
    counts.Favorites = libraryBase.filter((e) => e.favorite).length;
    return counts;
  }, [libraryBase]);

  const applyEntries = (
    ids: string[],
    makePatch: (entry: Entry) => Partial<Entry>,
    message: string,
  ) => {
    const snapshots: [
      string,
      Pick<
        Entry,
        | "shelf"
        | "favorite"
        | "collections"
        | "customTags"
        | "progress"
        | "rating"
      >,
    ][] = [];
    for (const id of ids) {
      const current = app.entries.find((e) => e.media.id === id);
      if (!current) continue;
      snapshots.push([
        id,
        {
          shelf: current.shelf,
          favorite: current.favorite,
          collections: current.collections,
          customTags: current.customTags,
          progress: current.progress,
          rating: current.rating,
        },
      ]);
      app.update(id, makePatch(current));
    }
    if (!snapshots.length) return;
    setUndo({
      message,
      revert: () => {
        for (const [id, previous] of snapshots)
          app.update(id, (latest) => ({ ...previous }));
      },
    });
  };

  const turn = (index: number) => {
    setFilters((f) => ({ ...f, page: index }));
    requestAnimationFrame(() =>
      document
        .getElementById("library-results")
        ?.scrollIntoView({ block: "start" }),
    );
  };

  const exportLibrary = () => {
    const data = new Blob(
      [
        JSON.stringify(
          {
            version: 1,
            entries: app.entries,
            preferences: app.prefs,
            addons: app.addons,
            // Visit history and personal ratings are device-local; the
            // export carries them so a backup restores both.
            history: app.history,
            collections: app.workspace.collections,
            savedSearches: app.workspace.savedSearches,
          },
          null,
          2,
        ),
      ],
      { type: "application/json" },
    );
    const url = URL.createObjectURL(data);
    const link = document.createElement("a");
    link.href = url;
    link.download = "mochi-library.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    app.toast("Library backup exported. Local files are backed up separately.");
  };

  async function restoreLibrary(file: File) {
    try {
      const raw = JSON.parse(await file.text()) as {
        entries?: unknown;
        preferences?: Record<string, unknown>;
        collections?: unknown;
        savedSearches?: unknown;
      };
      const list = Array.isArray(raw?.entries) ? raw.entries : [];
      const restored: Entry[] = [];
      for (const item of list.slice(0, 100000)) {
        if (!item || typeof item !== "object") continue;
        const record = item as Partial<Entry>;
        const m = record.media as Partial<Media> | undefined;
        if (
          !m ||
          typeof m.id !== "string" ||
          !m.id ||
          typeof m.title !== "string" ||
          !m.title ||
          typeof m.kind !== "string"
        )
          continue;
        const media = m as Media;
        const total = Number.isFinite(media.total) ? Math.max(1, media.total) : 1;
        restored.push({
          media: {
            ...media,
            creator: typeof media.creator === "string" ? media.creator : "",
            cover: typeof media.cover === "string" ? media.cover : "",
            description:
              typeof media.description === "string" ? media.description : "",
            tags: Array.isArray(media.tags) ? media.tags : [],
            source: typeof media.source === "string" ? media.source : "",
            year: Number.isFinite(media.year) ? media.year : 0,
            total,
            unit: typeof media.unit === "string" ? media.unit : "pages",
          },
          progress: clamp(record.progress, total),
          shelf: SHELVES.includes(record.shelf as Shelf)
            ? (record.shelf as Shelf)
            : "Planned",
          favorite: !!record.favorite,
          addedAt:
            typeof record.addedAt === "string"
              ? record.addedAt
              : new Date().toISOString(),
          ...(record.offline ? { offline: true } : {}),
          ...(Array.isArray(record.collections)
            ? { collections: record.collections.filter((c) => typeof c === "string") }
            : {}),
          ...(Array.isArray(record.customTags)
            ? { customTags: record.customTags.filter((c) => typeof c === "string") }
            : {}),
          ...(typeof record.rating === "number" ? { rating: record.rating } : {}),
        });
      }
      if (!restored.length)
        throw new Error("This backup contains no readable titles.");
      app.replaceLibrary(restored);
      const patch: Record<string, unknown> = {};
      if (Array.isArray(raw.collections))
        patch.collections = [
          ...new Set([
            ...app.workspace.collections,
            ...raw.collections.filter((c): c is string => typeof c === "string"),
          ]),
        ].slice(0, 100);
      if (Array.isArray(raw.savedSearches))
        patch.savedSearches = raw.savedSearches
          .filter((s): s is Record<string, unknown> => !!s && typeof s === "object")
          .slice(-50);
      if (Object.keys(patch).length) app.setWorkspace(patch as never);
      if (raw.preferences && typeof raw.preferences === "object")
        app.setPrefs(raw.preferences as never);
      app.toast("Restored " + restored.length + " titles from backup.");
    } catch (error) {
      app.toast(
        "Couldn’t restore backup: " +
          (error instanceof Error ? error.message : "invalid file."),
      );
    }
  }

  async function handleDroppedFiles(files: File[]) {
    const backup = files.find((f) => /\.json$/i.test(f.name));
    if (backup) {
      await restoreLibrary(backup);
      return;
    }
    if (files.length) await app.importFiles(files);
  }

  const activeChips: { label: string; clear: () => void }[] = [];
  if (needle)
    activeChips.push({ label: `“${search.trim()}”`, clear: () => setSearch("") });
  if (organize.collection)
    activeChips.push({
      label: "Collection · " + organize.collection,
      clear: () => setFilters((f) => ({ ...f, collection: "", page: 0 })),
    });
  if (organize.tag)
    activeChips.push({
      label: "Tag · " + organize.tag,
      clear: () => setFilters((f) => ({ ...f, tag: "", page: 0 })),
    });
  if (organize.favorite)
    activeChips.push({
      label: "Favorites",
      clear: () => setFilters((f) => ({ ...f, favorite: false, page: 0 })),
    });
  if (organize.offline)
    activeChips.push({
      label: "Downloaded",
      clear: () => setFilters((f) => ({ ...f, offline: false, page: 0 })),
    });
  const clearAllFilters = () =>
    setFilters((f) => ({
      ...f,
      q: "",
      kind: "all",
      shelf: "All",
      collection: "",
      tag: "",
      favorite: false,
      offline: false,
      page: 0,
    }));

  return (
    <div
      className={"library-page" + (dragActive ? " is-dragging" : "")}
      onDragEnter={(event) => {
        if (!event.dataTransfer?.types?.includes("Files")) return;
        dragDepth.current++;
        setDragActive(true);
      }}
      onDragOver={(event) => {
        if (event.dataTransfer?.types?.includes("Files")) event.preventDefault();
      }}
      onDragLeave={() => {
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (!dragDepth.current) setDragActive(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        dragDepth.current = 0;
        setDragActive(false);
        const files = Array.from(event.dataTransfer?.files || []);
        if (files.length) void handleDroppedFiles(files);
      }}
    >
      {dragActive && (
        <div className="library-drop-overlay" role="status">
          <UploadCloud size={38} />
          <strong>
            {t("Drop books, comics, videos, or a mochi-library.json backup")}
          </strong>
          <span>
            {t("They stay on this device and appear in your library.")}
          </span>
        </div>
      )}
      <div className={"intro-banner library-intro " + (offline ? "mint" : "")}>
        {app.prefs.mascot && (
          <img src="/assets/sprouts-2.webp" width="100" height="100" alt="" />
        )}
        <div>
          <h2>
            {offline
              ? t("{count} saved offline", { count: libraryBase.length })
              : app.entries.length
                ? t(
                    app.entries.length === 1
                      ? "{count} saved title"
                      : "{count} saved titles",
                    { count: app.entries.length },
                  )
                : t("Start your collection")}
          </h2>
          <p>
            {offline
              ? t("Available on this device, even without Wi-Fi.")
              : app.entries.length
                ? t(
                    "{progress} in progress · {favorites} favorites · Saved on this device",
                    {
                      progress: app.entries.filter(
                        (e) => e.shelf === "In progress",
                      ).length,
                      favorites: app.entries.filter((e) => e.favorite).length,
                    },
                  )
                : t("Bookmark a title, drop a file, or restore a backup.")}
          </p>
        </div>
        <div className="row library-intro-actions">
          <button className="button" onClick={exportLibrary}>
            <Download size={16} />
            {t("Export library")}
          </button>
          <button
            className="button"
            onClick={() => restoreRef.current?.click()}
          >
            <RotateCcw size={16} />
            {t("Restore backup")}
          </button>
          <button
            className="button primary"
            onClick={() => fileRef.current?.click()}
          >
            <Plus size={16} />
            {t("Import files")}
          </button>
        </div>
        <input
          className="hidden"
          ref={fileRef}
          type="file"
          multiple
          accept=".epub,.pdf,.txt,.cbz,.mp4,.webm"
          aria-label={t("Import media files")}
          onChange={async (e) => {
            if (e.target.files) await app.importFiles(e.target.files);
            e.target.value = "";
          }}
        />
        <input
          className="hidden"
          ref={restoreRef}
          type="file"
          accept=".json,application/json"
          aria-label={t("Restore library backup")}
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (file) await restoreLibrary(file);
            e.target.value = "";
          }}
        />
      </div>

      {(offline || organize.offline) && (
        <section className="library-storage" aria-label={t("Offline storage")}>
          <div>
            <strong>{t("Offline storage")}</strong>
            <span>
              {storageInfo
                ? `${(storageInfo.usage / 1048576).toFixed(1)} MB used of ${(
                    storageInfo.quota / 1073741824
                  ).toFixed(2)} GB available`
                : "Files stay in this browser’s device storage."}
            </span>
          </div>
          {storageInfo && (
            <span className="library-storage-bar" aria-hidden="true">
              <span
                style={{
                  width:
                    Math.min(
                      100,
                      Math.max(1, (storageInfo.usage / storageInfo.quota) * 100),
                    ) + "%",
                }}
              />
            </span>
          )}
        </section>
      )}

      {showResume && (
        <section
          className="library-resume"
          aria-label={t("Continue reading")}
        >
          <div className="shelf-cap">
            <h2>
              <Clock size={18} /> {t("Continue reading")}
            </h2>
            <button
              className="text-link"
              onClick={() => app.navigate("/history")}
            >
              {t("History")}
            </button>
          </div>
          <div className="library-resume-row">
            {resumeEntries.map((e) => {
              const percent = Math.min(
                100,
                Math.round((100 * e.progress) / Math.max(1, e.media.total)),
              );
              return (
                <button
                  key={e.media.id}
                  className="library-resume-card"
                  aria-label={"Resume " + e.media.title}
                  onClick={() => app.resume(e.media)}
                >
                  <span className="library-resume-cover">
                    <Cover media={e.media} />
                  </span>
                  <span className="library-resume-info">
                    <strong>{e.media.title}</strong>
                    <small>
                      {e.reader
                        ? "Chapter in progress"
                        : e.media.unit === "%"
                          ? percent + "% read"
                          : `Resume · ${e.progress} of ${e.media.total} ${e.media.unit}`}
                    </small>
                    <span className="progress-track">
                      <span style={{ width: percent + "%" }} />
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      <div className="library-tabs">
        {[
          "All",
          "In progress",
          "Planned",
          "Completed",
          "On hold",
          "Favorites",
        ].map((s) => (
          <button
            key={s}
            className={shelf === s ? "active" : ""}
            aria-pressed={shelf === s}
            onClick={() => setShelf(s)}
          >
            {s === "Favorites" && <Heart size={14} />} {t(s)}{" "}
            <span>{tabCounts[s] ?? 0}</span>
          </button>
        ))}
      </div>

      <LibraryTools
        onRemoveSelected={(ids) => setConfirm({ ids })}
        filters={{ ...organize, query: search, kind, shelf }}
        onChange={(f) => {
          setFilters((v) => ({
            ...v,
            collection: f.collection,
            tag: f.tag,
            offline: f.offline,
            favorite: f.favorite,
            q: f.query,
            kind: f.kind,
            shelf: f.shelf,
            page: 0,
          }));
        }}
        selected={selected}
        onClear={() => setSelected([])}
        onBulk={(ids, patch, message) => applyEntries(ids, patch, message)}
      />

      <div className="filter-bar library-filter-bar">
        <div className="inline-search">
          <Search size={17} />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("Search titles, authors, tags, collections…")}
            aria-label={t("Search library")}
          />
        </div>
        <select
          aria-label={t("Filter library media type")}
          value={kind}
          onChange={(e) => setKind(e.target.value)}
        >
          <option value="all">{t("All media")}</option>
          {Object.entries(kindLabels)
            .filter(([k]) => videoAllowed || !isVideoKind(k))
            .map(([k, l]) => (
              <option key={k} value={k}>
                {t(l)}
              </option>
            ))}
        </select>
        <select
          aria-label={t("Sort library")}
          value={sort}
          onChange={(e) => setSort(e.target.value)}
        >
          <option value="recent">{t("Recently added")}</option>
          <option value="opened">{t("Recently read / opened")}</option>
          <option value="title">{t("Title A-Z")}</option>
          <option value="progress">{t("Progress")}</option>
          <option value="rating">{t("My rating")}</option>
          <option value="unread">{t("Unread first")}</option>
          <option value="year">{t("Release year")}</option>
        </select>
        <div className="view-toggle">
          <button
            className={app.prefs.layout === "grid" ? "active" : ""}
            onClick={() => app.setPrefs({ layout: "grid" })}
            aria-label={t("Grid view")}
            aria-pressed={app.prefs.layout === "grid"}
          >
            <Grid2X2 size={17} />
          </button>
          <button
            className={app.prefs.layout === "list" ? "active" : ""}
            onClick={() => app.setPrefs({ layout: "list" })}
            aria-label={t("List view")}
            aria-pressed={app.prefs.layout === "list"}
          >
            <List size={17} />
          </button>
        </div>
      </div>

      {activeChips.length > 0 && (
        <div className="library-active-filters" aria-label="Active filters">
          {activeChips.map((chip, index) => (
            <button
              key={chip.label + index}
              className="filter-chip"
              onClick={chip.clear}
              aria-label={"Remove " + chip.label}
            >
              {chip.label}
              <X size={12} />
            </button>
          ))}
          <button className="text-link" onClick={clearAllFilters}>
            {t("Clear filters")}
          </button>
        </div>
      )}

      {entries.length ? (
        <div
          id="library-results"
          className={
            app.prefs.layout === "grid"
              ? "media-grid library-grid"
              : "media-list"
          }
        >
          {visible.map((e) =>
            app.prefs.layout === "grid" ? (
              <div
                key={e.media.id}
                className={
                  "selectable-card library-card" +
                  (selected.includes(e.media.id) ? " is-selected" : "")
                }
              >
                <label
                  className="selection-label"
                  title={"Select " + e.media.title}
                >
                  <input
                    type="checkbox"
                    aria-label={"Select " + e.media.title}
                    checked={selected.includes(e.media.id)}
                    onChange={(v) =>
                      setSelected((s) =>
                        v.target.checked
                          ? [...s, e.media.id]
                          : s.filter((id) => id !== e.media.id),
                      )
                    }
                  />
                </label>
                <div className="library-card-actions">
                  <button
                    className="icon-button card-action"
                    aria-label={"Favorite " + e.media.title}
                    title={e.favorite ? "Remove favorite" : "Favorite"}
                    onClick={() =>
                      applyEntries(
                        [e.media.id],
                        (entry) => ({ favorite: !entry.favorite }),
                        (e.favorite ? "Removed favorite · " : "Favorited · ") +
                          e.media.title,
                      )
                    }
                  >
                    <Heart
                      size={15}
                      fill={e.favorite ? "currentColor" : "none"}
                    />
                  </button>
                  <button
                    className="icon-button card-action"
                    aria-label={"Add progress to " + e.media.title}
                    title="Add progress"
                    disabled={e.progress >= e.media.total}
                    onClick={() =>
                      applyEntries(
                        [e.media.id],
                        (entry) => {
                          const step = entry.media.unit === "%" ? 5 : 1;
                          const progress = Math.min(
                            entry.media.total,
                            entry.progress + step,
                          );
                          return {
                            progress,
                            shelf:
                              progress >= entry.media.total
                                ? "Completed"
                                : "In progress",
                          };
                        },
                        "Progress updated · " + e.media.title,
                      )
                    }
                  >
                    <Plus size={15} />
                  </button>
                  <button
                    className="icon-button card-action card-remove"
                    aria-label={"Remove " + e.media.title}
                    title={"Remove " + e.media.title}
                    onClick={() => setConfirm({ ids: [e.media.id] })}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
                <MediaCard
                  media={e.media}
                  entry={e}
                  onOpen={app.setSelected}
                  onRate={(rating) => app.rate(e.media.id, rating)}
                />
              </div>
            ) : (
              <div className="library-row" key={e.media.id}>
                <input
                  type="checkbox"
                  aria-label={"Select " + e.media.title}
                  checked={selected.includes(e.media.id)}
                  onChange={(v) =>
                    setSelected((s) =>
                      v.target.checked
                        ? [...s, e.media.id]
                        : s.filter((id) => id !== e.media.id),
                    )
                  }
                />
                <button className="button" onClick={() => app.resume(e.media)}>
                  {requiresNativePlayback(e.media)
                    ? t("View details")
                    : t("Continue")}
                </button>
                <button
                  className="list-cover"
                  onClick={() => app.setSelected(e.media)}
                >
                  <Cover media={e.media} />
                </button>
                <div className="list-info">
                  <button
                    className="text-button"
                    onClick={() => app.setSelected(e.media)}
                  >
                    <strong>{e.media.title}</strong>
                  </button>
                  <p>
                    {e.media.creator} · {t(kindLabels[e.media.kind])}
                    {e.collections?.length
                      ? " · " + e.collections.join(", ")
                      : ""}
                  </p>
                </div>
                <select
                  aria-label={"Shelf for " + e.media.title}
                  value={e.shelf}
                  onChange={(v) => {
                    const nextShelf = v.target.value as Entry["shelf"];
                    applyEntries(
                      [e.media.id],
                      () => ({ shelf: nextShelf }),
                      "Moved " + e.media.title + " to " + nextShelf,
                    );
                  }}
                >
                  {SHELVES.map((s) => (
                    <option key={s} value={s}>
                      {t(s)}
                    </option>
                  ))}
                </select>
                <span>
                  {e.progress}/{e.media.total} {e.media.unit}
                </span>
                <RatingStars
                  value={e.rating}
                  title={e.media.title}
                  onRate={(rating) => app.rate(e.media.id, rating)}
                />
                <button
                  className="icon-button"
                  aria-label={"Favorite " + e.media.title}
                  onClick={() =>
                    applyEntries(
                      [e.media.id],
                      (entry) => ({ favorite: !entry.favorite }),
                      (e.favorite ? "Removed favorite · " : "Favorited · ") +
                        e.media.title,
                    )
                  }
                >
                  <Heart
                    size={17}
                    fill={e.favorite ? "currentColor" : "none"}
                  />
                </button>
                <button
                  className="icon-button"
                  aria-label={"Remove " + e.media.title}
                  onClick={() => setConfirm({ ids: [e.media.id] })}
                >
                  <Trash2 size={16} />
                </button>
              </div>
            ),
          )}
        </div>
      ) : (
        <Empty
          icon={offline ? Download : BookOpen}
          title={
            offline
              ? t("Pack a little story for the road")
              : app.entries.length
                ? t("No titles match these filters")
                : t("Your next chapter starts here")
          }
          body={
            offline
              ? t(
                  "Save a supported book from its details, or import a file to carry it with you.",
                )
              : app.entries.length
                ? t(
                    "Try a different shelf, clear the filters, or search by author or tag.",
                  )
                : t("Discover something you love, or drop files from your device.")
          }
        >
          {app.entries.length && activeChips.length ? (
            <button className="button primary" onClick={clearAllFilters}>
              {t("Clear filters")} <X size={16} />
            </button>
          ) : (
            <button
              className="button primary"
              onClick={() => app.navigate("/explore")}
            >
              {t("Discover your first favorite")} <ArrowUpRight size={16} />
            </button>
          )}
        </Empty>
      )}

      {entries.length > PAGE_SIZE && (
        <div className="filter-bar library-pagination">
          <button
            className="button"
            aria-label="Previous shelf page"
            disabled={page === 0}
            onClick={() => turn(page - 1)}
          >
            {t("Previous")}
          </button>
          <span role="status">
            {t("Page {page} of {pages} · {count} titles", {
              page: page + 1,
              pages: Math.ceil(entries.length / PAGE_SIZE),
              count: entries.length,
            })}
          </span>
          <button
            className="button"
            aria-label="Next shelf page"
            disabled={(page + 1) * PAGE_SIZE >= entries.length}
            onClick={() => turn(page + 1)}
          >
            {t("Next")}
          </button>
        </div>
      )}

      {undo && (
        <div className="library-undo" role="status">
          <span>{undo.message}</span>
          <button
            className="button primary"
            onClick={() => {
              undo.revert();
              setUndo(null);
            }}
          >
            {t("Undo")}
          </button>
          <button
            className="icon-button"
            aria-label="Dismiss undo"
            onClick={() => setUndo(null)}
          >
            <X size={15} />
          </button>
        </div>
      )}

      {confirm && (
        <div className="confirm-bar" role="group" aria-label="Confirm removal">
          <span>
            {removalPrompt(
              confirm.ids.map(
                (id) =>
                  app.entries.find((e) => e.media.id === id)?.media.title ??
                  "this title",
              ),
            )}
          </span>
          <button className="button" onClick={() => setConfirm(null)}>
            {t("Keep it")}
          </button>
          <button
            className="button danger"
            onClick={() => {
              const ids = confirm.ids;
              setConfirm(null);
              setSelected((s) => s.filter((id) => !ids.includes(id)));
              for (const id of ids) void app.remove(id);
            }}
          >
            {t("Remove")}
          </button>
        </div>
      )}
      <div className="quiet-note">
        <span>♡</span>
        {offline
          ? "Offline files stay in this browser. Keep a backup of originals; clearing browser storage removes downloads."
          : "Drop files or a backup anywhere here. Export your collection anytime; use Accounts to import MAL, Goodreads, or AniList lists."}
      </div>
    </div>
  );
}
