# v5 library, history, rating and streaming report (consolidated)

Date: 2026-12-18. Integrator consolidation of [library-v5.md](library-v5.md) and
[streaming-torrentio-v5.md](streaming-torrentio-v5.md). Both lanes were finished and judged
separately; this file records the three user complaints, what was root-caused, what shipped,
where the evidence lives, how to re-run it and what is still not true.

## 1. "We can't delete things from the library"

**Root cause.** `prefs.layout` defaults to `"grid"`, and the grid branch of `src/features/Library.tsx`
rendered only a selection checkbox plus `MediaCard`; the only `Remove <title>` control was in the list
branch, so the default layout had no way to delete. Bulk selection (`LibraryTools.tsx`) had no removal
action either. Worse, `Store.remove` awaited `removeFile(id)` and `removeAssociatedDownloads(id)`
*before* `setEntries(...)` and swallowed any rejection into a toast, so an IndexedDB failure left the
entry visible and nothing deleted. The confirm bar was anonymous.

**Fix.** `src/core/library.ts` (`removeFromLibrary`, `dropEntry`, `tombstone`, `removalPrompt`) drops the
entry and writes the `deleted` tombstone first, then cancels downloads and cleans files, reporting a
cleanup failure instead of hiding it. A per-card remove button exists in the grid layout (the list keeps
its own), `Remove selected` was added to the bulk tools, the offline library view reuses the same
component, and the confirm bar names the title (`removalPrompt(titles)`). `mergeSnapshots` still refuses
a remote entry whose stamp is not newer than the tombstone.

**Evidence.** `tests/library-delete.test.mjs` (7 tests), `tests/library-browser-check.mjs` (Chromium).
**Re-run.** `npm run test:library` → 20 tests, 20 pass (all three v5 suites);
`npm run dev` in one shell, then `npm run browser:library`.

**Limitation.** Removal only cleans what this device owns; a second synced device keeps the entry until
its next tombstone-aware merge.

## 2. Opening a title saved it automatically; no personal rating

**Root cause.** `Store.resume()` called `add(media)` whenever the resume path started with `/read/`, so
simply opening a title silently inserted it into the library. `Manga.tsx` `openChapter` and the
`MangaReader.tsx` deep-link effect did the same. There was no user-owned rating at all — only the
third-party `media.score` shown on covers.

**Fix.** Opening a title (`setSelected`, `resume`, the manga chapter paths) now records a device-local
History visit (`src/core/history.ts`, `mochi.history`, one record per media id, bounded at 200, oldest
evicted, allow-listed credential-free snapshot) rendered at `/history` — grouped by local day, with
Continue / Save to library / Rate / Remove-from-history actions. `add()` is the explicit "Save to
library" action and seeds the entry from the visit (progress, reader, position, rating). `Store.update()`
writes progress into the visit while the title is unsaved. Personal 1–5 `rating` lives on the history
record and on the `Entry`, is never written to `media.score`, and is editable from the history row, the
library card/row and any title page through `src/components/EntryActions.tsx`
(`<EntryActions media={media} />`, wired into `src/features/Details.tsx` by the integrator).
Removing a history item never touches the library and vice versa.

**Evidence.** `tests/history-visits.test.mjs` (9), `tests/rating-personal.test.mjs` (4),
`tests/library-browser-check.mjs` (grid delete, open→history, re-open keeps one item, rate survives
reload, save from history carries the rating, history removal keeps the entry, clear history with
confirm, 360 px overflow 0, no page errors: 18/18).
**Re-run.** `npm run test:library`; `npm run dev` + `npm run browser:library`.

**Limitation.** Visits are device-local. `shared/workspace.ts` `workspace.history` holds reading
*sessions* (`seconds`) that the Statistics page reads, so visits are deliberately not in the synced
snapshot; the library export (`mochi-library.json`) does include both entries (with `rating`) and
history. `media.url` is dropped from the snapshot, so Continue re-resolves a source rather than
replaying a signed URL.

## 3. Naruto Shippuden streams nothing (desktop browser and iPhone Safari)

**Root cause (proved live).** (a) `src/core/catalog.ts:118` bundles the title as `mal:anime:1735`
with no `sourceId`; `streamTarget()` therefore produced `mal:anime:1735`, while Torrentio's manifest
only accepts `idPrefixes: ["tt","kitsu"]`, so `supportsResource()` rejected it and **no request was
sent at all**. (b) The existing `/api/anime-map` path maps MAL → Kitsu (`kitsu:1555`), whose
`/stream/series/kitsu:1555:1:1.json` returns 0 streams. (c) Torrentio answers only the Stremio episode
form: `tt0988824.json` → 0 streams, `tt0988824:1:1.json` → 141 streams. (d) Cinemeta lists season 0
specials first, and `tt0988824:0:1` returns 0 streams. (e) Every one of those 141 streams carries
`infoHash` and no `url` on the default (non-debrid) manifest, so a plain browser has nothing it can
hand to `<video>`.

**Fix.** `src/providers/streamIds.ts` + `server/stream-ids.mjs` + `GET /api/stream-ids?mal=` map
MAL → AniList exact `idMal` → titles → Cinemeta exact normalised title + year → IMDb id, cached
(bounded 200 entries, 6 h hits / 5 min misses, no keys). `Reader.tsx` maps bundled `mal:anime:*` ids,
picks the first regular-season episode, and shows the resolved episode in the URL
(`?episode=tt0988824:1:1`); each source result now carries `ok | empty | timeout | error`, and refusals
name the id and the accepted prefixes. `BrowserTorrentPlayer.tsx` + `playbackCapability.ts` give
iPhone/iPad Safari an explicit explanation panel instead of an endless spinner.

**Evidence.** `scripts/probe-streaming-live.mjs` (the live requests quoted in
[streaming-torrentio-v5.md](streaming-torrentio-v5.md) §1–2), `tests/torrentio.test.mjs`,
`tests/e2e/live-naruto.spec.ts` (`MOCHI_LIVE=1`, desktop: 2 passed — 30 stream rows rendered,
0 rows with a direct HTTPS `url`, 0 `<video>` elements; the bundled open film played with real bytes,
`currentTime 0.70 s`, `readyState 4`).
**Re-run.** `npm run probe:streaming`; `MOCHI_LIVE=1 node --test tests/torrentio.test.mjs`;
`MOCHI_LIVE=1 npx playwright test tests/e2e/live-naruto.spec.ts --project=desktop`.

**Limitation (honest).** Streams are now *found and listed*, not played, with the default manifest.
Naruto in a plain desktop browser needs a debrid service configured in Torrentio (direct HTTPS `url`),
the optional hosted media service, or the Webtor tab (`https://webtor.io/<hash>`, which answered 403
to a non-browser request), and Mochi Desktop plays the same magnet through its on-device Go engine.
iPhone Safari cannot play a magnet at all — the UI now says so and names the fix instead of failing
silently. A bundled anime with no IMDb match fails with an explicit message. The Go engine suite
(`npm run test:stream`) was not verified here: `-race` needs a 64-bit C compiler this machine lacks,
and module downloads were blocked; the engine is unchanged by this work.

## 4. Gate results (this machine, 2026-12-18, Node v22.22.2, Windows x64)

| Gate | Result |
| --- | --- |
| `npm run typecheck` | 0 diagnostics |
| `npm test` (with bundled FFmpeg on PATH) | 168 tests, 165 pass, 0 fail, 3 skipped (native-stream binary, torrent bridge, `MOCHI_LIVE` Torrentio) |
| `npm run build` | success |
| `node scripts/verify-studio.mjs` | 12 routes, 97 offline assets, 16 new illustrations, 3 film stream listings, 54 API paths, matching source ZIP |
| `npm audit --audit-level=moderate` | found 0 vulnerabilities |
| `npm run test:library` | 20 tests, 20 pass |

FFmpeg was provisioned from the repo's `desktop/native/win/x64/ffmpeg/bin` into `D:\Moshi\tools\ffmpeg\bin`
and put on PATH; no test was skipped or weakened. Playwright E2E results are recorded in
[verification-v4.md](../verification-v4.md) release gates.

## 5. What cannot be claimed here

- Firefox and WebKit Playwright binaries are not installed on this machine; those projects were not run.
- The Go `-race` suite (`npm run test:stream`) needs a 64-bit C compiler that is not available.
- No real iPhone/Safari device was driven; the Safari path is covered by capability logic and fixtures.
- Live provider availability changes hourly; the streaming numbers are a snapshot of one run.
