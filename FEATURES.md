# Mochi 3 expansion acceptance checklist

Each item requires usable UI, persisted behavior where appropriate, and end-to-end coverage. External account credentials and native OS requirements are reported separately from fixture verification.

- [x] One-click resume across manga, books, papers and videos
- [x] Chapter / translation-group navigation and chapter-end screen
- [x] Zoom, pan and double-page manga / comic spreads
- [x] Collections, tags, bulk editing, advanced filters and saved searches
- [x] Federated installed-source search and grouped editions
- [x] Source health, capabilities and edition recovery
- [x] Persistent pause/resume download queue, batches and storage controls
- [x] Home ordering, card sizes, appearance presets and settings portability
- [x] Mascot choices, useful empty states and completion animations
- [x] Mobile touch targets, safe areas, gesture help and keyboard handling
- [x] Versioned installable manga addon contract, updates and validation SDK
- [x] More manga adapters, OPDS/Calibre, public-domain books and open-access papers
- [x] Optional authenticated sync with offline queue and conflict resolution
- [x] AniList/MAL read/write integrations and Goodreads round trip
- [x] Book highlights, notes, bookmarks, typography and annotation export
- [x] DOI lookup, BibTeX/RIS, paper annotations, collections and Zotero
- [x] Spoiler controls, chapter/episode topics, subscriptions and shared work identity
- [x] Subtitle timing, audio tracks, persisted player settings and desktop torrent bridge
- [x] Versioned validated backups with optional downloaded files
- [x] Reading history, time, statistics and optional goals

## Evidence and operating requirements

The full desktop/mobile browser suite passed 74 stories. Subsequent reader accessibility fixes are checked by affected browser stories and the reader/theme audit; the final results are recorded in VERIFICATION.md. Node tests, SDK extraction/validation, packaged Electron playback, dependency checks and build results are recorded there too.

AniList/MAL/Zotero/private OPDS connections require user-issued tokens/credentials and a server encryption key; QA fixtures verify contracts, not real personal-account grants. Automatic sync is opt-in and metadata-only, with explicit conflict review. Desktop torrents use a separate bounded process and browser-playable files. Android UI and iOS build/device verification remain platform requirements, distinct from web mobile-width testing. Android APK is a debug build.

The four manga ports implement provider HTTP contracts; Android APK extensions cannot execute in a web browser. Kindle DRM and direct Anna's Archive/Z-Library downloads are not implemented by these 20 workspace improvements and retain explicit capability labels.
