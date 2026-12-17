# Product experience audit — 2026-10-11

Baseline: `ce4ab3e`. This is an implemented, browser-tested web-client improvement, not a claim that every device, external source or three-hour session has been certified. The existing kawaii identity, four themes, guest-first library, forum authentication and modular providers remain intact.

## Experience map

```mermaid
flowchart LR
 H[Home] --> D[Discover /explore]
 H --> S[All-source search /search?q=]
 H --> M[Manga /manga?source=&q=]
 H --> L[Library /library?filters]
 D --> E[Edition details / same-URL overlay]
 S --> E
 L --> E
 E --> R[File or video reader /read/id]
 S --> T[Manga title /manga/title/source/id]
 M --> T
 E --> T
 T --> C[Chapter list / language and filter]
 C --> MR[Manga reader /read/manga/source/id/chapter]
 MR --> MR
 MR --> C
 C --> M
 C --> S
 R --> L
 E --> F[Community /community?media=&title=]
 T --> F
 F --> FD[Thread / transient dialog]
 X[Sources /sources] --> M
 X --> D
 X --> W[Library tools /workbench]
 W --> E
 W --> L
 L --> O[Downloads /downloads]
 L --> ST[Reading history /statistics]
 A[Accounts /accounts] --> L
 A --> SY[Backup / review / sync]
 P[Appearance /appearance] --> H
 G[User guide /guide] --> DEV[Developer garden /developers or /dev]
 DEV --> API[Swagger /api-docs]
 AD[Owner dashboard /admin] --> F
 LA[Local sign-in /local-auth] --> A
```

| Screen/route                                              | Primary task and connected destinations                                                                                            |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Home `/`                                                  | Continue, curated discoveries, community samples, library and source shortcuts                                                     |
| Discover `/explore`                                       | Type/source/query filters → edition details → appropriate reader                                                                   |
| Search `/search?q=…`                                      | Independent installed-source results, edition grouping/linking → title, reader or details; legacy `/search/query` remains accepted |
| Manga `/manga`, `/manga/source/id`, `/manga/search/query` | Source/query URL → paginated results → title                                                                                       |
| Manga title `/manga/title/source/id`                      | Source identity, metadata, library action, shared discussion, language/filter/pagination → chapter reader                          |
| Manga reader `/read/manga/source/id/chapter`              | Pages, settings, direction, zoom, download, chapter selector, next/previous and contextual chapter-list return                     |
| File reader `/read/id`                                    | EPUB/PDF/TXT/CBZ/video, notes/bookmarks, page/progress, retry and originating-context return                                       |
| Library `/library`                                        | Shelves/type/query/sort/collection/tag/offline/favorite/page URL; local files, details, bulk edit, backup, saved searches          |
| Sources `/sources`                                        | Installed source filters, Stremio install/update/disable/remove, supported integrations, manga/source and workbench navigation     |
| Library tools `/workbench`                                | Manga manifests, source health, OPDS navigation/acquisition, DOI/OA, citation imports/exports and Zotero                           |
| Community `/community`                                    | Category/query/media URL filters → spoiler-aware thread/replies/subscriptions/report; posting requires an account                  |
| Downloads `/downloads`                                    | Queue progress, pause/reload/resume/remove; actual local files → reader                                                            |
| Reading history `/statistics`                             | Sessions, daily goal, seven-day activity and resume                                                                                |
| Appearance `/appearance`                                  | Themes, density, radius/accent, home composition, reading/playback preferences and portable presets                                |
| Accounts `/accounts`                                      | Identity, trackers/imports, backups, explicit sync review and device restore                                                       |
| Owner `/admin`                                            | Authenticated owner metrics/moderation; guest denial remains enforced by the server                                                |
| Guides `/guide`, `/developers`, `/dev`                    | User journeys, capability limits, addon SDK, local Swagger and open source archives                                                |
| Local sign-in `/local-auth`                               | Local owner setup/authentication; hosted sign-in uses the hosting identity transport                                               |
| Invalid/missing routes                                    | Explicit navigable fallback; malformed percent encoding cannot crash the root app                                                  |

## Confirmed issues and changes

| Category                 | Finding                                                                                                                 | Actual fix and evidence                                                                                                                                                                                                             |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Broken functionality     | File-reader errors offered a source link but no in-place recovery; empty text/comic files could look successfully empty | Reader retry recreates bounded work, clears old content, reports empty files/archives; fixture failure → empty → successful retry story                                                                                             |
| Navigation/state         | Manual manga search lost query, 40 results and scroll after opening a title and Back at all five widths                 | Stable visit keys, URL committed query/source and bounded view cache; original failing regression now exercises the whole reader round trip                                                                                         |
| Navigation/state         | Legacy search deep links repeated the source search on Back                                                             | Completed results restore from the visit; equivalent benchmark collects two requests before, one after                                                                                                                              |
| Navigation/state         | Library filters/sort/pagination disappeared on a new visit or refresh                                                   | Shareable typed URL state; page resets on filter changes and is clamped to available results                                                                                                                                        |
| Navigation/state         | Title/reader Back pushed generic destinations rather than returning to context; resumed-reader paths could loop         | Contextual history return, reader origin distance, title Back skips reader entries; 34-switch and deep-link regression                                                                                                              |
| Navigation/state         | Edition dialogs had no historical open/closed state                                                                     | Same-URL overlays; Back closes, Forward reopens; navigation consumes the overlay entry                                                                                                                                              |
| Navigation/state         | Generic dialogs had no Back dismissal                                                                                   | Transient same-URL entries, topmost focus scope and navigation consumption                                                                                                                                                          |
| Navigation/state         | Chapter filter and loaded later batches were lost on return                                                             | Visit-owned chapter list/filter/next/language; returning restores the selected list rather than refetching batch zero                                                                                                               |
| Navigation/state         | Clearing the community media filter left its old URL intact                                                             | Category/query/media/title/following URL state; clearing media clears title too, refresh preserves the new choice                                                                                                                   |
| Reader                   | Escape returned early for focused selects/buttons                                                                       | Escape handled before typing guards and returns focus to the settings trigger                                                                                                                                                       |
| Reader                   | A quality/link refresh retained previous page arrays/counters while loading                                             | Clear old arrays, guard writes while loading, reject empty offline chapter markers; controlled empty/failed/rapid-switch stories                                                                                                    |
| Reader                   | A decoded cached image could remain covered by a loading placeholder after reload                                       | Resource-keyed image state removes the passive loading reset; early-load regression failed before the fix, with strict live reload/offline readiness checks                                                                         |
| Reader                   | WebKit could keep a retry error after an image had loaded because a redundant decode rejected                           | Successful image load owns readiness; retain async decoding hint; late-response and failed-image retry regression                                                                                                                   |
| Reliability/error        | Cancelled discovery and paginated chapter requests could commit after a type/language switch                            | Abort previous owner; check signal before success/error/final state commits; paging deduplicates chapter IDs                                                                                                                        |
| Reliability/error        | Supplying an abort signal removed the shared API's timeout                                                              | Combine caller cancellation with the existing 20-second timeout                                                                                                                                                                     |
| Reliability/error        | Closing a pending thread could let its late response reopen the dialog                                                  | Abort on close/unmount/replacement, guard response commits; visible conversation loading status                                                                                                                                     |
| Visual coherence         | Search/workbench/nested manga pages had generic labels and lost active navigation                                       | Shared route naming/group map drives heading, breadcrumb, document title and `aria-current`; return labels name the actual originating context                                                                                      |
| Responsiveness           | Narrow reader header truncated the title around the chapter selector                                                    | Two-row header at ≤420px, appropriately offset canvas/settings; long-title screenshots                                                                                                                                              |
| Responsiveness           | 320px Sources action, weekly history and citation file input overflowed                                                 | Wrapping long actions, contained horizontal source tabs, flexible week cells and bounded file inputs                                                                                                                                |
| Accessibility/motion     | Light-to-midnight color interpolation made active navigation briefly fail contrast                                      | Foreground/surface changes are immediate; transform motion remains. A frame-sampling regression reproduced 1.14:1 before the fix; four-theme route audit rerun afterward                                                            |
| Animation/interaction    | Drawer/profile dismissal and pressed feedback varied                                                                    | Shared motion tokens, pressed states, profile Escape/outside dismissal; keep text/background contrast pairs simultaneous                                                                                                            |
| Accessibility/navigation | Native skip-link hash navigation created an untracked visit and lost search context on reader return                    | Move focus to the main landmark without changing history or scrolling. The original full search/reader regression now activates Skip to content before the return sequence                                                          |
| Accessibility            | Mobile drawer lacked focus containment and closed navigation remained tabbable                                          | Shared nested focus scope, inert background while open and inert closed sidebar at mobile widths                                                                                                                                    |
| Accessibility            | Modal focus enumeration included hidden controls and focus return could scroll a list                                   | Filter visible enabled controls; preserve topmost scope; restore focus with `preventScroll`                                                                                                                                         |
| Accessibility            | Some selected shelves/views/categories lacked programmatic state                                                        | `aria-pressed`, active navigation `aria-current`, controlled drawer/profile relations, focusable skip targets                                                                                                                       |
| Reliability/error        | Leaving a document during an active download could persist a transient cancellation as a source failure                 | Pagehide suspends the pump and requeues active work, pageshow resumes; explicit pauses remain paused. A new Node regression failed before the fix and passed afterward; the reload/partial-work browser gate verifies real recovery |
| Performance/layout       | Estimated `content-visibility` card heights disrupted WebKit hit testing and list scroll                                | Remove estimates from interactive grids already capped at 60 entries; real geometry and lazy cover images remain                                                                                                                    |
| Reader/source            | MangaFreak applied its series-name guard to page IDs, rejecting valid fractional chapters such as 1.5                   | Separate bounded chapter/series grammars accept one fractional suffix; malformed traversal, query, fragment and overlong IDs never reach the source. Regression failed before the fix                                               |
| Broken functionality     | MangaFreak search selected cover anchors as titles and only one work per author                                         | Heading-link preference and individual author-work cards; failing-before/passing-after adapter regression and live search-to-reader story                                                                                           |

Static findings are distinguished from browser reproductions: the query/scroll reset and Escape failures were captured before edits; cross-engine card/image failures and 320px overflows were found during verification. Request ownership, timeout and persistence fixes also have explicit code paths and regression tests. No unavailable external content is classified as successfully read.

During verification, the desktop smoke expectation also needed updating to the intentionally shared `Home — Mochi` document title; the final desktop runtime was rerun. A final return-label regression caught an unintended `Back to my library` label; the familiar `Back to library` label is preserved while search returns now name search.

Two transient test failures were harness defects: a service-worker-intercepted local file bypassed a browser route mock, and broad/hidden button selectors targeted the wrong control. Fixture stories now block service workers and select the visible semantic control. Separate real-worker offline stories continue to prove offline behavior. The download test now navigates through the real sidebar instead of using a full document load to emulate it, checks that reload creates no false failure, and retains its real pause/reload/resume assertions.

## Implemented systems

- `src/core/downloads.ts`: suspend/requeue on committed page leave, resume on browser-cache return, preserve explicit pauses; no retry loop while a document is leaving.
- `src/core/navigation.ts`: visit/depth/origin metadata, bounded 48-visit cache, URL state, contextual Back, ResizeObserver scroll restoration and dialog history. No router/state/animation dependency added.
- `src/core/routes.ts`, `src/components/Shell.tsx`, `src/main.tsx`: consistent route identity, safe malformed links, grouped active navigation, mobile drawer/profile behavior and focusable skip targets.
- `src/core/focus.ts`, `src/components/ui.tsx`: shared visible-control focus scope and transient modal history; topmost Escape/Tab and focus restoration.
- `src/features/Manga.tsx`, `MangaReader.tsx`: query/results/list context, immediate chapter navigation, paging cancellation/deduplication, valid empty/error states, image readiness, long-session and focused Escape behavior.
- `src/features/Library.tsx`, `Discover.tsx`, `FederatedSearch.tsx`, `Home.tsx`, `Sources.tsx`, `Community.tsx`: deliberate URL/visit ownership and obsolete-request guards rather than global indiscriminate persistence.
- `src/features/Reader.tsx`, `Details.tsx`, `src/providers/index.ts`: retry/empty-file behavior, single reader navigation and timeout/cancellation composition.
- `src/components/Loading.tsx`, `src/styles.css`: contextual status text, motion/spacing/control tokens, responsive reader and overflow fixes; four themes and reduced-motion behavior retained.
- `server/manga.mjs`, `tests/manga.test.mjs`, `tests/e2e/manga.spec.ts`: source title/card parsing, truthful zero-chapter handling and a live discovery-to-reader return regression.
- `tsconfig.json`: browser stories and Playwright configuration join the existing strict application typecheck, catching missing helpers before a browser run.
- `tests/e2e/experience.spec.ts`, `playwright.experience.config.ts`: reusable connected regressions across five widths and three engines; controlled failures explicitly identified.
- `scripts/dev-worker.mjs`: optional validated QA port and separate local test database keep read-only audits independent of suite-owned server shutdown. Defaults remain unchanged.
- `scripts/audit-experience.mjs`, `benchmark-experience.mjs`: reproducible route/a11y/screenshots and equivalent built-client before/after evidence.
- Guides, README, architecture/testing docs and ADR 0002 explain the contracts and tradeoffs; the source publication helper uses the release's actual scope.

## Design and motion system

Existing theme tokens own `--bg`, `--surface`, `--sidebar`, `--text`, `--muted`, `--line`, `--accent`, `--accent-dark`, `--tint`, hero surfaces and shadows. Sakura/matcha/lavender/midnight remain user-selectable. The local variable Mochi font, fallback stack and user font size remain intact.

New shared rhythm: spacing 4/8/12/16/24/32px; control radius 9px; panel radius follows the user's `--custom-radius`; primary touch target 44px. Motion: 140ms microinteraction, 220ms normal, 320ms contextual, `cubic-bezier(0.2,0.8,0.2,1)`. Reader/tool/menu motion uses transforms; navigation never waits for animation. Both OS reduced-motion and the application preference suppress motion. Paired foreground/surface changes are immediate: even simultaneous color interpolation can pass through illegible intermediate colors. Global control motion animates transforms, while shared enter/exit motion retains opacity where appropriate. Loading text identifies the operation; reader loading removes unrelated card skeletons.

Breakpoints retain established shell behavior at 760px and reader/spread behavior around 700px; ≤420px adds the narrow-reader layout and controls narrow overflow. There is no wholesale template replacement or animation-library dependency.

## Journey coverage matrix

Verification statuses are finalized below from executed suites, not inferred merely from rendering.

| Journey                                                                    | Previous behavior / concern                          | Expected and implemented behavior                                                       | Evidence                                              | Remaining concern                                      |
| -------------------------------------------------------------------------- | ---------------------------------------------------- | --------------------------------------------------------------------------------------- | ----------------------------------------------------- | ------------------------------------------------------ |
| Home → title/details → library                                             | Guest persistence and nested actions                 | Correct edition, independent favorite/add, durable guest data                           | Existing media stories                                | Device storage can be cleared by the browser           |
| Home → discovery/search/manga                                              | Generic headings and route context                   | Shared naming/active navigation and correct destination                                 | Route audit + experience stories                      | External source coverage differs                       |
| Manga search → source → results                                            | Component-owned query, duplicate source pages        | URL committed query/source, deduplicated results and errors                             | Experience search story                               | Source API may change                                  |
| Results → title → reader → chapters → results                              | Lost query/results/scroll; generic Back              | Original view and checkpoint, one source search                                         | Five-width/engine connected story                     | LRU eviction refetches after 48 visits                 |
| Search → title → Back/Forward/refresh                                      | Repeated requests and lost results                   | Cached Back, historical Forward, URL-driven refresh                                     | Experience + benchmark                                | Refresh deliberately refetches                         |
| Federated search → readable edition → Back                                 | Discarded independent source results                 | Query/status/results restored without refan-out                                         | Experience + workspace                                | Provider caches are not cross-device                   |
| Federated cancel/replace/blank                                             | Late responses and busy status                       | Bounded six jobs, cancellation and correct completed results                            | Existing audit regression                             | Failures are visible per source                        |
| Discovery search → rapid type/source change                                | Old response could commit                            | Cancelled owner cannot overwrite new filter/results                                     | Experience discovery story                            | Current source can still fail                          |
| Library filter/sort/page → details → reader → Back                         | Lost shelf state and scroll                          | URL-owned shelf; page resets only on filter changes                                     | Experience shelf story                                | Removing titles may clamp last page                    |
| Library search past page one / long lists                                  | Need bounded DOM and complete filtering              | 60 rendered entries, full collection search                                             | Existing workspace story                              | Large imports remain device-bound                      |
| Favorite/remove/bulk edit → reload                                         | Data/adjacent-action correctness                     | Durable independent changes and validated removal                                       | Existing media/workspace                              | Bulk selection is deliberately temporary               |
| Chapter language/filter/more → reading → Back                              | Lost later pages and filter                          | Visit-owned chapter window/filter; dedup and cancellation                               | Experience chapter-list story                         | Language availability belongs to source                |
| Chapter → next/previous/selector → Back/Forward                            | Stale pages/position risk                            | Route-owned pages, per-chapter positions                                                | Experience + manga stories                            | External chapters can disappear                        |
| 34 chapter switches → chapter list                                         | Bounded trail lost old origin                        | Explicit return distance preserves original title/list                                  | Long-session experience story                         | Browser-replaced history remains browser-owned         |
| Reader resume/deep link → chapters → browse                                | Reader/title loop                                    | Browse return skips reader entries; new-tab fallback is explicit                        | Long-session/deep-link story                          | New tabs cannot invent old list context                |
| Chapter request fail → empty → retry                                       | Missing content must remain failure                  | Clear alert, no old pages, recovery without reload                                      | Experience failure story                              | A source with no pages cannot be fixed client-side     |
| Slow image → turn page → late completion                                   | Wrong placeholder/readiness                          | Current page stays current; failed image retries                                        | Experience image story                                | Source links can expire; refresh links is explicit     |
| Modes/direction/keyboard/zoom/spreads                                      | Reader usability across formats                      | Existing modes/settings/position retained                                               | Existing manga/workspace + new focus story            | Real-device gesture/orientation testing remains        |
| Reader settings → focused select → Escape                                  | Escape ignored focused controls                      | Dismiss and restore trigger focus                                                       | Experience keyboard story                             | Human screen-reader testing remains                    |
| Reader download → offline deep reload                                      | Real bytes and cache requirement                     | IndexedDB pages/files and one offline shell                                             | Existing manga/audit stories                          | Quota/source restrictions remain explicit              |
| Active download → sidebar → pause → reload → resume / browser-cache return | Cancellation could persist as failure                | Suspend page leave, retain queued work and explicit pause, resume without false failure | Existing workspace + new queue regression             | Real source failures still require explicit retry      |
| Warm image cache → mount/reload → visible page                             | Passive loading reset could overwrite completed load | Resource identity and explicit retry reset preserve readiness                           | Early-load fixture + strengthened live/offline reload | Dimensions alone are not a display-readiness gate      |
| Local TXT/EPUB/PDF/CBZ import → reader                                     | Format/readiness/notes                               | Full-page readers, progress/bookmarks, safe document boundaries                         | Existing media/workspace/expansion                    | Corrupted unsupported formats are errors               |
| File failure → empty → retry                                               | No retry/false empty success                         | In-place retry and truthful empty state                                                 | Experience file story                                 | Metadata-only editions need a readable acquisition     |
| MP4/HLS → playback/seek/subtitle/resume                                    | Multimedia controls and settings                     | Existing video contracts preserved                                                      | Existing media/expansion/workspace                    | Codec/platform availability varies                     |
| Edition details → Back → Forward                                           | No historical modal state                            | Back closes, Forward restores same edition and context                                  | Experience modal story                                | Generic dialogs dismiss; do not restore private drafts |
| Mobile drawer → Tab/Escape → navigation                                    | Focus could escape/hidden sidebar tabbable           | Visible focus scope, inert background/closed drawer, correct route                      | Experience + axe                                      | Real browser chrome differs from emulation             |
| Profile → Escape/outside click                                             | No consistent dismissal                              | Clear expanded state and trigger focus return                                           | Experience interaction story                          | Full account logout requires its identity transport    |
| Guest → forum compose / owner moderation                                   | Authentication/authorization                         | Sign-in requirement, owner-only server boundaries                                       | Existing media/security stories                       | Live owner sign-in isn't replaced by QA auth           |
| Community media/query → clear/refresh                                      | URL/UI desynchronization                             | Shareable filters; clearing media/title survives refresh                                | Experience forum story                                | Discussion identity must be linked correctly           |
| Thread open → slow response → Back                                         | Late reopen and ambiguous loading                    | Abort/guard, visible status, closed stays closed                                        | Experience forum story                                | Live forum outage can remain unavailable               |
| Spoiler/scope/follow/report/lock/delete                                    | Edge cases and private subscriptions                 | Existing spoiler/moderation contracts, reset subscriptions on identity change           | Existing workspace/media                              | Subscription service can fail                          |
| Addon install → update/disable/remove → read                               | Compatibility/lifecycle                              | Existing manifest contracts and portable HTTP manga addon                               | Existing media/workspace                              | Android APKs do not run in the browser                 |
| OPDS → next page → acquisition → reader                                    | Full integration chain                               | Actual fixture catalog navigation and EPUB/PDF bytes                                    | Existing workspace                                    | Private server credentials need user setup             |
| DOI/BibTeX/RIS/Zotero → library → PDF                                      | Metadata/acquisition distinction                     | Existing import/export/DOI and OA behavior                                              | Existing workspace + @live DOI                        | OA availability is publication-specific                |
| Tracker connect/import/write → library                                     | Real mutation contracts vs credentials               | Existing fixture contracts and file imports                                             | Existing workspace/media                              | Real OAuth provider grants remain external             |
| Backup export/import/invalid → restore                                     | Corruption/partial writes/limits                     | Existing whole-snapshot validation and bounded file restoration                         | Existing audit/workspace                              | Files exceed neither 10MB metadata nor 200MB archive   |
| Sync conflict → review/restore/offline replay                              | State/data consistency                               | Existing CAS, explicit position choices, offline queued settings                        | Existing audit/workspace                              | No silent overwrite or synced credentials              |
| Appearance/presets/home composition → reload                               | Visual settings portability                          | Existing preferences plus coherent shared tokens                                        | Existing workspace + four-theme scans                 | Extreme custom accents/font sizes need user judgement  |
| History/goal → resume                                                      | Device sessions and responsiveness                   | Existing durable sessions, narrow weekly layout fixed                                   | Existing workspace + route scan                       | Full three-hour memory profiling not performed         |
| Guide/developer/Swagger/source ZIP                                         | Extension DX and documentation                       | Existing API/SDK plus navigation contracts                                              | Existing expansion + hosted smoke                     | Native packaging is a separate release gate            |
| Unknown/malformed/missing file URL → recovery                              | Root decoding crash/no destination                   | Explicit navigable fallback and safe document shell                                     | Experience deep-link story                            | Cannot recreate a missing local file                   |

## Production follow-up

The first post-deployment round trip selected a catalog result with zero published chapters. The source HTML independently confirmed an empty chapter table; Mochi correctly showed an unavailable-content state. This was not a reader-loading failure. The smoke test now selects the available **Yotsubato!** edition deliberately rather than assuming every first search result has chapters.

This investigation also exposed a real MangaFreak search-adapter bug: a combined CSS selector selected an image anchor before the later heading link, producing blank titles. `server/manga.mjs` now prefers heading links explicitly and iterates individual author-work cards rather than returning only the first work per author. Two new Node regressions verify all returned identities/titles and preserve genuine zero-chapter results. The title regression failed before the parser fix; all 33 Node tests pass afterward. The permanent live browser story now starts this source at search, reads two pages, reloads progress, and returns to its original results. The final browser gates include the updated live discovery journey on desktop and mobile. That parser change leaves client rendering unchanged. The subsequent cached-image fix below changes the reader client and requires a fresh benchmark and browser gates.

A final identifier review also found that the series-name guard incorrectly rejected fractional chapter IDs already anticipated by the page adapter. Series and page identifiers now use separate bounded grammars: `Read1_Garden_1.5` is accepted, while malformed decimal, traversal, query, fragment and overlong values are rejected before fetching. The regression failed before the correction. This changes only server validation; all eight manga checks passed after it, while all tested client asset hashes remain identical.

### Contrast during theme motion

A refreshed route scan caught active navigation contrast failures during light-to-midnight interpolation, despite both endpoint themes passing. The frame-sampling regression uses real theme controls and WCAG luminance on 24 animation frames in each direction. It reproduced 1.14:1 before the fix. Global buttons/links now animate transforms rather than interpolating foreground/background pairs; the primary-button override is consolidated into that shared rule. This preserves responsive hover/press feedback without temporarily illegible text.

### Cached-image readiness follow-up

The initial hosted smoke checked image dimensions, which did not prove visible content readiness. Strengthening it to await image decoding and disappearance of the loading placeholder exposed a real reload failure: the image had decoded, but the reader's passive effect subsequently reset its state to loading. The initial smoke's reader-success result was too weak and is superseded by the final stricter check.

`PageImage` no longer resets readiness in a passive effect. Its chapter/page/URL identity owns a fresh component state across paged, spread and vertical layouts; retry resets loading synchronously before replacing the image. This removes the race without a delay, another request or a new dependency. The deterministic regression models an early cached load notification with controlled image dimensions and holds later network delivery so it cannot mask the failure. It failed before the fix, then passed in all seven browser/viewport projects. Separate live and offline stories require actual image decoding and no visible loading placeholders after reload.

## Performance evidence

See `experience-benchmarks.json` for exact byte counts, all raw samples, browser version and conditions. Both baseline and changed built clients run on equivalent ephemeral local servers with identical controlled data. Seven fresh contexts per phase at 390px/1440px; service workers blocked. Return timings include Playwright overhead and are not end-user TTI, live source latency, FPS or three-hour memory measurements. Empirical P95 is only the largest of seven samples and is not a stable tail-latency estimate.

| Metric                                        | Before  | After   | Observed change                             |
| --------------------------------------------- | ------- | ------- | ------------------------------------------- |
| Source searches per list → title → Back cycle | 2       | 1       | 50% fewer searches                          |
| Scroll restored within 10px (14 cycles total) | 0 / 14  | 14 / 14 | Correct continuity                          |
| Median automated return, 390px                | 33.62ms | 15.25ms | 54.6% lower in this small controlled sample |
| Empirical P95 / sample maximum, 390px         | 35.82ms | 19.96ms | Seven samples; not a stable tail estimate   |
| Median automated return, 1440px               | 17.37ms | 16.12ms | 7.2% lower in this small controlled sample  |
| Empirical P95 / sample maximum, 1440px        | 34.17ms | 18.83ms | Seven samples; not a stable tail estimate   |
| Initial JS, bytes                             | 281,909 | 289,132 | +7,223 bytes                                |
| Initial JS gzip, bytes                        | 87,724  | 90,229  | +2,505 bytes                                |

The substantive optimization is avoiding a repeat source request and restoring an existing place. The initial bundle grows modestly to pay for explicit navigation/focus invariants. Removing inaccurate offscreen height estimates trades a small amount of rendering work in a bounded grid for correct layout and hit testing. No unmeasured “world's fastest” claim is made.

## Verification results

| Gate                            | Executed result                           | Scope                                                                                                                     |
| ------------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Strict TypeScript               | Pass                                      | Application, browser stories and Playwright configuration                                                                 |
| Node regressions                | 34/34 pass                                | Includes page-leave/pump suspension, late commits, storage/queue/security/runtime contracts                               |
| Full browser suite              | 120/120 pass                              | 116 deterministic executions + 4 live executions at 1440px/390px; browser → actual Worker/D1 → response                   |
| Manga source follow-up          | 8/8 pass after fractional-ID guard fix    | All four manga stories at desktop/mobile, including two four-source live executions; client assets unchanged              |
| Connected experience matrix     | 112/112 pass, 0 skipped/flaky             | Same 16 stories at five Chromium widths plus Firefox desktop and WebKit touch/mobile; includes skip-link reader return    |
| Route/theme/accessibility scan  | 130/130 states, 0 axe violations/overflow | 18 route states at five widths plus four-theme title/reader-settings states                                               |
| File-reader scan                | 32/32 states, 0 axe violations/overflow   | Four file formats, four themes, two widths; exact EPUB chapter HTML audited separately outside its script-free sandbox    |
| Reduced motion/focus            | 3/3 engines pass                          | Chromium, Firefox and WebKit: motion suppressed, closed mobile sidebar inert, dialog Back closes                          |
| Desktop development shell       | Pass                                      | Actual Electron startup, isolated/rejected IPC, imported MP4 and real local torrent → worker → range stream → HTML5 video |
| Production build                | Pass                                      | Existing lazy PDF/HLS large-chunk warnings remain; no additional runtime dependency                                       |
| Dependency audit                | 0 reported advisories                     | npm audit; not a proof that every security issue is absent                                                                |
| Equivalent navigation benchmark | 28 measured cycles                        | Two phases × two widths × seven fresh contexts; exact byte/hash identity and raw samples retained                         |

Earlier failed gates were not counted as passes: the page-leave, skip-link, early cached-load and frame-contrast regressions failed before their fixes; an intermediate browser run also caught an undefined test navigation helper, which was corrected and is now checked by TypeScript. The desktop gate also encountered a stopped test display and was rerun successfully after restoring it; the independent audit helper needed an explicit browser context for cloned chapter scans. Interrupted/harness-failed runs were not counted as passes. All final checks above executed on the settled client. Intentional request cancellation produced nonfatal Miniflare connection-reset diagnostics during browser runs; the final suites report no test failures. Hosted publication verification is recorded separately after deployment rather than asserted before it occurs.

Exact screen, file-reader and cross-engine motion results are retained in `experience-screen-checks.json`, `experience-reader-checks.json` and `experience-motion-checks.json`; `experience-verification.json` records the final gate totals.

Screenshots and traces are generated under `audit-reports/experience` and `test-results`; raw baseline screenshots and measurements are retained in the execution workspace. Regression screenshots are diagnostic comparisons, not a claimed universal pixel-perfect visual baseline.

## Remaining risks and assessment

**Fixed and verified:** connected query/list/reader/history continuity, source-request ownership, in-place reader recovery, missing/empty content, keyboard focus/dismissal, and the responsive/engine issues above, according to the final executed gates.

**Fixed but not fully verified:** all combinations of operating-system fullscreen, installed external-player behavior and assistive technology. The web fixes share the native client, but this pass does not claim a newly signed native-device release.

**Investigated but unresolved:** source availability/expired URLs cannot be guaranteed; full account OAuth grants require provider credentials; Kindle DRM and direct Anna/Z-Library acquisition remain outside implemented capabilities. Arbitrary third-party manga APK execution is unsupported. Storage can be evicted or exhausted; the UI reports recovery/backup paths. Runtime result caching is tab-local and bounded rather than permanent.

**Not tested here:** human screen readers, all file/video formats in every browser engine, low-end real phones, iOS native/Xcode, Android System UI after the prior emulator limitation, exhaustive landscape/browser-chrome gesture behavior, real provider accounts, and a three-hour memory/FPS soak. The updated desktop development shell was executed again in this pass, including real torrent/video playback; packaged desktop and mobile releases belong to their separate native release gates. Do not label mobile viewport emulation native-device verification.

| Area                       | Score / 10 | Basis                                                                                                                 |
| -------------------------- | ---------- | --------------------------------------------------------------------------------------------------------------------- |
| Visual coherence           | 8          | Shared route identity, theme/control/motion rhythm and five-width screens; legacy CSS still has accumulated overrides |
| Interaction predictability | 8.5        | Explicit loading/selected/dismiss/retry behavior; external capability limits remain visible                           |
| Navigation continuity      | 9          | URL ownership, bounded visits, contextual long-session Back and modal history have regression evidence                |
| Reader reliability         | 8.5        | Request/page identity and real/fixture failure recovery; external chapters and device codecs vary                     |
| Responsive quality         | 8          | Five widths plus mobile WebKit; real devices/orientation deserve another gate                                         |
| Accessibility              | 8          | Automated axe, focus/keyboard/inert/reduced-motion work; human assistive-technology review remains                    |
| Performance                | 8          | Avoided refetch and measured restoration; small bundle increase and no extended low-end soak                          |
| Overall polish             | 8          | Meaningfully continuous core experience; source/account/native limitations prevent a perfect rating                   |
