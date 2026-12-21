import {
  canWatchVideo,
  isRemoteVideo,
  isVideoKind,
  requiresNativePlayback,
} from "../core/nativeStreaming";
import { useRef, useState } from "react";
import {
  Plus,
  Search,
  Grid2X2,
  List,
  Upload,
  Download,
  BookOpen,
  Heart,
  ArrowUpRight,
  Trash2,
} from "lucide-react";
import { useUrlState } from "../core/navigation";
import { useApp } from "../core/Store";
import { MediaCard, Empty, Cover, kindLabels } from "../components/ui";
import { RatingStars } from "../components/EntryActions";
import { removalPrompt } from "../core/library";
import type { Entry } from "../core/types";
import { LibraryTools } from "./LibraryTools";
export function Library({ offline = false }: { offline?: boolean }) {
  const app = useApp();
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
  const fileRef = useRef<HTMLInputElement>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const videoAllowed = canWatchVideo();
  let entries = app.entries.filter(
    (e) =>
      (videoAllowed || !isRemoteVideo(e.media)) &&
      (!offline || e.offline) &&
      (!organize.offline || e.offline) &&
      (!organize.favorite || e.favorite) &&
      (!organize.collection || e.collections?.includes(organize.collection)) &&
      (!organize.tag ||
        [...(e.customTags || []), ...e.media.tags].some((t) =>
          t.toLowerCase().includes(organize.tag.toLowerCase()),
        )) &&
      (shelf === "All" ||
        (shelf === "Favorites" && e.favorite) ||
        e.shelf === shelf) &&
      (kind === "all" || e.media.kind === kind) &&
      e.media.title.toLowerCase().includes(search.toLowerCase()),
  );
  entries = entries.sort((a, b) =>
    sort === "title"
      ? a.media.title.localeCompare(b.media.title)
      : sort === "progress"
        ? b.progress / Math.max(1, b.media.total || 0) -
          a.progress / Math.max(1, a.media.total || 0)
        : b.addedAt.localeCompare(a.addedAt),
  );
  const page = Math.min(
    filters.page,
    Math.max(0, Math.ceil(entries.length / 60) - 1),
  );
  const visible = entries.slice(page * 60, (page + 1) * 60);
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
  return (
    <>
      <div className={"intro-banner " + (offline ? "mint" : "")}>
        {app.prefs.mascot && (
          <img src="/assets/sprouts-2.webp" width="100" height="100" alt="" />
        )}
        <div>
          <h2>
            {offline
              ? app.entries.filter((e) => e.offline).length + " saved offline"
              : app.entries.length
                ? app.entries.length +
                  (app.entries.length === 1 ? " saved title" : " saved titles")
                : "Start your collection"}
          </h2>
          <p>
            {offline
              ? "Available on this device, even without Wi-Fi."
              : app.entries.length
                ? app.entries.filter((e) => e.shelf === "In progress").length +
                  " in progress · " +
                  app.entries.filter((e) => e.favorite).length +
                  " favorites · Saved on this device"
                : "Bookmark a title or bring your own books, comics and videos."}
          </p>
        </div>
        <div className="row">
          <button className="button" onClick={exportLibrary}>
            <Download size={16} />
            Export library
          </button>
          <button
            className="button primary"
            onClick={() => fileRef.current?.click()}
          >
            <Plus size={16} />
            Import files
          </button>
        </div>
        <input
          className="hidden"
          ref={fileRef}
          type="file"
          multiple
          accept=".epub,.pdf,.txt,.cbz,.mp4,.webm"
          aria-label="Import media files"
          onChange={async (e) => {
            if (e.target.files) await app.importFiles(e.target.files);
            e.target.value = "";
          }}
        />
      </div>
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
            {s === "Favorites" && <Heart size={14} />} {s}{" "}
            <span>
              {
                app.entries.filter(
                  (e) =>
                    (!offline || e.offline) &&
                    (s === "All" ||
                      (s === "Favorites" && e.favorite) ||
                      e.shelf === s),
                ).length
              }
            </span>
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
      />
      <div className="filter-bar">
        <div className="inline-search">
          <Search size={17} />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search your collection…"
            aria-label="Search library"
          />
        </div>
        <select
          aria-label="Filter library media type"
          value={kind}
          onChange={(e) => setKind(e.target.value)}
        >
          <option value="all">All media</option>
          {Object.entries(kindLabels)
            .filter(([k]) => videoAllowed || !isVideoKind(k))
            .map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
        </select>
        <select
          aria-label="Sort library"
          value={sort}
          onChange={(e) => setSort(e.target.value)}
        >
          <option value="recent">Recently added</option>
          <option value="title">Title A–Z</option>
          <option value="progress">Progress</option>
        </select>
        <div className="view-toggle">
          <button
            className={app.prefs.layout === "grid" ? "active" : ""}
            onClick={() => app.setPrefs({ layout: "grid" })}
            aria-label="Grid view"
            aria-pressed={app.prefs.layout === "grid"}
          >
            <Grid2X2 size={17} />
          </button>
          <button
            className={app.prefs.layout === "list" ? "active" : ""}
            onClick={() => app.setPrefs({ layout: "list" })}
            aria-label="List view"
            aria-pressed={app.prefs.layout === "list"}
          >
            <List size={17} />
          </button>
        </div>
      </div>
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
              <div key={e.media.id} className="selectable-card">
                <label className="selection-label">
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
                  />{" "}
                  Select
                </label>
                <MediaCard
                  key={e.media.id}
                  media={e.media}
                  entry={e}
                  onOpen={app.setSelected}
                  onRate={(rating) => app.rate(e.media.id, rating)}
                />
                <div className="row" style={{ justifyContent: "flex-end" }}>
                  <button
                    className="icon-button"
                    aria-label={"Remove " + e.media.title}
                    title={"Remove " + e.media.title}
                    onClick={() => setConfirm({ ids: [e.media.id] })}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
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
                  {requiresNativePlayback(e.media) ? "View details" : "Continue"}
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
                    {e.media.creator} · {kindLabels[e.media.kind]}
                  </p>
                </div>
                <select
                  aria-label={"Shelf for " + e.media.title}
                  value={e.shelf}
                  onChange={(v) =>
                    app.update(e.media.id, {
                      shelf: v.target.value as Entry["shelf"],
                    })
                  }
                >
                  {["Planned", "In progress", "Completed", "On hold"].map(
                    (s) => (
                      <option key={s}>{s}</option>
                    ),
                  )}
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
                    app.update(e.media.id, { favorite: !e.favorite })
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
              ? "Pack a little story for the road"
              : "Your next chapter starts here"
          }
          body={
            offline
              ? "Save a supported book from its details, or import a file to carry it with you."
              : app.entries.length
                ? "No titles match these filters. Try another shelf."
                : "Discover something you love, or bring files from your device."
          }
        >
          <button
            className="button primary"
            onClick={() => app.navigate("/explore")}
          >
            Discover your first favorite <ArrowUpRight size={16} />
          </button>
        </Empty>
      )}
      {entries.length > 60 && (
        <div className="filter-bar library-pagination">
          <button
            className="button"
            aria-label="Previous shelf page"
            disabled={page === 0}
            onClick={() => turn(page - 1)}
          >
            Previous
          </button>
          <span role="status">
            Page {page + 1} of {Math.ceil(entries.length / 60)} ·{" "}
            {entries.length} titles
          </span>
          <button
            className="button"
            aria-label="Next shelf page"
            disabled={(page + 1) * 60 >= entries.length}
            onClick={() => turn(page + 1)}
          >
            Next
          </button>
        </div>
      )}
      {confirm && (
        <div
          className="confirm-bar"
          role="group"
            aria-label="Confirm removal"
          >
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
              Keep it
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
            Remove
          </button>
        </div>
      )}
      <div className="quiet-note">
        <span>♡</span>
        {offline
          ? "Offline files stay in this browser. Keep a backup of originals; clearing browser storage removes downloads."
          : "You can export your collection anytime. Use Accounts to import MAL, Goodreads, or AniList lists."}
      </div>
    </>
  );
}
