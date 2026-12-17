# Reader / UI review — 2026-10-11

Manga, imported books, papers, comics and videos open on full-page reader routes. Detail dialogs remain for metadata and choosing an edition. Continue actions return directly to the saved chapter/page/scroll position or video time.

Live Yotsuba chapters from MangaDex, MangaPill, Weeb Central and MangaFreak are read in browser tests. The immersive route removes application padding and sidebar, preserves clear navigation, and keeps notifications away from page controls. Images are considered ready only after decoding, with per-page failure/retry states.

The reader offers chapter and translation-group navigation, previous/next chapter, duplicate-group skipping, a chapter-end panel, RTL/LTR, vertical windows, fit/quality/background settings, pinch/double-tap zoom and pan. Wide-screen manga and CBZ spreads fall back to single pages on narrow screens. Pointer gestures do not turn pages during zoom. Reader settings explain gestures and keyboard navigation. Touch controls have 44px minimum targets and safe-area padding; motion respects both OS and app preferences.

EPUB highlights appear inside the sanitized chapter. Notes/bookmarks can navigate to their chapter/page and export. PDF.js provides a canvas, selectable page text, zoom, page selection and saved position. Typography choices apply to text and EPUB and open through reader settings; PDF/comic pages keep their format-specific controls. Video controls retain exact seconds, speed and volume; actual HLS fixtures exercise alternate audio, and WebVTT cues exercise offset changes without cumulative drift. Desktop playback tests cover imported MP4 and actual torrent bytes.

Library improvements include collections/tags, bulk shelf edits, saved filters, one-action Continue, cover sizes and grid/list display. A 60-entry page keeps large shelves responsive while search still covers every title; a 10,000-entry browser journey verifies this. Universal search progressively reports source results and failures, groups editions and supports explicit shared-work linking. Source health checks include timestamps and recovery through another edition. Downloads expose pause/resume/retry, reload recovery, chapter batches and storage controls.

Home sections are reordered or hidden in the actual page. Saved appearance presets, settings import/export and original cat/bunny/mochi companions make customization visible. Illustrated empty states and chapter completion provide gentle feedback. History and optional goals expose useful reading activity without requiring an account.

The forum hides marked spoilers until revealed, includes chapter/episode scopes, follows discussions and uses canonical or explicitly linked work identity across sources. Guests can read media; posting/moderation/sync/private connections keep their authentication boundaries.

## Edge cases and assessment limits

Tests cover failed/expired images, empty feeds, unavailable chapters, feed pagination beyond 100 rows, last-page boundaries, saved position after reload, partial/paused downloads, offline missing files/chapters, backup corruption/size/schema, missing video streams, codec/player failure, cross-device conflicts and identity recovery after reconnecting.

Axe and overflow checks cover themes, screen widths and reader states. Automated checks do not replace human assistive-technology testing. Device/browser differences still matter: iOS requires macOS/Xcode and actual device testing; the Android software-emulator UI test could not complete in this environment. Exact results and screenshot evidence are in [VERIFICATION.md](../../VERIFICATION.md).
