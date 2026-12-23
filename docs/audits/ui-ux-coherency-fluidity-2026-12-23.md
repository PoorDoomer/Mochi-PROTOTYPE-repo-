# Mochi UI/UX, User-Flow, Manga & Manhwa Coherency Audit

Date: 2026-12-23  
Baseline audited: `main` at `869e9c2` (Mochi 5.0.0)  
Related: [Mochi 5.5 Reader Audit](mochi-5.5-reader-audit.md)

This is a cross-surface product audit of **coherency and fluidity**: navigation, search/discovery, manga/manhwa entry flows, the manga reader, progress truth, offline trust, localization/RTL, accessibility and web reader-only consistency. It is independent of the 5.5 reader audit and adds newly found defects plus a re-verification of 5.5 P0s at HEAD.

## 1. Method and limits

- Static review of `src/features`, `src/components`, `src/core`, `src/*.css`, `server/manga*.mjs`, `server/index.mjs`, `index.html`.
- Live crawl of `/`, `/explore`, `/manga`, `/search`, `/library`, `/history`, `/statistics`, `/downloads`, `/sources`, `/workbench`, `/community`, `/appearance`, `/accounts`, `/about`, `/guide`, `/developers`, `/title/*`, `/manga/title/*`, `/manga/search/*`, `/read/*` against current source via `vite` + local API.
- Viewports: desktop 1280x800, mobile 390x844 at DPR 2.625 (touch/mobile context), plus 500px minimum in DevTools.
- Automated axe-core (WCAG 2 A/AA, 2.1 AA, best-practice) on key desktop/mobile routes and with reader settings, chapter drawer, "What's new" modal and navigation drawer open.
- Targeted interaction probes: chapter-search typing, keyboard shortcuts after button focus, `?` inside chapter search, chapter switch, progress persistence, reading-language switch, Manhwa tab/source behavior, web Hero movie CTA, Arabic UI in Guide and reader.
- Limits: no physical Android/iOS/Electron run; native video player not exercised; live third-party source results vary; axe is not a manual screen-reader audit.

> Note: the checked-in/ignored `dist/client` build was stale (built 2026-12-19, predating current source). Live checks used Vite dev server on the current source, not the stale bundle.

## 2. Verdict

| Area | Score /10 | Summary |
| --- | ---: | --- |
| Visual craft, theme tokens, shell polish | 7.5 | Warm, consistent visual language; good responsive basics; RTL shell mirrors correctly. |
| Information architecture & wayfinding | 4.0 | Top bar, drawer and mobile dock disagree; labels collide; many primary sections are drawer-only. |
| Search & discovery (incl. Manhwa) | 3.5 | Six search entry points with different rules; Manhwa is a bolt-on tab; search "manhwa" fans out to 36 sources and returns books. |
| Manga/manhwa title & entry flow | 5.0 | Raw HTML descriptions, clipped mobile title card, duplicate primary CTAs, placeholder creator, broken language handoff. |
| Manga reader engine (speed, virtualization, decode) | 8.5 | Real strengths: double-buffered paged stage, virtual strip, prefetch, decode pool. |
| Manga reader UX, controls & chapter transitions | 5.0 | Chapter-select chip unreadable; chapter switch remounts reader; keyboard shortcuts die after button focus; focus theft in chapter search. |
| Manhwa / webtoon reading mode | 6.0 | Auto layout correctly picks Webtoon LTR fit-width, but discovery, quality defaults, manhua handling and transitions lag. |
| Progress / resume / library truth | 4.0 | Finishing one chapter reports 100%; next chapter resets; re-reading lowers; completed state is never set; title CTA ignores resume. |
| Offline / download trust | 5.0 | Check-offline only covers queue tasks; direct reader saves bypass queue/check; downloads transcode to WebP regardless of "Original". |
| Localization & RTL | 3.5 | 21 of 48 feature/component files never call `translator`; all readers are English-only; Arabic shows English in RTL with bidi corruption. |
| Accessibility & keyboard | 5.0 | Many axe checks pass, but focus traps, dialog semantics, contrast, PDF text layer, touch targets and keyboard guards have gaps. |
| Web reader-only cross-surface coherence | 4.0 | Hero still sells "Movie night" whose CTA dead-ends; Appearance still exposes a video player; About/Community still speak to viewers. |
| **Overall coherent experience** | **5.4** | The reader engine feels like a strong 8.5; the product around it currently feels like a 5. |

### Top ten fixes, in order

1. Fix chapter-search focus theft (`ReaderDrawer`) and the reader keyboard guard/focus state machine.
2. Replace false per-chapter percentage progress with truthful work-level progress + per-chapter state.
3. Fix the manga title card: strip HTML server-side, no clipped inner-scroll description, correct mobile grid, no "Manga source" creator.
4. Remove the duplicate primary CTA on Details and make CTA labels outcome-accurate.
5. Make chapter switching in-place (no remount, no generic "Your manga" loader, keep fullscreen/zoom/chrome).
6. Make reading-language changes actually re-fetch; keep the Manhwa/Manga format across search links.
7. Make Hero/Appearance/Community/web copy honor reader-only web (no dead "Browse films" CTA).
8. Unify navigation active states and labels (Community/Forum, History/Reading history, Papers/Research).
9. Collapse the six search surfaces into one URL-driven Discover/Search hub with first-class Manhwa.
10. Complete localization/RTL coverage for readers, Guide, Sources, ProviderHub, LibraryTools, DailyMix and all modal/reader strings.

## 3. What is working — keep it

- **Manhwa auto mode works end-to-end:** opening Asura's *Man of the Aftermath* chapter 1 selected `ink mode-webtoon fit-width`, LTR, virtual height ~351,026px for 37 pages; 1 page rendered immediately. `src/features/MangaReader.tsx:1042-1055`.
- **Reader visuals are strong on mobile:** 390px reader screenshot shows clear title/subtitle, chapter chip, floating zoom pill and uncluttered bottom bar; page fits cleanly.
- **Double-buffered paged turns and virtual strip exist:** `PagedSpread` holds the previous spread until incoming pages settle and only shows a turn loader after 120ms (`MangaReader.tsx:429-563`). Prefetch brain, decode pool, height index and metadata batching are real.
- **Visual system is coherent on primary pages:** Home, Discover (For you), Library, Appearance, Downloads and book reader passed automated axe checks on desktop/mobile with zero violations; no horizontal overflow on any crawled route at 390px.
- **Shell basics are good:** skip link, focus scope for modals and mobile drawer, explicit aria-labels on most controls, 44px targets on many mobile buttons, RTL mirroring of header/footer/sidebar (`i18n.css`).
- **Guide copy already describes reader-only web correctly** ("Watch films and anime in the Mochi apps", "Mochi Stream: only in the apps"); the problem is the rest of the web surfaces did not follow that decision.

## 4. P0 — defects that break trust, focus or a primary journey

### P0-1. Chapter search loses focus on every keystroke

**Live evidence (390/1280):** open chapter list, focus "Search chapters…", enter one character (`input` event). Result: input value `"c"`, active element becomes `"Close Chapter list"`, `shortcuts:false`. Typing a second character goes nowhere; Enter activates Close.

**Root cause:** `ReaderDrawer` focuses its close button in a `useEffect` keyed on `[onClose]` (`src/components/ReaderDrawer.tsx:24-34`). `MangaReader` passes inline closures for `onClose` (`src/features/MangaReader.tsx:3150-3157`), so every local state update (every `setChapterFilter`) changes identity, re-runs the effect and steals focus. The same pattern exists for the comments drawer.

**Impact:** high — the reader's chapter search is effectively unusable on keyboard and awkward with a mouse; screen-reader focus jumps per character.

**Fix:** hold `onClose` in a ref and depend on mount once; use `useFocusScope(panel, true, onClose)` for trap/restore; keep focus on the input while typing. Add a Playwright test that fills `"chapter "` and asserts the input remains focused.

### P0-2. Progress percentages are fiction for manga/manhwa

**Live evidence:** reading *The Last Delivery* chapter 1/2 (3 pages) saved progress `33 → 67 → 100` at page 3/3 with `shelf:"In progress"`. The series has a second chapter unread. Advancing to chapter 2 resets progress to ~3%, and re-reading an earlier page lowers it again.

**Root cause:** `MangaReader` writes `progress = lastVisible / pages.length * media.total` on every page (`src/features/MangaReader.tsx:1308-1324`). Every external manga and the built-in original use `total: 100, unit: "%"` (`server/manga-world.mjs:548-549`, `server/manga.mjs:91-92`, `src/core/originals.ts`). That value is chapter-local, not work-level. The library/home cards render it as the work's percent (`src/components/ui.tsx:246-252`) with no chapter denominator. No path sets `shelf: "Completed"`, and "Unread first" sorts by `progress > 0`.

**Impact:** high — library bars and home "Continue" lie at every chapter end; Completed shelf/statistics cannot represent manga; sorting and "unread" are unreliable.

**Fix:** separate `workProgress` from `chapterFraction`. Persist per-chapter read state / last-page index; compute work progress from chapters completed plus current chapter fraction (clamped, max-preserving); mark `Completed` only after the last chapter's last page; migrate or ignore old chapter-percent values. Define a new unit (`chapters`) or display finished pages/chapter count instead of `%`.

### P0-3. Title page shows raw HTML, clips the synopsis, and breaks on mobile

**Live evidence (Asura *Man of the Aftermath*):**
- The description visibly begins `<p>Fifteen years ago, the appearance of the "Tower"…` and ends with `…</p>` tags rendered as literal text.
- Desktop: description is a 120px-high inner scroll box (`scrollHeight 627px`, `clientHeight 120px`); mobile 390: description is **209px wide** beside a 100px cover column and still a 120px scroll region with 627px of hidden text.
- Mobile screenshot (`390x844`): eyebrow wraps over two lines, title wraps, synopsis clipped after five lines, CTAs stack in the narrow right column while the cover column stretches to 436px height, leaving large empty space.
- Creator renders as `"Manga source"` on cards, Details and title page.
- axe: `scrollable-region-focusable` (serious) on `p.description`.

**Root cause:**
- Server adapter stores raw provider HTML: `server/manga-expanded.mjs:347-359` passes `m.description` straight into `media()`, and `media()` defaults creator to `"Manga source"` (`server/manga-expanded.mjs:34-49`). `MangaTitle` renders `{media.description}` directly (`src/features/Manga.tsx:694-700`). Asura search rows carry `description: ""` but details carries HTML, so Details (opened from search) shows none while the title page shows tags.
- `.manga-title .description` is forced to `max-height: 7.5em; overflow: auto` (`src/journeys.css:180-185`).
- The mobile rule only narrows the two-column grid to `100px 1fr` (`src/styles.css:3770-3785`); the description stays in the second column child, so `grid-column: 1/-1` on the `<p>` has no effect because its parent is the grid item.

**Fix:** strip/sanitize provider HTML to plain text at the server boundary for every adapter and defensively strip tags in the client; remove inner-scroll synopsis (render full, optionally "Show more"); at `<=640px` make `.manga-title` single-column (cover + info stacked, or small cover + wrapping info column with full-width copy); treat `"Manga source"` as empty and hide the creator row; add 360/390 visual tests asserting no raw tags and `scrollHeight <= clientHeight`.

### P0-4. Details shows two primary CTAs with conflicting labels

**Live evidence:** Details for *Man of the Aftermath* renders two bright pink primary buttons side by side: **"Read / open edition"** and **"Continue"**. Clicking the first goes to `/manga/title/asura/man-of-the-aftermath-6e0e08db` (chapter list) — the same outcome as "Continue". For metadata-only manga, Details' own label still says "Read / open edition" while `EntryActions` says "Find editions"; both route to the edition finder. Other details include literal `"Unknown year"`, `"Rating source: …"` and hardcoded CTA copy.

**Root cause:** `Details.tsx:165-189` renders its own primary `.button.primary`, then `EntryActions` renders a second `.button.primary` "Continue"/"Find editions" (`src/components/EntryActions.tsx:133-142`). Labels are hardcoded branches, not outcome-driven `t()` keys.

**Fix:** keep one primary action on Details, derived from `resumePath`/availability: "Read now"/"Resume chapter N" (or "View chapters") for readable manga, "Find readable editions" for metadata-only titles, "Watch in Mochi apps" for remote video on web. Make `EntryActions` secondary-only or remove `Continue`. Localize all branches; hide placeholder year/creator.

### P0-5. Chapter switching still remounts the reader, flashes a generic loader and loses state

**Live evidence (desktop, built-in 3-page chapter):** clicking "Next chapter" pushed `/read/manga/mochi/delivery/train`; a `MutationObserver` recorded `.manga-reader-loading` showing **"♡ Your manga / Preparing this chapter's pages…"** before the new chapter appeared. The new reader instance restarted with default chrome/zoom, and `rememberLayout` reset to `true`.

**Root cause:** `MangaReader` is keyed by `app.path` (`src/main.tsx:238-246`) and every chapter change calls `app.navigate(chapterPath(...))` (`src/features/MangaReader.tsx:1468-1474`), which changes `navigationKey`, remounts `Suspense`/`ErrorBoundary`/reader, clears `media` (hence generic "Your manga"), and triggers the full `<MediaLoadingScreen>` (`MangaReader.tsx:2646-2653`). `loading` is set true and pages cleared in the load effect (`MangaReader.tsx:1064-1076`); the previous chapter is not held.

**Impact:** high — the exact "click → flash → reset" symptom users report; fullscreen, zoom, guided mode, chrome, scroll anchor and prefetched frames are all lost per chapter; browser Back walks chapters.

**Fix:** key by `source + id`, pass `chapter` as a prop and swap chapter state in place; keep previous pages mounted until first incoming page decodes (or reuse PagedSpread's double buffer across chapters); remove the inset card loader / use full-bleed theme-matched surface after 120ms with real title/artwork; stabilize fullscreen/chrome/zoom across chapter changes; keep chapter changes `replaceState` unless explicit history entry is desired.

### P0-6. Keyboard shortcuts die after clicking any control, and `?` hijacks inputs

**Live evidence:**
- Focus `Fullscreen reader` button, dispatch `f`: `defaultPrevented:false`, `.chrome-hidden` stays false. Nothing happens.
- Press `Escape` (or click any header/footer control): focus is moved to/left on the Reader settings button; subsequent Arrow/Space/F/M/S/B/N/P shortcuts are ignored because the target is a `<button>`.
- Focus `.chapter-search` and dispatch `?`: event is `preventDefault()`-ed (the `?` cannot be typed), the shortcut sheet opens over the open chapter drawer, and focus jumps to "Close Chapter list".

**Root cause:** `MangaReader`'s global `keydown` handles `?` and `Escape` before its input guard and then returns for any `input,select,textarea,button` target (`MangaReader.tsx:1608-1633`). Escape always focuses `[aria-label="Reader settings"]` (`1615-1623`). The shortcut sheet has no focus trap/initial focus; `ReaderDrawer`'s refocus bug compounds it.

**Fix:** run the text-input/contenteditable guard before shortcut dispatch (`?` should toggle shortcuts only when no editable has focus); do **not** exclude plain buttons from reader navigation keys (only skip if the key is activation for that control, or handle keys on the reader root and move focus to it); keep Escape origin-aware (close overlay/drawer/sheet → exit clean mode → restore focus to the invoking control). Add tests clicking every chrome button then pressing ArrowRight/F/Space.

### P0-7. Reader-only web still advertises and routes to native-only video

**Live evidence (web, 1280 & 390):**
- Home Hero retains the **"Movie night" / "Browse films"** slide on web; clicking it navigates to `/explore?kind=movie`, which is immediately normalized to `/explore` and shows the "For you" DailyMix. No films are shown and no explanation is given.
- `/appearance` still renders "Your favorite player" with "Browser controls / mpv / vlc" although web cannot watch remote video; intro copy says "read and watch".
- About says Mochi is a reader "for manga, books, research and films"; Community still renders Anime/Movies categories and "readers and viewers"; Home "Sources & addons" counts native-only video addons on web.
- Direct `/title/imdb:tt5311514` correctly shows the "This page lives in the Mochi apps" notice (without an `<h1>`, since Shell suppresses headings for `/title` groups).

**Root cause:** `Hero.tsx:38-47,53-55` keeps stories with `media:null` on web (`!story.media` bypasses the video filter), and its click falls back to `/explore?kind=movie` (`Hero.tsx:134-141`); Discover's `blockedKind` effect resets the filters and URL (`Discover.tsx:59-84`). Appearance/Community/About copy was not gated by `canWatchVideo()`.

**Fix:** on web, drop the Movie slide or replace it with a clear "Watch in Mochi apps" story that opens `/guide?q=watch` (never a dead route); hide native-only player settings and mark native-only addons; align About/Community/Home copy with the reader-only promise; give notices an h1/heading.

### P0-8. Changing "Reading language" does not refresh MangaDex results, then strands title pages

**Live evidence:** on `/manga?source=mangadex` switch "Reading language" from English to Arabic. UI updates to `العربية · Arabic`, hint shows "Chapters prefer العربية · Arabic", `mochi.manga.browseLanguage` becomes `"ar"`, **no `/api/manga` search request is issued**, and the 24 results remain the English listing (`Na Honjaman Level-Up`, `Kage no Jitsuryokusha…`).

**Root cause:** `MangaBrowser`'s language `onChange` only calls `run()` when the current source is incompatible and it force-switches to MangaDex (`src/features/Manga.tsx:313-333`). For an already-selected MangaDex (or any compatible source) it only updates local state/localStorage. Reading language is also not in the URL. The saved global preferred language then makes `MangaTitle` initialize chapter language from `preferredLanguage()` (`Manga.tsx:472`), so a title can open with "0 chapters" in Arabic even though the browse list was English.

**Fix:** always re-run the current query with the new language and put `lang` in the URL (`/manga?source=&lang=&q=`); do not overwrite the global preferred chapter language from the browse filter without an explicit choice; when a title has no chapters in the chosen language, auto-fallback to a language that has chapters and show a clear notice with the original request.

## 5. P1 — high-impact coherency and fluidity gaps

### P1-1. Three navigations, three truths, two names for almost everything

Live crawl (1280 desktop for sidebar/top; 390 mobile for dock). `aria-current="page"` state:

| Route | Drawer (desktop + mobile) | Top bar | Mobile dock | Notes |
| --- | --- | --- | --- | --- |
| `/` | Home | Home | Home | consistent |
| `/explore` | Discover | Discover | Discover | consistent |
| `/manga` | **Read manga** | **Discover** | **Discover** | two destinations active at once; dock has no Manga item |
| `/search` | none | **Discover** | **Search** | three different active states; Search is not in drawer nav |
| `/library` | My library | My library | Library | label differs in dock |
| `/history` | History | none | none | invisible on mobile/desktop top bar |
| `/statistics` | **Reading history** | none | none | collides with History |
| `/downloads` | Offline downloads | none | none | drawer/profile only |
| `/sources` | Sources & addons | none | none | drawer/profile only |
| `/workbench` | Library tools | none | none | drawer only; overlaps Sources |
| `/community` | Community | Community | **Forum** | top/sidebar agree; dock differs |
| `/appearance` | active class but no `aria-current` | none | none | footer item lacks state for AT |
| `/title/*` | none | none | none | Details is a root-level view with no section |

**Terminology collisions found live / in source:**
- Community vs **Forum** (mobile dock, Shell `links` array `Shell.tsx:274-280`, legacy guidance).
- History vs **Recently opened** (profile menu) vs **Reading history** (drawer label for `/statistics`, page h1, section h2) vs **Reading stats** (profile menu) vs "Your story, over time." (route title).
- **Papers** (Home format rail) vs **Research** (`kindLabels.paper`, Discover/Search tabs, stamps).
- **Offline downloads** vs "Downloads" vs "Your travel bag"; **Sources & addons** vs "Library tools" vs "Library tools & source health".
- Reader modes: quick toggle **Pages / Long strip** vs settings **One page at a time / Continuous scroll · spaced / Webtoon · seamless long strip** vs Guide "Webtoon / manhwa".
- Drawer uses the same `Blocks` icon for Library tools and Sources & addons; drawer shows "Find manga" and "Books/Movies" jumps duplicating the top destinations; profile menu repeats Account, History, Statistics, Sources, Appearance, Downloads.

**Root causes:** drawer builds `nav` (`src/components/Shell.tsx:256-267`), top bar filters a different list to four items (`465-474`), dock uses a third `links` list (`274-280`), active section is computed as `route.group === "/manga" ? "/explore" : route.group` (`281`) only for dock, while top adds `/search`/`/manga` to Discover (`470-473`). Sidebar footer items use CSS class only, no `aria-current` (`398-420`). `routes.ts` maps `/statistics` to "Reading history".

**Fix:** one `navSection(path)` + one destination registry (label, icon, section, placement per breakpoint) consumed by drawer/top/dock/profile; decide whether Manga is a peer destination or a Discover tab and apply everywhere; rename `/statistics` to "Reading stats" and keep "History" for `/history`; use "Community" everywhere; "Papers" everywhere (or Research everywhere); add `aria-current` to footer items.

### P1-2. Six search surfaces with six interaction models; Manhwa is still a bolt-on

| Surface | Entry | Trigger | Scope | Format/Manhwa | State |
| --- | --- | --- | --- | --- | --- |
| Header global search | every page except `/search` | **auto-navigates after 350ms pause** | all sources (fan-out) | none; `manhwa` is a text query | query in URL; disappears once on `/search` (replaced by Jump button) |
| Discover `/explore` | Discover tab / home format | **auto after 350ms** + submit | one catalog/source | `format=manhwa` only here; builtin = Asura | `kind/q/source/format` in URL via `useUrlState`; invalid values not normalized |
| Manga browser `/manga` | sidebar Read manga / Home Manga / `/manga/source/:id` | **auto after 350ms**, button = current source, primary = all manga sources | current source | **none**; no manhwa/manhua filter | `source/q` in URL (replace); language in localStorage only |
| Federated `/search` | header, Jump palette, "Search all manga sources", DailyMix | submit / filter change | all + local | **no manhwa format**; only `kind=manga` tab | `q/kind/author/genre/lang/decade/avail/sort`; huge all-format genre list |
| Edition finder `/manga/search/:title` | metadata-only manga resume | title-specific fan-out | all manga sources | exact title matching | third search implementation |
| DailyMix search | Discover For you | submit only | all | none | **hardcoded English**, different placeholder |

**Live search-for-Manhwa test (`/search?q=manhwa`):** 36 sources fan out (network showed `/api/manga?...` for ~27 manga sources plus books, papers and generic `/api/search?kind=manga`), 2 sources returned 400 (`mangastarz`, `mangalek`), and results were dominated by books *about* manhwa (`Manhwa`, `Beyond The Manhwa`, `Manhwa Mania`, Open Library) plus isolated MangaDex/Arab Toons matches. Screenshot shows 123+ titles, "Searching…", no "Browse Manhwa" intent, no Manhwa chip, and a filter panel whose genre select contains TV/film genres (Reality-TV, Game-Show, Film-Noir) under "Filters apply to every format".

**Other confirmed Manhwa/discovery defects:**
- Discover's Manhwa tab builtin source is hardcoded `asura` regardless of UI language (`Discover.tsx:119-120,129-130`); MangaDex language param is only added for MangaDex (`205-207`). Arabic/French users get English Asura.
- Discover "Search all manga sources" drops `format`, `source` and filters (`Discover.tsx:480-485`); Discover offline branch does not apply the Manhwa filter (`179-190`).
- `/explore?kind=manhwa` silently renders **Books**, placeholder "Search books by title…", with the URL left as `kind=manhwa` (invalid params not normalized).
- `/manga` auto-runs for `mangafreak` on first load and rewrites URL to `?source=mangafreak`; typing auto-searches current source, Enter/primary jumps to all sources — three different meanings of "Search MangaFreak"/"Search all manga sources" on one form (`Manga.tsx:230-287`).
- DailyMix cards for manga with `mangaSource` bypass Details and go straight to chapters (`DailyMix.tsx:264-271`), while Discover's MediaCard always opens Details; DailyMix "More like this/Not for me" are English-only.
- Source ordering and language filter only affect the chip list; MangaDex language bug P0-8; exact title matching page is a separate UI.

**Fix:** implement the 5.5 target: one URL-driven `/explore` hub (`type`, `format=manhwa|manhua|webtoon|manga`, `q`, `source`, `lang`, `genre`, `sort`), merge `/search` and `/manga/search` as modes/redirects, keep Discover/Manga legacy URLs as normalized aliases; one shared search bar with scope toggle; header search becomes a submit-only combobox with intent suggestions ("Browse Manhwa", "Browse Manga", local results); Manhwa as peer chip/primary filter; language grouped sources and URL-backed language; consistent card behavior.

### P1-3. Search/filter transitions replace content with a mascot loader (flicker)

**Code path:** `Discover.choose()` clears `items`, sets `complete=false`; `run()` sets loading and renders `<Loading label="…">` in place of the grid (`Discover.tsx:342-361,167-176,514-560`). `MangaBrowser.run()` clears `items` and renders full `<Loading>` (`Manga.tsx:154-156,386-388`). `MangaTitle` clears `chapters` on language change and shows default `<Loading />` (`Manga.tsx:517-537,872`). `FederatedSearch` kind switches often clear rows.

**Impact:** every tab/source/language switch is a flash of mascot + skeleton cards, losing scroll/context and making the app feel slower than the reader engine. It also prevents comparing filters.

**Fix:** stale-while-revalidate: keep previous grid with `aria-busy`, show inline progress/counter, only skeleton on true empty state; per-source progressive chips and cancel partial results; preserve scroll position; use localized loading copy (`Loading.tsx` default is English-only).

### P1-4. Reader chrome ergonomics, chapter navigation and settings state

**Measured live:**
- Desktop 1280 header chapter `<select>` is **46px wide** ("Ch…"; in Arabic "…ls"). CSS allows flex shrink to zero content (`src/reader.css:174-184`: `flex: 0 1 auto; min-width: 0; max-width: 190px`), and the header has too many competing items.
- Header/footer icon buttons are **42x42**; quick layout toggles are **78x32 / 101x32**; zoom out/in **38x38**; zoom reset **50x16**; page slider **160x22** — below 44px targets (mobile screenshot confirmed).
- At 390, "Pages / Long strip" quick toggles are hidden (good), but the chapter select takes row 2 of a 101px header; footer is 58px and readable.
- Header select lists raw API order (Asura chapter 1..8 ascending) while the chapter drawer defaults to "Latest first" (8..1) and ignores `chapterOrder`; no volume/season grouping, read markers, or downloaded markers in the select; drawer has no read-state badges beyond "Now reading".
- "Long strip" quick button maps to `webtoon` mode; settings labels the same mode "Webtoon · seamless long strip"; "vertical" is only reachable in settings or cycling `M`; manhua (`format === "manhua"`) is not handled by auto-layout and falls back to paged RTL (`MangaReader.tsx:1048-1054`).
- "Remember layout for this title" can be unchecked, removing the per-title profile, but `rememberLayout` initializes `true` on every mount (`MangaReader.tsx:588,1016-1038`) so the opt-out is forgotten after leaving reader (especially after remount-by-chapter P0-5).
- Reader settings sheet is an `<aside>` without dialog role, focus trap or modal history (`MangaReader.tsx:2216-2220`); shortcut sheet likewise; `ReaderDrawer` uses `<aside role="dialog">` (axe: `aria-allowed-role`, minor).
- In Arabic UI the footer numeric label renders **"3 / Page 1"** (bidi reorder of "Page 1 / 3") and all controls remain English.

**Fix:** give the select `flex: 0 0 auto; min-width: 160px; max-width: 240px` or collapse it into a title/chapter sheet on narrow headers; use 44px hit areas for all reader controls; drive both select and drawer from one filtered/ordered chapter list with read/download indicators and volume groups; add explicit `Long strip` / `Webtoon` / `Vertical` naming policy; persist `rememberLayout`; set `dir="ltr"`/`<bdi>` on numeric progress strings.

### P1-5. Localization and RTL are shell-deep only

**Coverage:** 21 of 48 files in `src/features` + `src/components` never call `translator()`. The list includes every reader surface (`MangaReader.tsx`, `Reader.tsx`, `EpubBook.tsx`, `PdfBook.tsx`, `ComicReader.tsx`, `ReaderDrawer.tsx`, `MediaLoadingScreen.tsx`, `ZoomSurface.tsx`, `GuidedPanelStage.tsx`, `DecodedPageOverlay.tsx`), plus `Guide.tsx`, `Sources.tsx`, `ProviderHub.tsx`, `LibraryTools.tsx`, `DailyMix.tsx`, `WorkspaceTools.tsx`, `Annotations.tsx`, `BookTools.tsx` and all video/player option components. Files that import `translator` still contain hardcoded strings: `Details.tsx` CTAs/Unknown year, `Store.tsx` toasts/errors, `ui.tsx` "Close dialog"/missing cover labels, `EntryActions.tsx` aria labels and "Clear", `Downloads.tsx` status lines, `Statistics.tsx` " min"/"today", `History.tsx` toasts, `MediaLoadingScreen.tsx` "Cancel", `Loading.tsx` default label.

**Live evidence (interface language = Arabic, `html dir=rtl`):**
- `/guide`: shell/nav/footer translate to Arabic RTL, but every card remains English. Punctuation is reordered by bidi (`.Settle in. We'll show you around`, `.Your guide to a cozy, personal and open media home`) because English paragraphs inherit `dir=rtl`.
- Reader: title/subtitle/chips/footer are English inside a mirrored RTL layout; select collapses to "…ls"; footer reads "3 / Page 1"; quick buttons/zoom mirrored. Page artwork itself is unaffected (good).
- `/library`: localized shell, but embedded `LibraryTools` (collection/tag/saved search/bulk edit) is entirely English.
- `/explore` For you: `DailyMix` (search, mood labels, More like this, Not for me) is English-only.
- `/sources`, `/workbench`, `/guide`, `/developers` heading shell translates, body stays English; `/community` has mixed raw placeholders ("Spoilers ahead", "Conversation example").

**Fix:** define a lint/test for user-visible strings and complete translation tables for en/fr/es/ar/ru; add `lang`/`dir="auto"` to user/provider content and `dir="ltr"`/`<bdi>` to numeric status chips; translate reader surfaces first (they are the product on web); add Arabic 390px visual snapshots for shell, title, reader, Guide, LibraryTools.

### P1-6. Accessibility gaps beyond normal axe sweeps

Automated axe results were mostly clean (strength), but targeted review found:
- `p.description` on title page is an unfocusable scroll region (`scrollable-region-focusable`, serious).
- `/search?q=manhwa` desktop: 3 color-contrast failures (4.43:1 and 3.82:1 on edition metadata/tags) and invalid heading order (`h3` after `h1` without `h2`).
- Reader chapter drawer: `<aside role="dialog">` is not an allowed role (`aria-allowed-role`), focus is not trapped, background not inert; focus restore absent.
- Reader settings sheet and shortcut sheet have no dialog semantics/focus management; `?` opens sheet while focus remains elsewhere; Escape moves focus to settings button.
- `Modal` renders `<header class="modal-head">` outside a sectioning ancestor, creating a second `banner` landmark; axe on "What's new" modal reports duplicate/non-unique banner. Close label is untranslated.
- PDF selectable text layer is `aria-hidden="true"` (`src/features/PdfBook.tsx:319`), so PDF text is unreachable to assistive tech.
- Video notice route (`/title/imdb:...`) has no `h1`; `Shell.tsx:749-750` suppresses station heading for all `/title` groups.
- Touch targets in reader below 44px (P1-4).
- Many text alternatives are English-only even in translated UI (`aria-label={"Open " + title}`, "View chapters: ...", "Select chapter ...", "Jump to page N", `aria-label="Download ..."`).
- Positive: Home, Library, Appearance, Downloads, `/manga`, `/read/gutenberg:11`, `/read/manga/mochi/...` (closed states) and reader settings opened passed axe desktop/mobile with zero violations.

### P1-7. Image fidelity, quality defaults and offline trust (5.5 P0-C/F still open)

Confirmed unchanged at HEAD:
- Default reader quality remains `"saver"` (`MangaReader.tsx:120-124,150`), which requests MangaDex `data-saver` assets upstream (`server/manga.mjs:374-375`); settings offer only "Data saver" and "Original quality".
- Client requests cap DPR at 2, cap width at 1400 (saveData 560, constrained 800), snap to 80px steps (`src/core/reader-performance.ts:114-122`); server caps transform at 1600px and snaps to 80 (`server/manga.mjs:599,770-773`). Live request at 1280/DPR1 read width 900 requested `w=880`.
- Server auto-negotiates AVIF whenever the browser Accept header allows it, including when no width is requested; `transformQualityForContent` uses AVIF `{quality:50/62, effort:1}` and WebP `{quality:80/90, effort:2}` (`server/manga.mjs:1354-1358`). "Original quality" never sends a raw/original format, so it is still transcoded (unless larger than original); grayscale heuristic can strip color from low-chroma pages (`server/manga.mjs:~1400-1440`).
- Downloads fetch pages via `pageProxy(p.url, source, { bypassCache: true })` with no width/quality/format, so downloads are auto-WebP, not original (`src/providers/manga.ts` `downloadChapter`).
- Reader "Download chapter" calls `downloadChapter` directly, aborts on unmount and never enters the download queue (`MangaReader.tsx:1904-1928`). Downloads "Check offline files" only checks queue tasks with status `complete` (`src/features/Downloads.tsx:44-63`), so direct saves are invisible to the check. "Check offline files" is hidden when no completed queue tasks exist (`Downloads.tsx:115`).
- PDF path untouched from 5.5 audit (double buffering blob→arraybuffer, text layer hidden, density cap 2x).

**Fix:** same as 5.5 P0-C/P0-F; additionally make the offline check iterate both queue tasks and `savedChapters()` inventory and show one "Offline readiness" status.

### P1-8. Resume truth: title page ignores unsaved reading, sync fields unused

**Live evidence:** history for *Man of the Aftermath* held reader pointer chapter 1 page 2 (patched from page 0), yet `/manga/title/asura/...` primary button still reads **"Read chapter 1"**, not "Resume". The `Resume chapter N` label only appears when the title is saved in `app.entries`.

**Root cause:** `const last = app.entries.find(...).reader` (`src/features/Manga.tsx:640-645`) ignores `app.history`, unlike `Store.resume` which falls back to `visitEntry(visit)` (`src/core/Store.tsx:490-493`). `MangaReader` initializes page only from localStorage `readPosition(source, chapter)` (`MangaReader.tsx:620,1110,1143`); synced `entry.reader.page` is never read; the comic anchor is saved but never resolved (`MangaReader.tsx` only imports `createComicAnchor`, `saveAnchor`). Home shows only "Recently opened" without chapter/page details for unsaved visits, and hides unsaved visits entirely once any saved title is in progress (`src/features/Home.tsx:120-129,206-222`).

**Fix:** derive resume from `entry ?? visitEntry(historyVisit)` on the title page, label "Resume chapter N · page M" when in progress; resolve synced page/anchor on reader boot with local fallback; surface chapter/page captions on Home/History cards.

### P1-9. Secondary coherence gaps (surfaces that contradict the reader-only promise)

- Appearance still offers native-only player selection and "read and watch" copy; language picker duplicated in shell globe and Appearance (acceptable as convenience, but both should stay in sync and share labels).
- Community categories include Anime/Movies/Series on web; thread creation type picker likely includes them too; "viewers" language remains.
- `/sources` and `/workbench` overlap heavily: both install manga addons/OPDS/research; `/sources` says "Connect a new source" while drawer calls `/workbench` "Library tools"; Workbench still exposes installable manga addon controls. Need one information architecture for addons/catalogs/tools.
- `/downloads` status strings (`queued/running/failed`), queue count/check messages and storage notices are mostly raw English; page copy says "Downloads resume when Mochi is open and online" which is accurate for web only; needs explicit Android/iOS background limitation.
- Statistics: "Completed works" counts only `shelf === "Completed"` (manga never reaches it due P0-2); session log "Continue" is disabled for unsaved titles (`Statistics.tsx:143-153`); today/day buckets use UTC `toISOString` while weekday labels use local date; "min"/"today" untranslated.
- Reader "Download chapter" success says chapter saved, but library `offline` flag only updates for saved media; unsaved chapters won't show in title's saved set after reload unless matching inventory logic works; "Check offline" ignores them (P1-7).
- Details fallback "Back to discover" is hardcoded English; "Unknown year", rating source titles, "Open source ↗", "Discuss this media" mixture of localized/hardcoded; `MangaTitle` `aria-label="View chapters: ..."` raw English.
- Header search shortcut shows `⌘ K` on Windows/Android (`Shell.tsx:111`) while title and jump button use `Ctrl K`; command palette promises "A title, a shelf, or a page…" but only searches saved entry titles and drawer labels (not shelves/pages/history), and Enter always searches all sources.
- "What's new" modal is stale V4.0 content (see P2-1).

## 6. P2 — polish and microcopy

1. **Stale "What's new" modal:** clicking the bell on `v5.0.0` shows `VERSION 4.0 / Your media has a new home ✿ / Read The Last Delivery…` (`src/components/Shell.tsx:928-939`). Show release notes for current version or load from update metadata; remove leftover 4.0 copy.
2. **Raw placeholder creator "Manga source"** leaks into MediaCard, Details, Dossier/title for Asura/search items because `server/manga-expanded.mjs:47` falls back to `"Manga source"`. Treat as absent/unknown and hide the row or use source name.
3. **Missing heading on notice routes:** `/title/imdb:...` video notice and missing-edition notice render h2 only because `Shell.tsx` skips heading for `/title` group; should expose one h1.
4. **Raw provider HTML elsewhere:** ensure descriptions from all providers (Details, manga title, book/paper results) are stripped once at ingestion; search result descriptions/tags with HTML entities should be normalized.
5. **Pocket dock labels:** "Forum" → "Community"; dock Library label vs sidebar My library; consider adding Manga/Search consistency.
6. **Search filter clutter:** global genre select includes film/TV genres when "All formats" selected; group by format or hide inapplicable genres; search results heading order and contrast.
7. **`?` and `Escape` shortcut docs:** shortcut sheet lists `?` and F/S/M/N/P/B but not that inputs must be unfocused; fix handler then keep docs; include Space/Shift+wheel/Home/End maybe.
8. **Home "Customize home"** is hardcoded English (`Home.tsx:287`) while other rail copy is localized.
9. **Hero slide labels/titles** ("Movie night", "Open cinema", "Short films", story titles) are not translated (`Hero.tsx:19-47,120`), visible in Arabic as English.
10. **Sidebar version / app version** displayed as v5.0 in drawer but `What's new` V4.0; keep one source `package.json` version and update docs.
11. **`KawaiiIntro`** is now Android-native only (`KawaiiIntro.tsx` checks platform), so the 5.5 note about web cold-start pink intro is stale for web; still fixed light-pink for dark Android theme and 1.5-1.95s hold — theme it and hold only to first paint.
12. **`theme-color`** is hardcoded `#fffaf6` (`index.html:6`), never updated for midnight/other themes; add inline early theme + dynamic meta theme-color/status bar.
13. **`viewport-fit=cover`** absent (`index.html:5`) and safe-area aliases missing; native Android fullscreen and notch handling still open (5.5 P0-A).

## 7. Re-verification of the 5.5 reader audit at HEAD (2026-12-23)

| 5.5 P0 | Status at `869e9c2` | Evidence |
| --- | --- | --- |
| P0-A Android immersive fullscreen | **Still open** | No `MochiImmersive`/`SystemBars` use in `android/` or `src/`; readers still call HTML `requestFullscreen()` only (`MangaReader.tsx:1598-1600`, `Reader.tsx:1404-1405`); `index.html` viewport lacks `viewport-fit=cover`. |
| P0-B Flash/remount chapter switch | **Partially improved, core open** | `PagedSpread` double buffer + 120ms loader exist; but chapter switch still remounts via `app.path` key and shows generic "Your manga" loader (P0-5). `KawaiiIntro` now Android-only. |
| P0-C Image quality / Original | **Still open** | Saver default, DPR cap 2, width cap 1400, 80px steps, AVIF q50 effort 1 auto-transcode, `TRANSFORM_MAX_WIDTH=1600`, Original not raw, downloads WebP (P1-7). |
| P0-D Manga/Manhwa discovery | **Still open** | Six search surfaces, no Manhwa in `/search`, builtin Manhwa=Asura fixed, format dropped on search-all, invalid `kind=manhwa` shows Books (P1-2). |
| P0-E Resume/sync fidelity | **Still open** | Title resume ignores history (live "Read chapter 1" with history page 2); reader does not resolve synced page/anchor (P1-8). |
| P0-F Offline readiness / PDF | **Still open** | Direct reader save bypasses queue/check; check only complete queue tasks; PDF path unchanged in code review (P1-7). |
| P0-G iOS 15 vs reader APIs | **Still open** | `AbortSignal.any` / `AbortSignal.timeout` used directly in `Reader.tsx:648-650`, `SyncService.tsx:43-45`, `torrentioTransport.ts:27-28`, `src/providers/index.ts:401-402`; iOS deployment target remains 15.0. |

5.5 P1 items that are visibly still open: false progress/completion (P0-2 here), format parity (book reader has no tap/swipe paging; PDF controls reset; CBZ unvirtualized/RTL; manhua layout), reader English-only/RTL (P1-5), focus/dialog gaps (P0-6/P1-6), large-series navigation/chapter select (P1-4), TTS without voice/rate/auto-advance, Android polish, ratings/completion loop, source-health recovery, 42px/38px reader targets, previews ignoring brightness, decode LRU/analysis-map bounds.

## 8. Recommended sequencing

### Phase A — stop-the-bleed hotfixes (S/M, low risk, huge perceived gain)

1. ReaderDrawer: stable `onClose` via ref, focus trap/restore, no refocus on parent re-render (P0-1).
2. MangaReader keyboard: input guard before `?`, allow shortcuts when a button has focus, Escape/overlay state machine, focus restore (P0-6).
3. Correct progress model + Completed/per-chapter state (P0-2) with migration guard.
4. Server strip/sanitize descriptions + creator fallback; fix `.manga-title` mobile grid, remove inner scroll; add 360/390 tests (P0-3).
5. Details: single primary CTA, outcome-based localized labels; remove placeholder year/creator (P0-4).
6. Hide Movie slide / gate Appearance player and Community film categories on web; replace with app notice (P0-7).
7. MangaBrowser language change always refetches and writes `lang` to URL; title auto-fallback (P0-8).
8. Chapter select min-width fix, 44px hit areas, `dir=ltr` numeric labels (P1-4).
9. Update "What's new" modal and version/theme-color speed-ups (P2-1, P2-12).

### Phase B — IA + discovery unification (M/L)

- One navigation registry + `navSection`; fix labels and `aria-current` (P1-1).
- Unified `/explore` hub with `type`/`format`/URL state, Manhwa/Manhua/Webtoon first-class; merge `/search`, `/manga/search`, `/manga` aliases; header search submit-only combobox with intents; keep results during fetches (P1-2, P1-3).
- Collapse `/sources` + `/workbench` addon installation into one catalog & tools page (P1-9).
- Title resume from history, Home/History card captions, sync page/anchor consumption (P1-8).

### Phase C — reader 5.5 program (M/L)

- In-place chapter switching with held previous spread, no remount, fullscreen/zoom/chrome retention, theme-matched boot surface (P0-5; 5.5 P0-B).
- Auto/High/Original/Data-saver quality model, DPR up to 3, physical-pixel width, raw Original, quality params, zoom hi-res fetch, downloads original (P1-7; 5.5 P0-C), re-budget prefetch.
- Unified offline pipeline: reader save enqueued, persistent jobs, offline check covers inventory, PDF worker warm/single-copy, later-batch offline visibility (P1-7; 5.5 P0-F).
- Native Android immersive plugin, edge-to-edge, back state machine, wake lock; iOS target/polyfill decision (5.5 P0-A/G).

### Phase D — localization + accessibility hardening

- Translate all reader surfaces first, then Guide/Sources/ProviderHub/LibraryTools/DailyMix/modals/toasts; bidi isolation and Arabic unit tests (P1-5).
- Focus traps/dialog roles for settings/shortcuts/drawers; Modal header; PDF text layer removal of aria-hidden or accessible mirror; contrast/heading fixes on search; h1 on notices; touch targets (P1-6).

## 9. Acceptance checks to add

- **Playwright reader focus:** type `"chapter 12"` into chapter search and assert value + focus remain; open shortcuts with `?` only outside inputs; click each chrome button then Arrow/F/Space works; Escape sequence closes overlay → exits clean → restores focus.
- **Chapter switch:** Next/Previous/select/auto-advance on slow network keep previous spread visible, no `.manga-reader-loading` with generic title, fullscreen/zoom/chrome preserved, CLS ≤ 0.02.
- **Progress:** chapter 1 end must not mark work complete when later chapters exist; progress monotonic max unless explicitly reset; Completed set only at final page/chapter; re-read earlier page does not lower; Library/Home/Statistics agree.
- **Title mobile & content:** at 360/390 no raw `<p>`/HTML tags in description, description not an inner scroll region, creator never `"Manga source"`, no horizontal overflow; screenshot snapshot.
- **Details:** exactly one `.button.primary`; CTA label matches destination for readable manga / metadata-only / book / video; localized in fr/ar.
- **Nav matrix:** parameterized test on `[sidebar, top, dock]` active states and labels per route at desktop/mobile; Community not Forum; Papers not Research.
- **Search/Manhwa:** `/search?q=manhwa` exposes "Browse Manhwa" intent or Manhwa chip within one action; header search does not auto-navigate mid-typing; `format=manhwa` survives "search all"; `/explore?kind=manhwa` normalizes; reading-language switch issues request with `lang=` and updates cards.
- **Web reader-only:** no "Browse films" CTA on web Hero; `/explore?kind=movie` on web shows notice/redirect with explanation; Appearance hides "Your favorite player"; no video categories in web Community nav.
- **Localization/RTL:** Arabic Guide/Reader/LibraryTools no raw English labels; `Page 1 / 3` renders LTR in Arabic; axe zero violations for opened sheets; axe checks re-run in CI.
- **Offline:** direct reader save + queue save both appear in "Check offline files"; download bytes equal upstream when Original selected; PDF saved then offline first open succeeds.

## 10. Bottom line

Mochi already has the hard part: a fast, thoughtfully engineered reader engine and a pleasant visual language. What holds the product back now is **truthfulness and coherence** — controls that steal focus, progress that lies, title pages that show raw HTML and clip the story, three navigations that disagree, six search boxes that behave differently, a reader-only web that still sells movie night, and a localization layer that stops at the reader's door. Phase A alone removes most of the "broken/confusing" feeling in days; Phases B–D make the whole app feel like one product instead of a strong reader wrapped in several overlapping shells.
