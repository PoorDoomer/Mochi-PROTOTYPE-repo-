# Mochi ♡

A cozy, open-source media library and reader for manga, manhwa, books, anime, films and research papers. Built with React, TypeScript, a small HTTP backend and SQLite/D1. MIT licensed.

[**Download the Android test APK**](https://github.com/PoorDoomer/Mochi-PROTOTYPE-repo-/releases/tag/android-v4.0.2-test) · [Try the web app](https://mochi-media-garden.poordoomer.chatgpt.site) · [Source ZIP](https://github.com/PoorDoomer/Mochi-PROTOTYPE-repo-/archive/refs/heads/main.zip) · [User guide](docs/user-guide.md) · [Developer guide](CONTRIBUTING.md)

Android 4.0.2 is a debug-signed build for testing on Android 7+ (ARM64 or x86-64). Choose `Mochi-4.0.2-test.apk` on the release page. See the [installation guide](docs/android.md) before replacing an existing install. The hosted site and desktop builds may run earlier versions.

![The Last Delivery, the illustrated home feature in Mochi](public/assets/mochi-journey.webp)

## Try Mochi 4

[Read The Last Delivery](https://mochi-media-garden.poordoomer.chatgpt.site/read/manga/mochi/delivery/letter) · [Explore direct-play films](https://mochi-media-garden.poordoomer.chatgpt.site/explore?kind=movie&source=org.mochi.open-cinema) · [Release checks and measurements](docs/verification-v4.md)

Start as a guest. Select **Read now** on a story, or open a cover for its editions, progress and discussion. **Ctrl / Cmd + K** opens the quick switcher. Press **/** to focus search. For films and episodes, compare ranked sources, filter by language or codec and open **Audio**, **Subtitles** or **Settings** while watching. Source availability varies by location and device.

![Mochi's desktop home and media shelves](docs/images/home-desktop.png)

| Your sources, together                                                      | Reading on mobile                                                      |
| --------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| ![Installed sources and extension options](docs/images/sources-desktop.png) | ![Mochi's full-page mobile book reader](docs/images/reader-mobile.png) |

The screenshots below the feature illustration document the earlier 3.x interface. The reader uses original deterministic test content; it does not imply that third-party sources are always available.

## What you can do

- Browse populated discovery shelves, including **Manhwa**, and search sources. Metadata titles lead to matching editions; unrelated popular results are not substituted.
- Read manga directly: **MangaDex, MangaPill, Weeb Central, MangaFreak, MangaKatana, MangaK (MangaBuddy), and Asura** ship bundled. Install more through the versioned manga addon contract.
- Read public books from **Project Gutenberg, Standard Ebooks and unrestricted Internet Archive EPUBs**. Connect **OPDS 1/2** libraries or import EPUB, PDF, TXT and CBZ files.
- Read open research from **arXiv, Europe PMC and OpenAlex**; resolve DOIs, import BibTeX/RIS and Zotero, and export citations.
- Install HTTPS **Stremio manifests** for catalogs, metadata, streams and subtitles. Mochi Open Cinema, Cinemeta, **Torrentio**, OpenSubtitles v3 and WatchHub ship installed. [Configure Torrentio](docs/addons/torrentio.md) for your preferred providers and direct HTTPS playback; the web app is reader-only (manga, books, imported files), while raw torrents stream through [Mochi Stream](docs/native-stream.md) on-device in Mochi Desktop, Mochi for Android and Mochi for iOS. Desktop includes on-device audio compatibility, selectable languages and unified playback panels; installed mpv/VLC remain available for unsupported video codecs.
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

See [local installation and backups](docs/local.md), [desktop installation/builds](docs/desktop.md), [Android installation/builds](docs/android.md), and [web deployment](docs/deployment.md).

## Desktop and Android

The [Windows download page](https://mochi-browser-player.poordoomer.chatgpt.site/downloads/windows/index.html) provides an earlier unsigned test installer and checksums. Linux AppImage and Android debug APK build instructions are included. Android packages are development builds, not Play Store releases. Windows/macOS signing and iOS device validation remain separate platform work.

```sh
npm run build
npm run desktop                    # Go 1.27.2 + Node 24 + FFmpeg; see docs/desktop.md
npm run desktop:build              # Linux AppImage
npm run stream:android             # Go + Android NDK r28c; ANDROID_NDK_HOME required
npm run mobile:sync                # prepare Android/iOS assets
cd android
./gradlew assembleDebug            # JDK 21 + Android SDK 36
```

**Desktop and mobile browsers share the live forum** when they visit the same web origin. Mochi 4 native clients default to the shared forum. Open Accounts, sign in through your browser and paste a single-use connection code. Desktop can also use a separate local SQLite community. See the platform guides before choosing a shared backend.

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

Deterministic browser tests use explicit provider fixtures and a real local Worker/D1 API. Separate live checks fetch actual catalogs and manga images. [Testing](docs/testing.md), [product audit](docs/audits/product-2026-10-12.md) and [security](SECURITY.md) explain conditions and limits. Measurements do not establish the world's fastest reader/player.

## Capability boundaries

Provider domains, challenges, access rules and formats can change. Asura tiled pages are explicitly unsupported; locked/premium chapters are excluded. Exact title matching cannot resolve every translation or same-name work; explicit edition linking is available. Browser codecs and DRM affect playback. Kindle DRM stays with its official reader. Anna’s Archive/Z-Library currently offer external search, **not direct acquisition adapters**; imports and OPDS acquisitions read inside Mochi.

Offline mode covers cached/imported/downloaded content. Forums, catalogs and sign-in need a network. Metadata sync does not upload media files. Export backups before clearing browser storage. Custom manga addons and configured manifest URLs stay on this device. Keep your provider details separately.

Keep `DEV_AUTH` off in production and integration keys private. Source archives exclude runtime credentials and local libraries. See [deployment requirements](docs/deployment.md), [security](SECURITY.md), and [third-party notices](THIRD_PARTY_NOTICES.md).


## Embeddable reader core

The framework-free reader engine lives in [`packages/reader-core`](packages/reader-core/README.md) as `@mochi/reader-core` (Fenwick virtual timeline, smart spreads, spring gestures, DocumentSource contracts). Run `npm run reader:core:demo` for the 25,000-page interactive demo and `npm run benchmark:sota` for the head-to-head benchmark.
