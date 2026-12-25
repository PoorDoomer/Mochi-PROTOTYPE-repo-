# Mochi ♡

A cozy, open-source media library and reader for manga, manhwa, books, anime, films and research papers. Built with React, TypeScript, a small HTTP backend and SQLite/D1. MIT licensed.

[**Download Android and desktop builds**](https://github.com/PoorDoomer/Mochi-PROTOTYPE-repo-/releases) · [Try the web app](https://mochi.bnadm.com/) · [Source ZIP](https://github.com/PoorDoomer/Mochi-PROTOTYPE-repo-/archive/refs/heads/main.zip) · [User guide](docs/user-guide.md) · [Developer guide](CONTRIBUTING.md)

Latest published binaries: **[Mochi 5.0.0](https://github.com/PoorDoomer/Mochi-PROTOTYPE-repo-/releases/tag/android-v5.0.0)** — Android ships a **production-signed APK + AAB** (`android-v5.0.0`, Android 7+ / ARM64 or x86-64), and desktop ships Windows + Linux packages (`desktop-v5.0.0`, unsigned). Older `*-test` Android prereleases are debug-signed and desktop packages are unsigned; check asset checksums and the [installation guide](docs/android.md) before replacing an existing install. The web reader deployed at [mochi.bnadm.com](https://mochi.bnadm.com/) is **Mochi 5.5.0** — see the [5.5 verification report](docs/audits/mochi-5.5-verification.md) and [5.5 reader audit](docs/audits/mochi-5.5-reader-audit.md) for completed reader work and documented platform boundaries. Windows Authenticode/macOS notarization signing and iOS device validation remain separate platform gates tracked in [releases](docs/releases.md) and the [5.0 verification report](docs/audits/mochi-5.0-verification.md).

![The Last Delivery, the illustrated home feature in Mochi](public/assets/mochi-journey.webp)

## The reader

> ### No single open-source reader does all of this together.

Mochi's reader is one unified engine for **manga, webtoons, EPUB, PDF and local comics** — not five disconnected viewers. It combines capabilities normally split across separate projects (Mihon-style virtual manga reading, Foliate-style EPUB, Sioyek-style PDF reference portals, Mokuro-compatible text overlays) in one MIT-licensed, forkable codebase.

| Layer | What ships in Mochi |
| --- | --- |
| **Manga & webtoon** | Zero-flash double-buffered page turns; a delayed **progress loader** on slow cold pages; **Stremio-style title-artwork loading screens** (blurred backdrop + transparent logo from addon metadata, with cover/title fallback); Fenwick **O(log N) virtual timeline** (zero O(N) spacers); smart spreads with landscape-solo + cover-offset rules; seamless chapter-edge continuation; 1:1 spring-physics swipe; focal pinch/double-tap/`Ctrl`+wheel zoom; tap zones, auto-scroll, tone/brightness filters, keyboard shortcuts |
| **Watch loading** | The same title-logo backdrop fills the screen while streams resolve, while desktop/mobile playback connects, and during native Android torrent handoff — metadata artwork is resolved on the details page and preloaded before play |
| **Images & speed** | Zero-download SHA-256 page fingerprints; adaptive content-aware WebP/AVIF with **no-bloat raw fallback**; **ETag/304** conditional caching; bounded 120-entry Service Worker image cache; predictive dwell/velocity prefetch brain; 28-byte inline preview tokens; fast-scrub debounce + cancellable, priority-aware transforms; Worker decode pool + bounded `ImageBitmap` LRU; WebGL2 tone/sharpen pipeline with 2D fallback and crisp high-DPI zoom overlay |
| **EPUB** | Streaming lazy spine loading with per-chapter progress; EPUB 3 NAV + EPUB 2 NCX table of contents; live CSS-variable font/theme updates without iframe reload; Fixed-Layout (FXL) scaling; vertical CJK (`writing-mode: vertical-rl`) + ruby; canonical EPUB CFI anchors; bounded next-chapter prefetch; paginated columns; cross-chapter search highlights; footnote and word-lookup popovers; read-aloud TTS with voice, rate, highlighting and auto page/chapter advance |
| **PDF** | Bounded offscreen page pre-render cache; deferred text extraction + anchors; persisted fit/layout/zoom/night/crop settings; DPR-aware rendering; virtualized continuous scroll; selectable text layer and full-document search; **Sioyek-style live citation/figure/table/equation reference portals**; auto-margin crop; clickable internal/external link annotations; outline TOC panel; figure-preserving smart-invert night shader; read-aloud TTS |
| **Local CBZ** | **Streaming ZIP reader** (central directory + Blob slices + native `DecompressionStream`) opens multi-hundred-MB comics without unpacking the archive; lazy per-window object URLs with eviction; paged + vertical strip modes with RTL direction, smart landscape-solo spreads and strip virtualization; vertical zoom; bounded URL cache (max 6 live) |
| **Reader flow** | Shared tap/swipe/keyboard layer across manga, PDF, TXT, EPUB and CBZ; chapter/book end cards with rating, favorite/save and completion without leaving the reader; keep-screen-on (Wake Lock/native); source-health recovery suggestions and batch page retry; localized reader chrome with Arabic RTL support and 44px touch targets |
| **Offline** | **OPFS primary content-addressed store** with SHA-256 deduplication by default, serialized index writes, zero-copy File slices, IndexedDB/vault fallback; offline chapter answers and backups stay compatible |
| **Forkable core** | [`@mochi/reader-core`](packages/reader-core/README.md): zero-framework TypeScript engine with `HeightIndex`, `ReaderSession`, smart spread/navigation planners, spring gesture physics and a uniform `DocumentSource` contract |

### Measured proof

Controlled realistic 240-page mobile benchmark (390×844 @2×, 4× CPU slowdown, 4 MB/s / 50 ms LTE, real proxy/cache/transcoder, stubbed upstream):

| Metric | Before | Mochi reader |
| --- | ---: | ---: |
| Paged cold turn p95 | 1,364.7 ms | **178.9 ms** |
| Paged cold first page | 2,144.4 ms | **1,126.7 ms** |
| Paged `clsAfterTurns` | 0.34 | **0.00** |
| Paged cold image transfer | 27.09 MB | **3.60 MB (−86.7%)** |
| Vertical cold image transfer | 41.28 MB | **6.35 MB (−84.6%)** |
| Vertical scroll | 18.5 fps / 235 spacer DOM nodes | **51 fps / 0 spacers** |

Head-to-head engine gate (`npm run benchmark:sota`): Fenwick page lookup is **~90× faster** than an O(N) linear offset scan on 25,000 pages; opening a 16.8 MB / 64-page CBZ takes **1.88 ms** vs **10.33 ms** full unpack while reading only **4.7% of bytes** for the first three pages; the interactive 25,000-page demo renders with **9 DOM nodes**.

```sh
npm run reader:core:demo    # 25,000-page live virtual-timeline playground
npm run benchmark:sota      # head-to-head engine measurements
npm run gate:reader         # virtual soak + reading/playback soaks + benchmark gates
```

Read the receipts: [before/after report](docs/audits/mochi-before-after.md) · [SOTA build journal](docs/audits/reader-sota-journal.md) · [head-to-head benchmark](docs/audits/sota-benchmark.md) · [realistic browser benchmark](docs/audits/reader-benchmark.json) · [reader checklist](docs/audits/ultimate-reader-checklist.md) · [embed `@mochi/reader-core`](packages/reader-core/README.md).

Verified by the current Node suite (**333 tests: 330 passed, 3 environment/native-gated skips**), a clean production build, reader/player gates and Playwright browser matrices; release evidence and residual platform limits are recorded in [VERIFICATION.md](VERIFICATION.md), [testing](docs/testing.md) and the [5.0 verification report](docs/audits/mochi-5.0-verification.md). Rerun the suite for the exact count on your checkout.

## Try Mochi

[Read The Last Delivery](https://mochi.bnadm.com/read/manga/mochi/delivery/letter) · [Explore direct-play films](https://mochi.bnadm.com/explore?kind=movie&source=org.mochi.open-cinema) · [Current verification status](VERIFICATION.md)

Start as a guest. Select **Read now** on a story, or open a cover for its editions, progress and discussion. **Ctrl / Cmd + K** opens the quick switcher. Press **/** to focus search. For films and episodes, compare ranked sources, filter by language or codec and open **Audio**, **Subtitles** (including desktop OpenSubtitles Sync) or **Settings** while watching. Source availability varies by location and device.

![Mochi's desktop home and media shelves](docs/images/home-desktop.png)

| Your sources, together                                                      | Reading on mobile                                                      |
| --------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| ![Installed sources and extension options](docs/images/sources-desktop.png) | ![Mochi's full-page mobile book reader](docs/images/reader-mobile.png) |

The screenshots below the feature illustration document the earlier 3.x interface. The reader uses original deterministic test content; it does not imply that third-party sources are always available.

## What you can do

- Browse populated discovery shelves, including **Manhwa**, and search sources. Metadata titles lead to matching editions; unrelated popular results are not substituted.
- Read manga directly: **27 bundled source adapters** cover English, Arabic, French, Italian, Spanish and Japanese catalogues, including **MangaDex, MangaPill, Weeb Central, MangaFreak, MangaKatana, MangaK (MangaBuddy), Asura, MangaWorld and WEBTOON FR**. Install more through the versioned manga addon contract.
- Read public books from **Project Gutenberg, Standard Ebooks and unrestricted Internet Archive EPUBs**. Connect **OPDS 1/2** libraries or import EPUB, PDF, TXT and CBZ files.
- Read open research from **arXiv, Europe PMC and OpenAlex**; resolve DOIs, import BibTeX/RIS and Zotero, and export citations.
- Install HTTPS **Stremio manifests** for catalogs, metadata, streams and subtitles. Mochi Open Cinema, Cinemeta, **Torrentio**, OpenSubtitles v3 and WatchHub ship installed. [Configure Torrentio](docs/addons/torrentio.md) for your preferred providers and direct HTTPS playback; the web app is reader-only (manga, books, imported files), while raw torrents stream through [Mochi Stream](docs/native-stream.md) on-device in Mochi Desktop, Mochi for Android and Mochi for iOS. Desktop includes on-device audio compatibility, selectable languages, **OpenSubtitles Sync** automatic subtitle timing, update notifications with one-click downloads, and unified playback panels; installed mpv/VLC remain available for unsupported video codecs.
- Watch direct MP4/WebM, native HLS, adaptive **hls.js HLS** and lazy **Shaka DASH**. Choose data/smoothness/resolution limits, remember each episode’s position, recover with bounded retries and inspect local playback health. See [the playback architecture and measured limits](docs/player.md).
- Use paged, spaced vertical or seamless webtoon reading; RTL/LTR, wide-screen spreads, clean fullscreen, typography, annotations and resume.
- Preserve search, filters, results and scroll through Back/Forward. Download supported media for offline reading; backups can include files.
- Discuss a work, chapter or selected episode across sources. Spoilers stay hidden; posting needs sign-in. The owner dashboard supports moderation and server-side authorization.
- Customize appearance, motion, navigation, companions, home sections and collections. Import MAL/Goodreads lists and connect supported trackers.

![Mochi player controls and cross-source comments on mobile](docs/images/player-mobile.png)

The player image uses an original generated video test pattern.

[Mochi Stream](docs/native-stream.md) is bundled with new native builds. It uses a
private loopback interface on desktop and an embedded shared library on mobile;
there is no separate media host to configure. Its torrent core reuses anacrolix
and the MIT-licensed cache from stremio-server-go. Streaming is native-only:
Mochi's web app is the reader and no longer offers browser torrent playback.
Provider verification, peers and codec support still apply.

## Run locally

Install **Node.js 24+** and Git. No cloud account is needed. If you downloaded the source ZIP, open a terminal in the extracted folder and start at `npm ci`.

```sh
git clone https://github.com/PoorDoomer/Mochi-PROTOTYPE-repo-.git mochi
cd mochi
npm ci
npm run build
npm start
```

Open **http://127.0.0.1:8788**. Use the first-run setup code in `.mochi/owner-setup.txt` on the in-app sign-in screen to create the owner. Accounts and forum records persist in SQLite under `.mochi/`; guest media files stay in the browser. The server binds to loopback.

For a fork or self-hosted origin, set `VITE_MOCHI_PUBLIC_ORIGIN` (and `MOCHI_PUBLIC_ORIGIN` for the runtime/OIDC) before `npm run build`; the built `index.html` derives its canonical, `og:url`, `og:image` and `twitter:image` URLs from that origin and falls back to the existing default when unset.

See [local installation and backups](docs/local.md), [desktop installation/builds](docs/desktop.md), [Android installation/builds](docs/android.md), and [web deployment](docs/deployment.md).

## Desktop and Android

The [GitHub releases page](https://github.com/PoorDoomer/Mochi-PROTOTYPE-repo-/releases) provides desktop test packages and checksums when published; desktop test packages are unsigned and Android test packages are debug-signed. Linux AppImage and Android debug APK build instructions are included. Android packages are development builds, not Play Store releases. Windows/macOS signing and iOS device validation remain separate platform work.

```sh
npm run build
npm run desktop                    # Go 1.27.2 + Node 24 + FFmpeg; see docs/desktop.md
npm run desktop:build              # Linux AppImage
npm run stream:android             # Go + Android NDK r28c; ANDROID_NDK_HOME required
npm run mobile:sync                # prepare Android/iOS assets
cd android
./gradlew assembleDebug            # JDK 21 + Android SDK 36
```

**Desktop and mobile browsers share the live forum** when they visit the same web origin. Mochi native clients default to the shared forum. Open Accounts, sign in through your browser and paste a single-use connection code. Desktop can also use a separate local SQLite community. See the platform guides before choosing a shared backend.

![Desktop audio choices in the original codec test fixture](docs/images/player-audio-desktop.png)

The player offers Audio, Subtitles and Settings together. [Playback architecture and verification](docs/player.md).

## Extend Mochi

Addons exchange bounded data over HTTPS; they do not execute third-party JavaScript or Android APKs inside the app.

- [Book addon guide](docs/addons/books.md): a minimal OPDS 2 catalog; [working example](public/opds-example.json).
- [Manga addon SDK](sdk/manga-addon/README.md): search, details, chapters, pages and explicit image hosts.
- [Architecture](docs/architecture.md), [source references](docs/source-references.json), [contributing](CONTRIBUTING.md), and [release process](docs/releases.md).
- In-app `/guide` and `/developers`; local Swagger at `/api-docs`, OpenAPI at `/api/openapi.json`.

## Verification

```sh
npm run typecheck
npm test
npm run build
npx playwright install --with-deps chromium firefox webkit
npm run test:e2e:deterministic
MOCHI_QA_OFFLINE=1 npm run test:e2e:experience
npm run benchmark:compare
```

Deterministic browser tests use explicit provider fixtures and a real local Worker/D1 API. Separate live checks fetch actual catalogs and manga images. [Testing](docs/testing.md), [product audit](docs/audits/product-2026-10-12.md) and [security](SECURITY.md) explain conditions and limits. Benchmark figures describe controlled local conditions on one machine, not a universal real-device certification.

## Capability boundaries

Provider domains, challenges, access rules and formats can change. Asura tiled pages are explicitly unsupported; locked/premium chapters are excluded. Exact title matching cannot resolve every translation or same-name work; explicit edition linking is available. Browser codecs and DRM affect playback. Kindle DRM stays with its official reader. Anna’s Archive/Z-Library currently offer external search, **not direct acquisition adapters**; imports and OPDS acquisitions read inside Mochi.

Offline mode covers cached/imported/downloaded content. Forums, catalogs and sign-in need a network. Metadata sync does not upload media files. Export backups before clearing browser storage. Custom manga addons and configured manifest URLs stay on this device. Keep your provider details separately.

Keep `DEV_AUTH` off in production and integration keys private. Source archives exclude runtime credentials and local libraries. See [deployment requirements](docs/deployment.md), [security](SECURITY.md), and [third-party notices](THIRD_PARTY_NOTICES.md).


## Embeddable reader core

The framework-free reader engine lives in [`packages/reader-core`](packages/reader-core/README.md) as `@mochi/reader-core` (Fenwick virtual timeline, smart spreads, spring gestures, DocumentSource contracts). Run `npm run reader:core:demo` for the 25,000-page interactive demo and `npm run benchmark:sota` for the head-to-head benchmark.
