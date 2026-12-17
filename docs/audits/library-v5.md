# Library, history & personal rating audit (v5)

Scope: `src/features/Library.tsx`, `LibraryTools.tsx`, `Home.tsx`, `src/core/Store.tsx`,
`storage.ts`, `library.ts`, `history.ts`, `types.ts`, `routes.ts`, `src/components/Shell.tsx`,
`ui.tsx`, `EntryActions.tsx`, `src/features/History.tsx`, plus two surgical edits outside the
declared file list (`src/main.tsx` route, `src/features/Reader.tsx` unsaved-entry fallback).

## 1. "We can't delete things from the library" — root causes

1. **No remove control in the default layout.** `prefs.layout` defaults to `"grid"`, and the grid
   branch of `Library.tsx` rendered only a select checkbox + `MediaCard`. The only
   `Remove <title>` button lived in the list branch, so most users had no way to delete at all.
2. **Bulk selection could not delete.** `LibraryTools` offered collections, tags and shelf moves for
   the selected ids, but no removal action.
3. **Removal was all-or-nothing on IndexedDB.** `Store.remove` awaited `removeFile(id)` and
   `removeAssociatedDownloads(id)` *before* `setEntries(...)`, and swallowed the rejection into a
   toast. Any IndexedDB failure (private mode, blocked upgrade, quota, vault error) left the entry
   in `entries` — nothing visible happened.
4. **The confirm bar was anonymous.** It asked "Remove this title…" without naming the title, and
   bulk removal had no confirmation path.

Fixes: per-card remove button in grid layout (list keeps its own), `Remove selected` in the bulk
tools, `removeFromLibrary()` in `src/core/library.ts` drops the entry and writes the `deleted`
tombstone **first** and only then cleans device files (failures reported, never swallowed),
`removalPrompt(titles)` names the title (or counts titles for bulk), and the offline library view
(`<Library offline />` from Downloads, and `/library?offline=true`) uses the same component so it
behaves identically. `mergeSnapshots` still filters any remote entry whose stamp is not newer than
the tombstone — verified by test.

## 2. Automatic library insertion removed

`Store.resume()` used to `add(media)` whenever `resumePath()` started with `/read/`. That was the
main silent insert path (Hero, MediaCard Continue, Home, Statistics, palette, Details).
Now

* `resume()` records a history visit and only refreshes `lastOpenedAt` when the title is already saved;
* `setSelected()` (the title/details open path) records a history visit;
* `add()` remains the explicit "Save to library" action and now seeds the entry with the history
  rating, progress, reader/position so nothing is lost when a visited title is saved later.

Existing entries are untouched. Remaining auto-insert sites **outside this node's files**:
`src/features/Manga.tsx:421` (`openChapter`) and `src/features/MangaReader.tsx:338-340`
(chapter load) still call `app.add(media)`; `src/features/Details.tsx:68` adds on *download*
(explicit user action). The integrator should replace the Manga call with a visit record.

`src/features/Reader.tsx` `ReaderPage` used to refuse playback when no entry existed
("This title isn't on this device"). It now falls back to the history visit via `visitEntry()`
(lightweight progress/position), and `Store.update()` writes reader progress back into the history
record when the title is not saved — so reading works unsaved and transfers on save.

## 3. History model (`src/core/history.ts`, `mochi.history`)

* Device-local `localStorage` key `mochi.history`, validated/bounded on read (`HISTORY_LIMIT = 200`).
* One record per media id: `{ mediaId, media, lastOpenedAt, opens, progress?, shelf?, reader?, position?, rating? }`.
* `media` is an **allow-listed snapshot** (`snapshotMedia`): bounded strings (title 200, description 400,
  cover 1000, ≤8 tags), no `url`, no headers/cookies/tokens → no credentials can leak into history.
* Removing a history item never touches `entries`, and removing a library entry never touches
  history; "Clear history" requires a confirm and leaves the library alone.
* Page at `/history` (main navigation, sidebar + profile menu), grouped by local day, newest first,
  count per day, 40 per page, actions: Continue, Save to library, Rate, Remove from history.
* Bounded: 200 records, paginated rendering, `groupByDay` over the visible page only.

Snapshot/export: the shared `Snapshot` schema (`shared/workspace.ts`, schemaVersion 2) is **not**
modified — it is outside this node's file list and `workspace.history` holds *reading sessions*
(`seconds`), which the Statistics page reads; mixing visits there would corrupt reading time and the
merge rule (`a.seconds > b.seconds`) would drop edits. The `deleted` tombstone map and its 20 000-key
`record()` budget are untouched and still guard library removal. The library export
(`Library.tsx` → `mochi-library.json`) now includes `history` alongside `entries` (which carry
`rating`), so a local backup restores both.

## 4. Personal rating

* `rating?: 1|2|3|4|5` on `Entry` (`src/core/types.ts`) and on the history record.
* Strictly separate from `media.score` (third-party catalogue score on covers): never written to it,
  never sent anywhere. `media.score` remains displayed on covers/details.
* Editable from the history row, the library grid card, the library list row, and any title page via
  `EntryActions` (self-contained: `<EntryActions media={media} />`).
* Clearing removes the key (`delete`), so a cleared rating is distinguishable from 0.
* Included in the library export and in the workspace snapshot through `entries` (rating survives
  `mergeSnapshots` because entry updates bump `updatedAt`).

## 5. Details.tsx snippet for the integrator

```tsx
import { EntryActions } from "../components/EntryActions";
// …inside .detail-actions, next to the title/actions:
<EntryActions media={media} onSave={app.add} onRate={app.rate} onContinue={app.resume} />
```
(`onSave`/`onRate`/`onContinue` are optional — the component defaults to the store.)

## 6. Tests

* `tests/library-delete.test.mjs` — grid per-card remove, bulk remove, offline view, confirm prompt,
  removal survives cleanup failure, cleanup runs when healthy, tombstones beat a stale sync merge.
* `tests/history-visits.test.mjs` — one item per title, re-open updates `lastOpenedAt`, bound,
  history/library removal independence, rating set/change/clear, reload + serialisation,
  malformed-record rejection, credential-free bounded snapshot, day grouping.
* `tests/rating-personal.test.mjs` — valid star range, rating never overwrites `media.score`,
  rating survives merge and clearing, rating carries into a saved entry.
* `tests/library-browser-check.mjs` — Chromium run (reuses the installed Playwright browser) against
  a local dev server: grid delete + tombstone, open records history not a library entry, re-open
  keeps one item, rate → reload, save from history, remove from history keeps the library entry,
  clear history, 360 px overflow check.

## 7. Known limitations

* `Manga.tsx` / `MangaReader.tsx` still auto-save on chapter open (not this node's files).
* History is device-local; it is not part of the synced `Snapshot` schema (see §3).
* `media.url` is deliberately not kept in a history snapshot (may embed access tokens), so
  "Continue" re-resolves a source instead of replaying a signed URL.
