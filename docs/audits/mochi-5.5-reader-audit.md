# Mochi 5.5 Reader Audit — Toward a 10/10 Reader

Date: 2026-12-23  
Baseline audited: `main` at `a6cc8ab` (Mochi 5.0.0)  
Inputs: four read-only deep audits (Android/WebView flash + fullscreen, image-quality pipeline, manga/manhwa discovery UX, holistic reader journey) plus real-user feedback: **click flashes, fullscreen leaves phone bars visible, image quality feels low, manga/manhwa discovery feels confusing — but speed is extremely fast and optimized.**

This is an internal engineering/UX audit, not a claim of objective “best app”. The engine is already genuinely fast; the gap to 10/10 is mostly in **entry/transition polish, native immersion, image fidelity defaults, discovery structure, resume/offline guarantees, and reader parity**.

> **5.5.0 web candidate status (2026-12-23):** P0 zero-flash/interactive-reader fixes, image fidelity, resume/comic anchors, PDF offline precache, native immersion/Back wiring, discovery coherency and release version alignment are implemented and verified � see the [5.5 verification report](mochi-5.5-verification.md). Residual items (reader localization, full cross-format gesture/zoom parity, EPUB lazy spine, TTS, completion/rating prompts, source-health recovery suggestions, background Android download service, physical-device/iOS runs, signing, SSIM/real-device screenshot matrices) remain unchecked below. This document does not claim full 10/10 certification.

## 1. Verdict today

| Area | Current / 10 | Why |
| --- | ---: | --- |
| Speed / engine / virtualization | 9 | Fenwick timeline, streaming ZIP, decode pool, prefetch, lazy engines, measured gains are real |
| Image fidelity | 5 | Downscaled requests + low-quality AVIF defaults + data-saver source + low-res zoom |
| Entry / chapter-transition polish | 5 | Lazy Suspense loader, remounts, inset loading card, skeleton + fade, fullscreen lost on chapter switch |
| Android immersive/fullscreen | 4 | HTML Fullscreen API cancelled by Capacitor; no native hide of status + navigation bars |
| Discovery / search flow | 5 | Three search implementations, four “manga” destinations, no first-class Manhwa state |
| Resume / sync fidelity | 6 | Unsaved title restarts; synced `reader.page` and comic anchors are not restored |
| Offline guarantees | 6.5 | Save PDF not offline-ready until opened online; split download paths; offline chapter window gaps |
| Format parity / reader UX | 6 | PDF/TXT/CBZ gestures, zoom, settings persistence lag behind manga |
| Reader localization / accessibility | 4 | Reader UIs are English-only; focus/dialog/PDF text accessibility gaps |
| Overall | **~7.5** | Feels very fast and promising; not yet flawless. Target 5.5 = 10/10 on the criteria in §5. |

## 2. P0 blockers — fix these first in 5.5

### P0-A. Android fullscreen does not hide system bars

**Confirmed causes**
- Reader fullscreen buttons call HTML `requestFullscreen()` on the reader element (`src/features/MangaReader.tsx:1586-1607`, `src/features/Reader.tsx:1396-1413`).
- Capacitor WebView cancels custom fullscreen (`BridgeWebChromeClient.onShowCustomView` calls `onCustomViewHidden`), so the browser cannot enter true fullscreen.
- No web code calls `StatusBar`/`SystemBars`; `MainActivity` has no immersive/insets logic.
- Legacy `@capacitor/status-bar` `hide()` hides only status bars, never navigation bars; `setBackgroundColor` is a no-op on Android 15+/targetSdk 36.
- Capacitor 8 `SystemBars` is registered but unused; `SystemBars.hide()` does not set transient swipe behavior.
- `index.html` lacks `viewport-fit=cover`; SystemBars defaults pad the decor view instead of passing edge-to-edge insets; CSS uses `env(safe-area-inset-*)` but ignores injected `--safe-area-inset-*`.
- Hardware Back always calls `webView.goBack()`, never exits immersive/clean mode or closes reader overlays first.

**5.5 fix**
- Add native `MochiImmersivePlugin` (Java) using `WindowCompat.setDecorFitsSystemWindows(false)`, `WindowInsetsControllerCompat.hide(WindowInsetsCompat.Type.systemBars())`, `setSystemBarsBehavior(BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE)`, and `setAppearanceLightStatusBars/NavigationBars` based on reader surface.
- Re-apply immersive state on focus changes/resume; restore bars on pause/leave/route change. Add `viewport-fit=cover`, configure `SystemBars` (`insetsHandling: "css"`, viewport-fit hint) and add safe-area CSS aliases (`--safe-top/right/bottom/left`).
- Wire fullscreen toggle in `MangaReader` and `Reader` to native immersive on Capacitor, HTML Fullscreen API elsewhere; keep native state out of `fullscreenchange` resets.
- Android Back order: close open overlay/drawer/settings/comments → exit fullscreen/clean mode/show chrome → return to title/origin.
- Use `MochiPlayerActivity`'s existing `WindowInsetsControllerCompat` pattern as reference; device-verify on Android 13/15/16 and edge-to-edge cutout device.

### P0-B. Clicking a title/chapter flashes and chapter changes remount the reader

**Confirmed causes**
- `Details`, `MangaTitle`, `MangaReader`, `ReaderPage` are lazy; every route change gets a new `navigationKey` and keys `ErrorBoundary` + `Suspense` (`src/main.tsx:299-319`), so a light full-page mascot/skeleton `Loading` fallback paints before lazy chunks resolve.
- `Details` chunk is never preloaded; many open/resume buttons lack intent preload; `Store.resume()` navigates without preloading; touch `pointerdown` preload usually loses the race.
- `MangaReader` is keyed by `app.path` (`src/main.tsx:238-246`): chapter switch unmounts/remounts the whole reader, resets pages, shows a dark inset `.manga-reader-loading` card, then page skeletons, then a 200ms opacity fade; fullscreen/zoom/chrome state is lost.
- `ReaderPage` is keyed by `app.path + app.search` (`main.tsx:265-270`), remounting file readers on query/episode changes.
- On first load `MediaLoadingScreen` gets generic `{title:"Your manga", cover:""}`, not artwork the user tapped; initial page is single-buffered (placeholder → fade), vertical pages remount into `PageSpacer`.
- `KawaiiIntro` shows fixed light-pink overlay for 1.5–1.95s on every cold start even in midnight theme; splash auto-hides after 400ms; theme is applied only post-mount.

**5.5 fix**
- Make `Details` eager (small chunk) and add `preloadDetails()`; warm `MangaReader`/`Reader` chunks at idle and before `resume()`, and on every resume button/card.
- Remove/avoid the route-level light `Loading` fallback for immersive routes: use a full-bleed reader boot surface matching the reader background; keep Suspense stable across navigation; prefer keeping previous screen visible while next chunk loads.
- Key `MangaReader` by `source + id` (not path); pass chapter as prop and swap chapter state in place. Key `ReaderPage` by media identity, not query. Keep previous chapter/document visible until next first page/document decodes; show subtle inline progress only after ~120ms.
- Full-bleed reader loading surface matching `prefs.background` (ink `#0f0e13`, paper `#f2ede5`) — no inset rounded dark card/animation; pass real title/artwork.
- Loaded images default `opacity: 1`; remove placeholder→fade for cached/ready pages; detect `img.complete && naturalWidth` synchronously; keep loaded ring in vertical view.
- Native splash: `launchAutoHide: false`, hide only after first committed paint; inline pre-React theme/background bootstrap in `index.html`; theme-aware night splash/WebView background; remove or theme `KawaiiIntro` and never show pink intro in dark theme.
- Root surface class for reader (`html.reader-ink/paper/theater`) with matching `body` background + `overscroll-behavior: none` so light root never shows during load/overscroll.

### P0-C. Image quality feels soft/low-resolution

**Confirmed causes**
- Client DPR is capped at 2× and request width capped/snapped to 80px steps (`src/core/reader-performance.ts:114-122`): 412px@2.625 (1080p phone) requests **800px** and is upscaled ~1.35–1.9×; desktop 1440@2× requests 1440 for 2880 physical px.
- Default quality is `"saver"` (`MangaReader.tsx:124,150`), which for MangaDex requests upstream **data-saver** assets (≤800px already lossy). Downloads also hardcode `"saver"`.
- Server always re-encodes to **AVIF q50 color / q62 grayscale at effort 1** (or WebP q80/q90) whenever smaller, even when user selects “Original quality”; “Original” only omits `w`, not transcoding.
- Server caps transform width at 1600px; no client format/quality params; no high-res zoom fetch — zoom magnifies the low-res bitmap up to 4×.
- Grayscale probe (mean chroma < 12) can silently strip color from pastel/colored pages.
- CSS always applies filter/composited zoom layer even at default brightness/zoom; PDF canvas density capped at 2×.
- Speed felt great partly because pixels were being discarded.

**5.5 fix**
- Replace the 2-option quality select with **Auto / High / Original / Data saver**:
  - Auto default: target `displayWidth × min(dpr, 3)` (DPR up to 3–4), WebP high quality by default on Android/WebView, AVIF only when worthwhile.
  - High: `w = ceil(targetPx / 16) × 16` up to 2560, WebP q90–92 / AVIF q68–72.
  - Original: `format=original` / raw upstream bytes; MangaDex `quality=original`; never re-encode.
  - Data saver: explicit opt-in/slow-network/Save-Data only.
- Fit-height paged mode must compute width from physical page height × aspect ratio; remove 80px snap and `prefs.width` layout cap; raise server cap to 2048–2560 and snap to 16.
- Raise encode quality (AVIF grayscale q68–72 / color q60–66 effort 3+, or WebP q88–95 effort 4–5 with 4:4:4 for colored text); tighten no-bloat gate; stop asking upstream for AVIF when re-encoding; only auto-grayscale certain B/W.
- High-res zoom request when zoom crosses ~1.25–1.5 (up to original/3200) with low-res held until ready; remove heavy shader sharpening dependence; include vertical/webtoon zoom or fix the hint.
- Downloads/offline = Original or current High preference; make `format=original` actually bypass transforms; PDF density `min(dpr, 3)` scaled with zoom.
- CSS: apply filter only when non-default, no permanent `will-change`/`translate3d` at zoom 1, no fade for ready pages.
- Add image-quality tests: request width vs physical pixels, SSIM/PSNR encode matrix, color-preservation fixture, real-device 1080p/1440p zoom screenshots.

### P0-D. Manga/Manhwa discovery and search are structurally confusing

**Confirmed causes**
- **Three search implementations**: Discover (`/explore`), Federated Search (`/search`), Manga Edition Finder (`/manga/search/:title`); **four “manga” destinations** (`/manga`, `/search?kind=manga`, `/explore?kind=manga`, `/explore?kind=manga&format=manhwa`) plus `/manga/source/:id`.
- **Manhwa is only the last tab of Discover's horizontally scrolling tab strip**, not on Home, Search, Manga hub, or nav; native adds Anime/Films/Series before it, pushing it off-screen.
- Typing `manhwa` or `manga` in header search treats it as a title substring, fans out ~40 providers, and shows no “Browse Manhwa/Manga” intent; empty state has no route to Manhwa.
- Manga hub `/manga` auto-searches one source (`mangafreak`), has three conflicting search actions (typing=current source, button=current source, Enter/primary=all sources), reading-language is not URL-backed, does not re-run on every change, and can hide/contradict explicitly chosen sources.
- Discover's “Manhwa” tab hardcodes Asura regardless of language; “Search all manga sources” drops `format=manhwa`; tab switches reset source; Discover lacks genre/language filters while Search lacks source picker.
- Invalid params silently fall back wrong (`?kind=manhwa` becomes Books/Anime or All); header search navigates on every 350ms pause; nav active states disagree between sidebar/top/bottom (e.g., `/manga` highlights Read manga in sidebar and Discover in top bar; mobile has no Manga item).
- Details CTA says “Read / open edition” for metadata-only manga but triggers edition fan-out; DailyMix cards skip Details while other cards open Details.

**5.5 fix — one URL-driven Discover hub**
- Canonical URL: `/explore?type=manga&format=manhwa&q=…&source=all&lang=en&genre=action&sort=…`.
- `format=manhwa|manhua|webtoon` first-class; `Manhwa` becomes a peer chip next to `Manga` (and Manga sub-chips for formats); keep query/source/lang when switching; `/search` and `/manga*` become redirects/aliases that normalize state.
- One shared search bar component + scope toggle (`All sources | This source`), genre chips, source/language/sort; merge Discover, FederatedSearch and MangaEditionFinder modes into this hub (`scope=exact` for Find editions).
- Header search becomes a combobox with suggestions/intents (“Browse Manhwa”, “Browse Manga”, library/history results) and navigates only on submit; keyboard history entries only on submit.
- Manga hub language/source rules: reading language in URL, always re-fetch on change, never hide an explicitly selected source (show a mismatch banner), group 27 sources by language, handle manhwa/manhua labels.
- Single `navSection(path)` mapping used by sidebar/top/bottom; remove duplicate manga destinations from drawer; labels: History vs Reading stats, Community (not Forum), Sources, Tools & catalogs; no duplicate source options in selects.
- Actionable empty/loading states naming query/format/source/language with [All sources] [Remove Manhwa filter] [Browse Manhwa] [Manage sources]; progressive per-source status chips always visible; cancel keeps partial results.
- Card click behavior consistent; Details CTA text matches outcome (“Read now”/“View chapters” vs “Find readable editions”); readable editions and metadata entries separated.

### P0-E. Resume/sync fidelity: unsaved titles restart; synced page + comic anchor ignored

**Confirmed causes**
- Manga title page derives resume only from `app.entries` (`Manga.tsx:640-650`); unsaved titles live in history visits, so primary CTA says “Read chapter 1” and restarts; “Save next 5” queues from chapter 1.
- `MangaReader` initializes page position only from localStorage `readPosition(source, chapter)`; synced `entry.reader.page` is accepted by workspace validation and uploaded, but never read on load; durable comic anchor is written on every page and never resolved (only EPUB/PDF resolve anchors).

**5.5 fix**
- Derive title resume from `entry ?? visitEntry(historyVisit)`, mirroring `Store.resume`; update CTA to “Resume chapter N”.
- Initialize manga page from synced entry/history page and resolve saved comic anchor before local fallback; write resolved page back; add cross-device sync test.

### P0-F. Offline readiness and PDF memory

**Confirmed causes**
- “Save PDF for offline” stores only the blob; PDF worker is deliberately excluded from precache and only runtime-cached on first online open, so saving a PDF then going offline before opening fails.
- PDF is fetched into a Blob and then re-fetched into an ArrayBuffer in `PdfBook` — up to 2× memory for 100MB files, no progress/cancel.
- Direct reader downloads bypass the Downloads queue, abort on unmount, leave pending pages and are not checked by “Check offline files”; queued later-batch chapters may be hidden offline if only first chapter window was cached; Android has no background download service.

**5.5 fix**
- Precache/warm PDF worker + pdf.js on PDF save/queue; “Check offline files” verifies reader assets; pass Blob/ArrayBuffer to pdf.js without second copy; add progress/cancel.
- One download pipeline for reader/title/Downloads; persistent jobs; offline check covers direct saves; merge all saved/downloaded chapters into offline chapter list/providers; persist/cache loaded chapter window; document or implement Android background downloads.

### P0-G. iOS 15 target vs reader APIs

**Confirmed causes**
- iOS deployment target 15.0 (and SPM `.iOS(.v15)`) while code synchronously uses `AbortSignal.any` (Safari 17.4+), `AbortSignal.timeout` (Safari 16.4+), and `DecompressionStream("deflate-raw")` (Safari 16.4+) with no polyfills/fallbacks.

**5.5 fix**
- Add shared `anySignal`/`timeout` compatibility helpers and JS inflate fallback, or raise min iOS target to 17.4 with documented requirements; add WebKit/iOS smoke coverage.

## 3. P1 high-impact gaps

1. **Progress/completion semantics:** re-reading earlier chapter lowers progress/resume; manga never sets shelf `Completed`; no per-chapter read state/badges; “Unread first” uses progress>0; Statistics Completed excludes manga.
2. **Format parity/gestures:** PDF/TXT/CBZ lack tap/swipe page turns; zoom only paged manga/CBZ (not vertical/webtoon, not PDF/TXT); PDF controls reset each open; keyboard map incomplete/F/? absent in book readers.
3. **Reader i18n + RTL:** all five reader components are English-only; Arabic UI readers stay LTR; Arabic EPUB gets `lang` but no `dir="rtl"`.
4. **Back/overlay semantics:** Android/browser Back walks chapter history and exits readers instead of closing settings/drawer/comments; eager chapter history pushes an entry per chapter switch; reader Back ignores actual origin; tablet/desktop overlay focus modal history missing.
5. **Accessibility/focus:** settings aside not dialog/focus-trapped; shortcuts dialog no focus management/restore; `?` in chapter search opens shortcuts before input guard; PDF selectable text layer `aria-hidden`; per-page loading live regions noisy.
6. **Large-format performance:** EPUB unpack builds all spine docs + plain text eagerly (2MB/chapter cap); PDF whole-file double-copy; book file data not prefetched; benchmarks ignore chapter-switch/book-open/offline/SW paths.
7. **Long series navigation:** header select shows raw unfiltered API chapter order; chapter drawer lacks volume/season grouping/read markers; title search only matches first 80 rows and misses group/language; manhua auto-layout not handled (defaults paged RTL).
8. **Settings/reading aids:** “Remember layout” opt-out resets true on remount; auto-crop/guided skip `blob:` offline images; TTS page/chapter-bound without voice/rate/auto-advance; no PDF TTS.
9. **Android polish:** no reader keep-screen-on/wake lock; fixed light status bar/theme mismatch outside fullscreen; no reader orientation/screen-lock controls; limited native device tests.
10. **Completion/rating loop:** chapter-end only Continue/Back/comments; book Mark complete closes immediately; no rating/favorite/save prompt; Statistics uses UTC days vs local history grouping.
11. **Source health/recovery:** failed page only “Retry page N”; no batch retry/source health live status/healthy-edition suggestion; source health fixture is recorded, not live.
12. **Reader polish:** previews ignore brightness/tone; header/footer touch targets 42px and zoom 38px below 44px target; decode prefetch on every pointer-down and unbounded `analysisByUrl` map; CBZ vertical all pages in DOM / no RTL / non-smart spreads.

## 4. P2 polish/robustness

- Service worker: network-first 5s nav timeout delays slow cold open; API manifests not cached for previously viewed offline chapters; cache name version-only stale hashes; offline partial-view not surfaced.
- Home/History/Continue: unsaved visits hidden when any library item in progress; cards lack chapter/page detail; `opens` counts chapter switches; source continuity maps still roadmap.
- Source API: MangaDex-only genre=Manhwa filtering; other sources ignore genre and client tag-filtering diverges; semantic labels/aria roles inconsistent between tabs; some raw English UI in source chips/empty states.
- Reader memory: decode LRU always keeps at least one entry; ultra-tall page can exceed 96MB; analysis map never evicted; prefetch volume must be re-budgeted for higher resolution.
- Docs/guide claims: “Manhwa shelf”, “seamless chapter transition”, “durable anchors implemented”, hint text for universal pinch zoom/44px targets need updating to match reality.

## 5. Mochi 5.5 acceptance criteria (10/10 definition)

### Speed
- Warm chapter switch (390×844 @2x, 4× CPU/4MB/s): first new page decoded p50 ≤ 250ms, p95 ≤ 600ms; no full-screen loader; previous page stays until first new page ready.
- No regression on existing gates: cold paged first page p50 ≤ 1.2s, paged turn p50 ≤ 150ms / p95 ≤ 300ms, vertical first page p50 ≤ 1.6s, vertical scroll ≥ 45fps, CLS ≤ 0.02, mounted window ≤ 9.
- Books: local TXT/EPUB first text ≤ 300ms; 5MB PDF ≤ 800ms; >1MB remote shows cancellable progress after 200ms.
- Soak: 200 chapter switches/1,000 pages, bounded analysis map, heap plateau ≤25% after warm-up, 100MB PDF peak ≤1.5× file size.

### Zero flash
- Warm chapter switch: 0 full-viewport loader frames, 0 route Suspense fallback frames, 0 blank/white full-screen frames; CLS ≤0.02; cached pages show immediately; cold loader only after 120ms.
- Preview and final page share tone/brightness; paged turn keeps previous spread until incoming settled.
- Dark/midnight theme: no pink/white splash, intro, loader, root-overscroll or bar strip.

### Fullscreen/chrome
- Fullscreen across paged/vertical/webtoon/PDF/EPUB/CBZ survives chapter changes/auto-advance/orientation; chrome stays hidden until deliberate reveal/Escape.
- Android device: bars truly hidden with transient swipe reveal; Back closes overlay → exits fullscreen/shows chrome → returns to title/origin; keep-screen-on while reader visible; bars restored on leave.
- iOS has verified fullscreen/immersive fallback on minimum supported version.

### Fidelity
- High-DPI phones/desktops request ≥ physical display width (capped only by source/settings); Auto default uses original/high manifest + high-quality WebP/AVIF; Original is byte-identical upstream; zoom triggers high-res fetch; color pages never falsely grayscale; PDFs render at DPR-aware density.
- Real-device 1080p/1440p zoom screenshots pass against original reference; no visible filter/placeholder pop at default settings.

### Flow / offline
- Matrix unsaved/saved/synced-other-device × online/offline × manga/EPUB/PDF/TXT/CBZ: Resume from Home/Library/History/Title/Downloads lands exact chapter+page/scroll/anchor; title primary button resumes unsaved titles; first-open starts chapter 1; Back returns actual origin without walking N chapters.
- Header search and Discover find Manhwa in ≤1 action; one canonical URL/state across web/Android/desktop; no wrong-kind fallback.
- Save/queue chapter/PDF/EPUB/CBZ then go offline **without opening online** succeeds from Title, Downloads, Library; Check offline files covers direct saves; 0 false-ready; downloaded later-batch chapters visible offline.

### i18n/accessibility
- Reader strings 100% localized en/fr/es/ar/ru with no raw English labels; Arabic UI + RTL books pass 320px/390px visual checks.
- Dialogs announce/trap/restore focus; `?` in inputs never opens shortcuts; PDF text reachable by assistive tech; minimum 44px touch targets; reduced motion respected.

## 6. Phased implementation checklist for 5.5

### Phase 0 — Baseline lock
- [ ] Add failing specs for P0-A..P0-G and record baselines: chapter-switch latency/flash, book-open, PDF memory, image request width/SSIM, discovery flows, Android bars/fullscreen.
- [ ] Add `reader:transition`, `reader:quality`, `reader:discovery` gates to CI; update existing docs claims.

### Phase 1 — Reader session, flash-free entry, fidelity defaults
- [x] Implement `MochiImmersivePlugin` + Capacitor wiring + `viewport-fit=cover` + safe-area aliases + edge-to-edge/theme bar colors.
- [x] Native splash hold-to-first-paint, inline theme bootstrap, remove/theme KawaiiIntro, root reader surface classes.
- [x] Preload/eager Details + reader chunks/idle preload; stable Suspense; full-bleed reader boot; in-place chapter switching retaining fullscreen/zoom/chrome; no remount on query/chapter; no placeholder fade for ready images.
- [x] New Auto/High/Original/Data-saver quality model; DPR up to 3–4; aspect-aware fit-height width; ceil-16/2048–2560 caps; server quality/format upgrade; raw Original; grayscale fix; high-res zoom fetch; PDF density; CSS filter/compositing cleanup; downloads high/original.
- [x] Resume fixes: history fallback on title, synced `reader.page` + comic anchor resolution, CTA “Resume chapter N”.

### Phase 2 — Unified Discover/search and navigation
- [ ] Merge Discover/FederatedSearch/MangaEditionFinder into URL-driven `/explore` hub with first-class `type` + `format=manhwa|manhua|webtoon`; legacy redirects; single search bar/scope toggle.
- [x] Header search combobox + intent routing (manhwa/manga/books/etc.), submit-only navigation/history.
- [x] Peer Manhwa chip + language-grouped sources + reading language in URL + source/language mismatch banner; single chapter/search action model.
- [x] Unified nav active state across sidebar/top/bottom/drawer; label cleanup; consistent Details CTA/card behavior; actionable empty/loading/status states.

### Phase 3 — Offline, downloads, PDF/EPUB guarantees
- [x] Warm/precache PDF worker+pdf.js on save/queue; single-copy PDF loading; progress/cancel.
- [x] Unified download pipeline (reader/title/Downloads); persistent queue; Check offline files covers direct saves; merge all downloaded chapters into offline lists; cache loaded chapter window; Android background/limitation UX is documented (no background service).
- [ ] EPUB lazy spine/TOC (NAV/NCX) and streaming/large-file progress; MangaReader/webtoon prefetch byte budgets at higher quality.

### Phase 4 — Progress, parity, navigation, i18n/a11y
- [ ] Max-progress/completion model, per-chapter read state/badges and Completed shelf at final chapter are implemented; statistics local-day keys remain open.
- [ ] Shared reader gesture/keyboard layer across PDF/TXT/EPUB/CBZ/manga; tap zones/swipe; vertical/webtoon zoom; PDF settings persistence; CBZ virtualization/RTL/smart spreads; manhua direction/layout.
- [ ] Overlay modal history + focus traps + origin-aware Back + Android Back state machine.
- [ ] Localize all reader UI + Arabic EPUB `dir`; PDF text accessibility; live-region polish; 44px targets; reduced-motion.
- [ ] Keep screen on (Android/native), theme-synced bars, remove fixed desktop 1600ms splash, completion/rating/favorite/end-of-book loop, source-health recovery suggestions, TTS voice/rate/auto-advance.

### Phase 5 — Formal verification and 5.5 release
- [ ] Automated: extended unit/Playwright matrices (desktop/mobile Chromium/Firefox/WebKit), packaged Electron reader smoke, Android instrumented/WebView (bars, Back, wake lock, rotation, offline, quality), minimum iOS device check.
- [ ] Real-device screenshots/video: 1080p + 1440p Android 100%/200%/400% zoom, dark/light, cold launch, chapter switching, fullscreen bar reveal.
- [ ] Performance/memory/soak gates with SW enabled; image quality SSIM/PSNR matrices; zero-flash frame capture; offline false-ready = 0; discovery matrix across platforms.
- [ ] Update audits/verification/roadmap/user guide; release 5.5 only when every §5 criterion is evidenced.

## 7. Test plan additions (summary)

- `tests/e2e/reader-transition.spec.ts`: warm/cold Next/Previous/select/auto-advance; no full loader, previous page hold, fullscreen/zoom/state preserved; slow-chunk reader boot surface.
- `tests/e2e/reader-quality.spec.ts`: DPR 2.625/3.5 request width, format/quality params, Original raw, zoom high-res fetch, color-preservation, no default filter/transform/fade.
- `tests/e2e/reader-resume.spec.ts`: unsaved title resume, synced page, comic anchor, cross-device, storage-cleared chapter.
- `tests/e2e/reader-offline-formats.spec.ts`: PDF saved then offline first open, direct reader download queue/check/title list, later-batch offline chapters, background resume.
- `tests/e2e/reader-parity-gestures.spec.ts` + `reader-a11y.spec.ts`: format gestures, PDF settings persistence, vertical/webtoon zoom, manhua direction, RTL EPUB/UI, focus traps, `?` input guard, PDF text accessibility.
- `tests/e2e/discovery-flow.spec.ts`: Manhwa in one action, header intent, URL normalization/redirects, source/language consistency, filter preservation, nav active state across breakpoints.
- Android instrumented/WebView (`scripts/test-android.mjs` extension) and desktop packaged (`scripts/test-desktop.mjs` extension) checks for fullscreen/bars/Back/wake-lock/offline/quality.
- Unit tests for resume selector, max-progress reducer, signals compatibility, offline readiness, chapter window merge; performance gates for chapter-switch/book-open/memory/PDF copy/SW-enabled reader.

## 8. Bottom line

The engine already earns the “extremely fast and optimized” reaction. To become the **10/10 reader**, 5.5 must make the **experience around the engine** equally excellent: zero-flash in-place reading, true native immersive fullscreen, crisp high-DPI image defaults, a simple unified Discover/Search/Manhwa flow, trustworthy resume + offline proofs, cross-format parity, and complete localization/accessibility. Fixing the P0 items alone will remove every symptom your friend noticed; Phases 1–5 remove the deeper friction that would otherwise keep Mochi at 8/10.
