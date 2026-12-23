# UI/UX Coherency & Fluidity Audit — Implementation Record

Date: 2026-12-23  
Audit baseline: `main` at `869e9c2` (Mochi 5.0.0)  
Source audit: [ui-ux-coherency-fluidity-2026-12-23.md](ui-ux-coherency-fluidity-2026-12-23.md)

This record summarises the implementation of the audit’s phases A–D and the verification evidence collected before commit/deploy.

## Phase A — Stop-the-bleed hotfixes

- **Chapter-search focus theft fixed:** `ReaderDrawer` no longer re-focuses its close button on parent renders; it uses a ref-backed close handler, `useFocusScope` trap/restore, and valid dialog markup. Typing in chapter search keeps focus.
- **Reader keyboard/focus state machine:** editable targets are checked before `?`; `?` types normally in inputs and only opens shortcuts outside fields; shortcuts work when focus is on reader chrome buttons (excluding Space activation); Escape closes overlays one layer at a time; settings and shortcuts are proper dialogs with focus traps/restore.
- **In-place chapter switching:** `MangaReader` is keyed by source + manga id (not full path); chapter changes replace URL state and load in place while holding the previous chapter until incoming pages commit. Warm switches no longer show the full generic “Your manga” loader (delayed boot surface only after 120ms).
- **Truthful progress:** `Entry.reader` gained `chapterNumber`/`chapterTotal`, `Entry.chapterProgress` is validated and synced, and `MangaReader` writes whole-work progress (`((chapter-1)+fraction)/total`), monotonic on re-reads, with `Completed` only at the final chapter’s end. `MediaCard` shows `Ch. x/y · N%` when chapter metadata exists. New `src/core/progress.ts` + tests cover the rules.
- **Manga title page:** provider HTML is stripped/decoded on the server (`manga-expanded`, `manga-world`, `manga`) and defensively in the client; placeholder creator “Manga source” removed/fallback to source; mobile <=650px stacks the title card full-width; description inner-scroll removed.
- **Details actions:** one outcome-based primary CTA (`Read now` / `Continue` / `Resume chapter N` / `Resume reading` / `Find readable editions` / `Watch in Mochi apps` / `Watch / find streams`); duplicate EntryActions primary removed; placeholder year/creator hidden; return fallback localized.
- **Web reader-only coherence:** web Hero replaces the dead Movie-night slide with a “Watch in the Mochi apps” guide link; Appearance hides the native video-player section on web; About/Community/Home/Sources/ProviderHub copy and category gating follow reader-only web; DVD/player copy moved to apps wording.
- **Reading language:** `MangaBrowser` always refetches on language change, keeps `lang` in the URL and preserves previous results while loading; titles auto-fallback to an available chapter language with a notice instead of stranding “0 chapters”.
- **Reader chrome CSS:** desktop chapter `<select>` is readable (`min-width:160px`, `max-width:240px`, 44px high); reader controls have 44px targets where practical; numeric page labels bidi-safe; safe-area aliases added (`viewport-fit=cover`, `--safe-*`).

## Phase B — IA, discovery and resume

- **One navigation registry** in `Shell` feeds drawer/top bar/mobile dock/profile/command palette; active states and labels reconciled (`Community` everywhere, `Reading stats` for `/statistics`, `Papers` for paper media, distinct drawer icons, `aria-current` on footer items).
- **Header search is submit-only** with a keyboard-accessible intent dropdown (`Browse Manhwa`, `Browse Manga`, `Browse Books`, `Browse Papers`, native app hints) and platform-aware shortcut label.
- **Home format rail:** adds a first-class **Manhwa** chip next to Manga (opens `/explore?kind=manga&format=manhwa`) with responsive auto-fit grid and 2×2 mobile layout.
- **Discover/Search/Manhwa:** invalid `kind` (e.g. `kind=manhwa`) normalizes to `kind=manga&format=manhwa`; Manhwa builtin source is language-aware (Asura for English, MangaDex with `lang`/`format` for supported non-English); format is preserved into “Search all manga sources” and applied offline/load-more; `/search` has a first-class Manhwa chip/format mode and a one-action “Browse Manhwa” callout for manhwa queries; DailyMix cards now consistently open Details; search grids use stale-while-revalidate instead of clearing to the mascot loader.
- **Resume/sync:** title CTA derives resume from saved entry OR history visit (including `Resume chapter {number} · page {page}`); synced/page chapter metadata is persisted; progress helpers exported for cards/details; core validation and history preserve new fields.
- **Sources/Workbench:** distinct headings/cross-links (“Library tools & source health”, “Open library tools”, “Open Sources & addons”) while keeping existing addon functionality.

## Phase C — Reader program

- **Image fidelity:** quality model `auto | high | original | saver` (legacy `saver` migrates to `auto`); Auto uses DPR up to 3 (cap 2560), 16px snapping; only `saver` uses MangaDex `data-saver`; `original` sends `format=original` and bypasses server transforms; server raises transform cap to 2560, accepts `quality`, uses higher AVIF/WebP fidelity, and narrows false grayscale detection; scrub/prefetch/adjacent manifests follow quality.
- **Offline pipeline:** downloads use `readerImageQuality()`; direct reader chapter saves register a complete download record so “Check offline files” and Saved chapters cover them; Downloads checks both queue tasks and saved chapter inventory; queue no longer hardcodes `saver`.
- **File readers:** PDF text layer is accessible (removed `aria-hidden`, labelled group; canvas labelled image); single-copy PDF loading (ArrayBuffer passed to pdf.js) with progress/cancel; reading settings/sheets use dialog semantics, focus trap/restore, `aria-haspopup`; keyboard includes arrows/PageUp/PageDown/Home/End/F/`?` guard; PDF/TXT/comic support edge taps/swipes; comic controls labelled; RTL EPUB documents; Mark complete keeps reader open with confirmation/Completed state.
- **Native:** Android `MochiImmersivePlugin` (setImmersive, setKeepScreenOn, setBackIntercept/resolveBack, event `backButton`, reset/getState) registered in `MainActivity`, ordered Back dispatch and lifecycle reapply; shortEdges cutout style; `SystemBars` config in capacitor config; JS wrapper `src/core/nativeImmersive.ts` wired in `MangaReader` and `Reader`; iOS minimum raised to 17.4 in project + SPM package.

## Phase D — Localization & accessibility

- `Guide`, `LibraryTools`, `Loading`, `MediaLoadingScreen` converted to `t()`; all 157 newly referenced keys translated into fr/es/ar/ru and appended to `src/core/i18n.ts`; catalog parity test passes.
- Reader drawers, shortcuts and settings sheets use dialog roles and focus scopes; reader/Guide RTL punctuation improved with `dir="auto"` where content is user-facing; PDF text and labels exposed.
- Statistics uses local-day keys and supports Continue for unsaved sessions resolved from history/catalog; `What's new` modal replaces stale V4.0 copy with current-version notes.

## Verification (local, pre-push)

| Check | Result |
| --- | --- |
| `npm run typecheck` | Pass (0 diagnostics) |
| `npm test` | 344 tests: 341 passed, 3 skipped, 0 failed |
| `npm run build` | Pass (Vite production build, 76 SW precache entries / 2.96 MB) |
| `npm run gate:reader` | PASS, 0 violations |
| `npm run gate:player` | PASS, 0 violations |
| `npm run verify:release` | Pass (5.0.0, Android versionCode 11) |
| `node scripts/verify-studio.mjs` | Pass (12 routes, 76 assets, 66 API paths) |
| New Playwright specs (system Chrome, dev server) | `coherency-shell` 4/4, `discovery-coherency` 4/4, `reader-a11y-coherency` 5/5, `reader-coherency` 2/2 |
| Existing deterministic e2e reconciliation (system Chrome + QA worker) | 138 tests run: 137 passed, 1 real product bug found (PDF page change loading/ResizeObserver zoom oscillation). Fixed by removing the document-level loading toggle on page/scale/layout changes; the failing `workspace.spec.ts` PDF resume test then passed in isolation. |
| Android Java compile | `:app:compileDebugJavaWithJavac` BUILD SUCCESSFUL |

## Residual boundaries

- Physical Android 13/15/16 and cutout-device verification of bars, swipe-reveal, Back latency, keep-screen-on and icon contrast remains a device gate; iOS build/device verification requires macOS/Xcode 15.3+.
- PDF worker precache remains a runtime cache on first online PDF open; saving a PDF and going offline before first open still needs an online warm step (follow-up in build precache policy).
- Some reader/file-reader labels and secondary components still carry literal English strings outside the translated catalog (e.g. new PDF/comic labels, some reader chrome); full reader i18n remains a follow-up.
- VideoPlayer native theater fullscreen is not wired to `MochiImmersive` (MangaReader and book Reader are).
