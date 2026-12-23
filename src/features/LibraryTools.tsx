import { useState } from "react";
import { useApp } from "../core/Store";
import { translator } from "../core/i18n";
import type { LibrarySearch } from "../core/workspace";
import type { Entry, Shelf } from "../core/types";

const BULK_SHELVES: Shelf[] = ["Planned", "In progress", "Completed", "On hold"];

export function LibraryTools({
  filters,
  onChange,
  selected,
  onClear,
  onRemoveSelected,
  onBulk,
}: {
  filters: Omit<LibrarySearch, "id" | "name">;
  onChange: (f: Omit<LibrarySearch, "id" | "name">) => void;
  selected: string[];
  onClear: () => void;
  /** Bulk removal, confirmed by the library page before anything is dropped. */
  onRemoveSelected?: (ids: string[]) => void;
  /** Undo-aware bulk update supplied by MyLibrary. */
  onBulk?: (
    ids: string[],
    patch: (entry: Entry) => Partial<Entry>,
    message: string,
  ) => void;
}) {
  const app = useApp(),
    [name, setName] = useState(""),
    [collection, setCollection] = useState(""),
    [tag, setTag] = useState(""),
    [managed, setManaged] = useState(""),
    [renameTo, setRenameTo] = useState(""),
    [loadedSearch, setLoadedSearch] = useState("");
  const t = translator(app.prefs.language);
  function bulk(
    makePatch: (entry: Entry) => Partial<Entry>,
    message: string,
    ids = selected,
  ) {
    if (!ids.length) {
      app.toast(message);
      return;
    }
    if (onBulk) {
      onBulk(ids, makePatch, message);
      return;
    }
    for (const id of ids) {
      const entry = app.entries.find((e) => e.media.id === id);
      if (entry) app.update(id, makePatch(entry));
    }
    app.toast(message);
  }
  function collectionCount(value: string) {
    return app.entries.filter((e) => e.collections?.includes(value)).length;
  }
  function renameCollection() {
    const from = managed;
    const to = renameTo.trim();
    if (!from || !to || from === to) return;
    app.setWorkspace((w) => ({
      ...w,
      collections: w.collections.map((c) => (c === from ? to : c)),
      savedSearches: w.savedSearches.map((s) =>
        s.collection === from ? { ...s, collection: to } : s,
      ),
    }));
    const affected = app.entries
      .filter((e) => e.collections?.includes(from))
      .map((e) => e.media.id);
    if (affected.length)
      bulk(
        (entry) => ({
          collections: [
            ...new Set(
              (entry.collections || []).map((c) => (c === from ? to : c)),
            ),
          ],
        }),
        t("Renamed collection to {name}", { name: to }),
        affected,
      );
    if (filters.collection === from) onChange({ ...filters, collection: to });
    setManaged(to);
    setRenameTo("");
  }
  function deleteCollection() {
    const target = managed;
    if (!target) return;
    app.setWorkspace((w) => ({
      ...w,
      collections: w.collections.filter((c) => c !== target),
      savedSearches: w.savedSearches.map((s) =>
        s.collection === target ? { ...s, collection: "" } : s,
      ),
    }));
    const affected = app.entries
      .filter((e) => e.collections?.includes(target))
      .map((e) => e.media.id);
    if (affected.length)
      bulk(
        (entry) => ({
          collections: (entry.collections || []).filter((c) => c !== target),
        }),
        t("Removed collection {name}", { name: target }),
        affected,
      );
    if (filters.collection === target)
      onChange({ ...filters, collection: "" });
    setManaged("");
    setRenameTo("");
  }
  function deleteSavedSearch() {
    if (!loadedSearch) return;
    app.setWorkspace((w) => ({
      ...w,
      savedSearches: w.savedSearches.filter((s) => s.id !== loadedSearch),
    }));
    setLoadedSearch("");
    app.toast(t("Saved search removed."));
  }
  return (
    <section className="library-tools" aria-label={t("Organize your library")}>
      <div className="filter-bar library-tools-bar">
        <label>
          {t("Collection")}
          <select
            aria-label={t("Filter collection")}
            value={filters.collection}
            onChange={(e) =>
              onChange({ ...filters, collection: e.target.value })
            }
          >
            <option value="">{t("All collections")}</option>
            {app.workspace.collections.map((c) => (
              <option key={c} value={c}>
                {c} ({collectionCount(c)})
              </option>
            ))}
          </select>
        </label>
        <label>
          {t("Tag")}
          <input
            aria-label={t("Filter tag")}
            value={filters.tag}
            onChange={(e) => onChange({ ...filters, tag: e.target.value })}
          />
        </label>
        <label className="row library-tool-check">
          <input
            type="checkbox"
            checked={filters.offline}
            onChange={(e) =>
              onChange({ ...filters, offline: e.target.checked })
            }
          />{" "}
          {t("Downloaded")}
        </label>
        <label className="row library-tool-check">
          <input
            type="checkbox"
            checked={filters.favorite}
            onChange={(e) =>
              onChange({ ...filters, favorite: e.target.checked })
            }
          />{" "}
          {t("Favorites")}
        </label>
        <select
          aria-label={t("Saved searches")}
          defaultValue=""
          onChange={(e) => {
            const s = app.workspace.savedSearches.find(
              (s) => s.id === e.target.value,
            );
            if (s) {
              setLoadedSearch(s.id);
              onChange(s);
            }
            e.target.value = "";
          }}
        >
          <option value="">{t("Load saved search…")}</option>
          {app.workspace.savedSearches.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        {loadedSearch && (
          <button
            className="button"
            aria-label={t("Delete saved search")}
            onClick={deleteSavedSearch}
          >
            {t("Delete saved search")}
          </button>
        )}
        <input
          aria-label={t("Saved search name")}
          placeholder={t("Name these filters")}
          maxLength={80}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <button
          className="button"
          disabled={!name.trim()}
          onClick={() => {
            app.setWorkspace((w) => ({
              ...w,
              savedSearches: [
                ...w.savedSearches.filter((s) => s.name !== name.trim()),
                { ...filters, id: crypto.randomUUID(), name: name.trim() },
              ].slice(-50),
            }));
            setName("");
            app.toast(t("Search saved ♡"));
          }}
        >
          {t("Save search")}
        </button>
      </div>
      <details>
        <summary>
          {t("Create collections & bulk edit · {count} selected", {
            count: selected.length,
          })}
        </summary>
        <div className="library-bulk-panel">
          <div className="filter-bar">
            <input
              aria-label={t("Collection name")}
              placeholder={t("New or existing collection")}
              maxLength={80}
              value={collection}
              onChange={(e) => setCollection(e.target.value)}
            />
            <button
              className="button"
              disabled={!collection.trim()}
              onClick={() => {
                const c = collection.trim();
                app.setWorkspace((w) => ({
                  ...w,
                  collections: [...new Set([...w.collections, c])],
                }));
                if (selected.length)
                  bulk(
                    (entry) => ({
                      collections: [
                        ...new Set([...(entry.collections || []), c]),
                      ],
                    }),
                    t("Added {count} titles to {name}", {
                      count: selected.length,
                      name: c,
                    }),
                  );
                else app.toast(t("Collection created"));
                setCollection("");
              }}
            >
              {t("Create / add to collection")}
            </button>
            <input
              aria-label={t("Bulk tag")}
              placeholder={t("Add a tag")}
              maxLength={80}
              value={tag}
              onChange={(e) => setTag(e.target.value)}
            />
            <button
              className="button"
              disabled={!tag.trim() || !selected.length}
              onClick={() => {
                const nextTag = tag.trim();
                bulk(
                  (entry) => ({
                    customTags: [
                      ...new Set([...(entry.customTags || []), nextTag]),
                    ],
                  }),
                  t("Applied tag {tag}", { tag: nextTag }),
                );
                setTag("");
              }}
            >
              {t("Apply tag")}
            </button>
            <select
              aria-label={t("Bulk shelf")}
              disabled={!selected.length}
              defaultValue=""
              onChange={(e) => {
                const nextShelf = e.target.value as Shelf;
                if (nextShelf)
                  bulk(
                    () => ({ shelf: nextShelf }),
                    t("Moved {count} titles to {shelf}", {
                      count: selected.length,
                      shelf: t(nextShelf),
                    }),
                  );
                e.target.value = "";
              }}
            >
              <option value="">{t("Move selected to…")}</option>
              {BULK_SHELVES.map((s) => (
                <option key={s}>{t(s)}</option>
              ))}
            </select>
            <button className="button" onClick={onClear}>
              {t("Clear selection")}
            </button>
            {onRemoveSelected && (
              <button
                className="button danger"
                aria-label={t("Remove selected titles")}
                disabled={!selected.length}
                onClick={() => onRemoveSelected(selected)}
              >
                {t("Remove selected")}
              </button>
            )}
          </div>
          {app.workspace.collections.length > 0 && (
            <div className="filter-bar collection-manager">
              <label>
                {t("Manage collection")}
                <select
                  aria-label={t("Manage collection")}
                  value={managed}
                  onChange={(e) => {
                    setManaged(e.target.value);
                    setRenameTo("");
                  }}
                >
                  <option value="">{t("Choose a collection…")}</option>
                  {app.workspace.collections.map((c) => (
                    <option key={c} value={c}>
                      {c} ({collectionCount(c)})
                    </option>
                  ))}
                </select>
              </label>
              <input
                aria-label={t("Rename collection to")}
                placeholder={t("New collection name")}
                maxLength={80}
                value={renameTo}
                onChange={(e) => setRenameTo(e.target.value)}
              />
              <button
                className="button"
                disabled={!managed || !renameTo.trim()}
                onClick={renameCollection}
              >
                {t("Rename collection")}
              </button>
              <button
                className="button danger"
                disabled={!managed}
                onClick={deleteCollection}
              >
                {t("Delete collection")}
              </button>
            </div>
          )}
        </div>
      </details>
    </section>
  );
}
