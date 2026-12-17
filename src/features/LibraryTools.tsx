import { useState } from "react";
import { useApp } from "../core/Store";
import type { LibrarySearch } from "../core/workspace";
export function LibraryTools({
  filters,
  onChange,
  selected,
  onClear,
  onRemoveSelected,
}: {
  filters: Omit<LibrarySearch, "id" | "name">;
  onChange: (f: Omit<LibrarySearch, "id" | "name">) => void;
  selected: string[];
  onClear: () => void;
  /** Bulk removal, confirmed by the library page before anything is dropped. */
  onRemoveSelected?: (ids: string[]) => void;
}) {
  const app = useApp(),
    [name, setName] = useState(""),
    [collection, setCollection] = useState(""),
    [tag, setTag] = useState("");
  return (
    <section className="library-tools" aria-label="Organize your library">
      <div className="filter-bar">
        <label>
          Collection
          <select
            aria-label="Filter collection"
            value={filters.collection}
            onChange={(e) =>
              onChange({ ...filters, collection: e.target.value })
            }
          >
            <option value="">All collections</option>
            {app.workspace.collections.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <label>
          Tag
          <input
            aria-label="Filter tag"
            value={filters.tag}
            onChange={(e) => onChange({ ...filters, tag: e.target.value })}
          />
        </label>
        <label className="row">
          <input
            type="checkbox"
            checked={filters.offline}
            onChange={(e) =>
              onChange({ ...filters, offline: e.target.checked })
            }
          />{" "}
          Downloaded
        </label>
        <label className="row">
          <input
            type="checkbox"
            checked={filters.favorite}
            onChange={(e) =>
              onChange({ ...filters, favorite: e.target.checked })
            }
          />{" "}
          Favorites
        </label>
        <select
          aria-label="Saved searches"
          defaultValue=""
          onChange={(e) => {
            const s = app.workspace.savedSearches.find(
              (s) => s.id === e.target.value,
            );
            if (s) onChange(s);
            e.target.value = "";
          }}
        >
          <option value="">Load saved search…</option>
          {app.workspace.savedSearches.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <input
          aria-label="Saved search name"
          placeholder="Name these filters"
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
            app.toast("Search saved ♡");
          }}
        >
          Save search
        </button>
      </div>
      <details>
        <summary>
          Create collections & bulk edit · {selected.length} selected
        </summary>
        <div className="filter-bar">
          <input
            aria-label="Collection name"
            placeholder="New or existing collection"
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
              selected.forEach((id) => {
                const e = app.entries.find((e) => e.media.id === id);
                app.update(id, {
                  collections: [...new Set([...(e?.collections || []), c])],
                });
              });
              app.toast(
                selected.length ? "Added to collection" : "Collection created",
              );
            }}
          >
            Create / add to collection
          </button>
          <input
            aria-label="Bulk tag"
            placeholder="Add a tag"
            maxLength={80}
            value={tag}
            onChange={(e) => setTag(e.target.value)}
          />
          <button
            className="button"
            disabled={!tag.trim() || !selected.length}
            onClick={() =>
              selected.forEach((id) => {
                const e = app.entries.find((e) => e.media.id === id);
                app.update(id, {
                  customTags: [
                    ...new Set([...(e?.customTags || []), tag.trim()]),
                  ],
                });
              })
            }
          >
            Apply tag
          </button>
          <select
            aria-label="Bulk shelf"
            disabled={!selected.length}
            defaultValue=""
            onChange={(e) => {
              if (e.target.value)
                selected.forEach((id) =>
                  app.update(id, { shelf: e.target.value as any }),
                );
              e.target.value = "";
            }}
          >
            <option value="">Move selected to…</option>
            {["Planned", "In progress", "Completed", "On hold"].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
          <button className="button" onClick={onClear}>
            Clear selection
          </button>
          {onRemoveSelected && (
            <button
              className="button danger"
              aria-label="Remove selected titles"
              disabled={!selected.length}
              onClick={() => onRemoveSelected(selected)}
            >
              Remove selected
            </button>
          )}
        </div>
      </details>
    </section>
  );
}
