# Using Mochi

1. **Discover:** browse without a query, choose a media type/Manhwa and source. Readable editions and metadata are labeled. Open a title, then an edition or stream.
2. **Manga:** choose source → title → chapter. Metadata manga checks installed sources for the same title. With no exact match, try an alternate title; unrelated results are not replacements.
3. **Reader:** settings offer automatic, paged, continuous vertical and webtoon layouts, direction and fit. Fullscreen hides zoom/toolbars. Tap a manga page's center, tap a book's top edge or press Escape to recover controls. EPUBs have a chapter selector; keyboard arrows/Page Up/Page Down work where supported.
4. **Library:** save titles, favorite them, organize collections and track progress. Back restores your search/shelf. Settings/progress persist on this device; account sync is optional.
5. **Offline:** import or download supported content online. Offline downloads shows actual device availability. A metadata card is not downloaded content.
6. **Comments:** chapter-end/reader comments follow the work and chapter/episode across addons. Read as a guest; sign in to post. Hide spoilers. A shared work ID links alternate titles or separates same-name works.
7. **Sources:** add HTTPS Stremio/manga manifests or connect OPDS catalogs. Torrentio ships enabled: [configure it](addons/torrentio.md) for providers/direct HTTPS streams. Credentials belong in Accounts where supported; configured addon URLs may contain private keys and must not be shared. See [book addons](addons/books.md).
8. **Backups:** export from Accounts with files where needed. Metadata sync does not upload books. Back up before clearing browser/app storage.

In-app `/guide` and `/developers` explain controls/contracts. [Local](local.md), [desktop](desktop.md), [Android](android.md) and [deployment](deployment.md) cover platform differences. Retry transient failures; unavailable source content cannot be repaired by refreshing the app.

For video, use **Audio**, **Subtitles** and **Settings** beside fullscreen. Audio lists the languages this source exposes. Subtitles includes Off, language choices, retry and timing; positive timing values show captions later. On desktop, **Sync with OpenSubtitles** automatically aligns the selected subtitle to the video's speech cadence without uploading audio or video, and reports its confidence; revert to return to the original timing. Settings holds playback speed, adaptive quality, external players and playback health. Dragging the timeline previews a position and seeks on release. Desktop 3.3 adds local compatibility conversion for unsupported audio while preserving the original video. Choose VLC/mpv when the device cannot decode the video codec.
