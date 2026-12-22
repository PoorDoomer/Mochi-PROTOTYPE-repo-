import { buildInfo } from "../core/playbackReport";
import { useState } from "react";
import {
  BookOpen,
  Blocks,
  Code2,
  Download,
  ShieldCheck,
  Smartphone,
  Monitor,
  Search,
  ArrowRight,
  Copy,
  Check,
} from "lucide-react";
import { useApp } from "../core/Store";
const topics = [
  [
    "Read your first story",
    "Choose Read now on The Last Delivery for two short chapters included with Mochi. Use Search for a specific title. Expand other editions to compare sources, then choose a chapter. Reader settings offers page direction, spreads and scrolling. For plain text books, find a passage or listen to a page with a device voice.",
  ],
  [
    "Watch films and anime in the Mochi apps",
    "Mochi’s web app is the reader: manga, books and files you imported here. Films and anime play in Mochi Desktop, Mochi for Android and Mochi for iOS. Choose a film or episode in one of those apps to compare streams. Direct links play in Mochi; torrents stream through the on-device engine. Search the release information for a language or codec and filter by source. Early results stay in place once you point to a stream; Rank new results updates their order. For a test film choose Discover → Movies → Open films.",
  ],
  [
    "Join a discussion",
    "A chapter or episode has its own conversation and a separate whole-work tab. Link other editions from search if needed. You can edit or remove your own comments in open discussions. In a native app, open Account, sign in through the system browser, create a connection code and paste it into the app within five minutes. This grants community access only.",
  ],
  [
    "Mochi Stream: only in the apps",
    "The web app is reader-only and never downloads torrents; films and anime stream only in the Mochi apps. Mochi Desktop bundles Mochi Stream, a loopback-only native engine: no URL, API key, or VPS setup. It downloads verified pieces around the current read position, keeps a bounded memory cache and supports MP4, WebM, MKV, MOV and AVI containers. Desktop inspects available audio languages and converts unsupported audio to AAC on your device while copying the video unchanged. Seek and audio changes preserve your position; addon subtitle timing follows the clip. Video codec support remains device-specific; use installed mpv or VLC for incompatible video. Android embeds the same engine and uses Media3 for native playback, subtitle/audio selection and seeking. Build prerequisites and platform verification are in docs/native-stream.md. Older released installers do not gain this engine from a web deployment.",
  ],
  [
    "Torrentio: streams in the apps",
    "Torrentio ships installed and enabled. Discover a movie or series through Cinemeta, open its details, then open it inside Mochi Desktop, Mochi for Android or Mochi for iOS to watch. In the web reader, Watch in Mochi app explains where playback happens. Configure Torrentio opens Mochi’s setup dialog: save exclusions and limits, or choose a service and enter your own private key for direct HTTPS playback. For additional official settings, use Copy Link rather than the Stremio-only Install button. Raw torrents stream through the on-device engine; the web app never downloads torrents and has no Webtor player. Provider availability and peers still apply. Direct HTTPS uses Mochi’s own controls and checkpoints. No service credentials are bundled.",
  ],
  [
    "Books, ready to read",
    "Discover → Books browses Gutenberg without a query. Choose Standard Ebooks for edited EPUBs or Internet Archive for unrestricted EPUBs. Open Library offers metadata and lending availability. Research shelves include arXiv PDFs, Europe PMC full text and OpenAlex PDF locations. Each edition shows its source and an unavailable acquisition has a retry path.",
  ],
  [
    "Make your own book addon",
    "A book addon can be one HTTPS OPDS 2 JSON file—no executable plugin required. Download the example in Developer garden, replace its titles/authors and EPUB/PDF/TXT/CBZ acquisition links, host it, then paste its URL under Sources → OPDS library. Library tools supports navigation and pagination. Private credentials go in Accounts, never in the feed URL.",
  ],
  [
    "Manhwa and clean fullscreen",
    "Discover has a Manhwa shelf. MangaKatana, MangaK and Asura are bundled alongside the original four sources. In Reader settings choose Webtoon / manhwa for seamless strips, Continuous vertical for spaced pages, or One page for paged reading; wide screens can show two-page spreads. Fullscreen hides headers, page controls and zoom controls. Tap a manga page’s center, tap a book reader’s top edge, or press Escape to bring them back.",
  ],
  [
    "Comments after a chapter",
    "At the end of a manga chapter, open its comments. Books, papers, films and selected series episodes also have comments in the reader. Rooms follow a work plus chapter number or season/episode, not a source's chapter ID or a book's page number. Exact manga title matches share a room; use Link to this work in all-source search, or set a shared work ID in comments to link alternate titles or distinguish same-name works. Reading comments needs no account; posting requires sign-in. Spoilers and owner moderation apply in the community too.",
  ],
  [
    "Keep your place",
    "Manga and all-source searches keep their query, results and scroll when you return with Back. Library filters, sorting and pages live in the URL, so you can bookmark a shelf. Chapter lists remember their filter and loaded chapters for the current visit. Back closes dialogs, and reader Back returns to the list that opened it. Search results are cached only in this tab; refreshing reloads them from their sources.",
  ],

  [
    "Install a manga addon",
    "Library tools → Installable manga addons → paste the public HTTPS /manifest.json URL. Schema v1 requires search, details, chapters and pages, semantic versions, and exact image hosts. Check for updates, disable, or uninstall in the same panel. Developers can download the validation SDK there.",
  ],
  [
    "Your reading workspace",
    "Use collections, tags, bulk editing and saved searches in My library. Use the header search to search installed sources and group editions; you can cancel a search or replace its query while sources load. Link matching editions to one work for discussions. Reading history and optional daily goals live in Reading history.",
  ],
  [
    "Annotations and research",
    "Select book or PDF page text, then open Notes & bookmarks. Capture a highlight or thought and export it. Library tools resolves DOIs and available open-access PDFs, imports BibTeX/RIS and Zotero, and exports citations.",
  ],
  [
    "Sync across devices",
    "Sign in, then open Account → Sync & backups → Sync workspace. Review added/removed titles and conflicting reading positions before choosing which device's positions to keep. To move public built-in addon settings, saved searches and appearance onto a new device, choose Restore the other device’s workspace; this replaces this device's metadata. Enable automatic sync to queue offline changes. Downloads stay on each device. Reconfigure private URLs and custom manga addons separately after moving. Cloud metadata supports 900 KB; full backups support 10 MB metadata and up to 200 MB downloaded files.",
  ],
  [
    "Your first little adventure",
    "Discover a title, save it to My library, and open its details. Saving works without an account. Progress, favorites, appearance and installed addons stay on this device. Export a backup from My library before switching browsers.",
  ],
  [
    "Read books, manga and papers",
    "Read manga → choose MangaDex, MangaPill, Weeb Central, MangaFreak, MangaKatana, MangaK or Asura → search a title → select a chapter. Chapters open in the full-page Mochi reader, with right-to-left pages, vertical scrolling, resume and offline downloads. You can also import EPUB, PDF, TXT or CBZ from your device. EPUB chapters run in a script-free sandbox. CBZ pages follow natural filename order. Public-domain classics are included; use Download in their details to save the reading file offline.",
  ],
  [
    "Watch something lovely",
    "Mochi Open Cinema is installed from the start and includes three Blender open films. In Mochi Desktop, Mochi for Android and Mochi for iOS, choose Movies and Mochi Open Cinema to watch them; the web app is a reader and shows where playback happens. Files you imported, including MP4 and WebM, still play in Mochi’s player. HLS and DASH load their engines only when needed. Quality limit offers Auto, Save data, Smoothness and maximum-resolution caps for adaptive engines; browser-native playback manages its own quality. Audio opens available languages; Subtitles opens language selection, Off and timing. Settings contains speed, quality, player choice and playback health. Selecting a subtitle updates immediately and failures can be retried in the panel. Playback health reports local, URL-free diagnostics. Each selected episode keeps a separate position. Retry playback recreates a failed engine without reloading the page. Install a stream addon for other titles.",
  ],
  [
    "Install a Stremio addon",
    "Sources & addons → Install addon → paste an HTTPS manifest URL or stremio:// URL. A configured URL keeps its path and query. Toggle or remove the addon whenever you want. Resources supported: catalog, meta, stream and subtitles. Legacy/IPFS transports and Android Tachiyomi APK extensions use different runtimes.",
  ],
  [
    "Connect your personal library",
    "Library tools browses OPDS 1/2 navigation and acquisitions from HTTPS Calibre, Kavita or Komga. Connect private OPDS credentials in Accounts; the encrypted vault sends them only to the configured origin. Read and download supported EPUB, PDF, TXT and CBZ editions inside Mochi.",
  ],
  [
    "Trackers & reading accounts",
    "Accounts imports MAL XML, Goodreads CSV and library backups. AniList imports a public profile when its API is available. Connect verified AniList/MAL access tokens to import lists or send explicit completed episode/chapter counts. Credentials are encrypted on the server and excluded from backups. Kindle opens the official reader and accepts DRM-free exported files.",
  ],
  [
    "Take your universe offline",
    "Open the app online once, then download a supported book or import a file. Offline downloads lists files actually saved on this device. Network sources, account sign-in and the shared forum need a connection. Browser data deletion also deletes your local files; Accounts offers validated versioned backups with optional downloaded files, up to 200 MB. Sync transfers metadata; files remain on each device.",
  ],
  [
    "One title, one conversation",
    "Discussions follow canonical IDs such as mal:anime:52991, imdb:tt1254207, isbn:978… and doi:10.…, so different sources can meet in the same discussion. Reading is public. Posting, replying, voting and reporting require a Mochi account. Mark spoilers before posting.",
  ],
  [
    "Your owner dashboard",
    "On the hosted app, open Admin dashboard to see whether owner access is configured. Local and desktop users create the first owner with the startup code saved in owner-setup.txt. Owners can pause posting, moderate discussions, remove replies, suspend accounts and resolve reports.",
  ],
  [
    "Make Mochi yours",
    "Pick a theme, accent, corner shape, grid or list, text size, density and your preferred video player in Make it yours. Reduced motion respects your device setting too. Appearance is saved automatically on this device.",
  ],
  [
    "Desktop & mobile",
    "Mochi Desktop bundles the web app and a loopback-only SQLite API. It can launch installed mpv, VLC and your system torrent handler, or stream torrents through its bundled Mochi Stream process. The Capacitor Android/iOS projects bundle the same interface and offline readers. Android includes the same on-device stream engine with a native Media3 player. The iOS engine packaging path needs an Apple SDK build and device validation. Mobile can use an HTTPS Mochi API for sources and forum sign-in; torrent bytes do not need a separate Mochi media host.",
  ],
  [
    "When a source needs a moment",
    "Retry the source, choose another catalog, or import a local edition. External source websites decide their own availability and access. A title’s metadata does not guarantee playback. Unsupported codecs can be opened with a desktop player.",
  ],
];
export function Guide() {
  const app = useApp(),
    [query, setQuery] = useState(() => new URLSearchParams(app.search).get("q") || "");
  return (
    <>
      <div className="intro-banner">
        <div>
          <span className="eyebrow">A LITTLE HELP, A LOT OF WORLDS</span>
          <h2>Settle in. We’ll show you around.</h2>
          <p>Your guide to a cozy, personal and open media home.</p>
          <p className="muted">Mochi {buildInfo.version} · {buildInfo.revision}</p>
        </div>
        <BookOpen size={54} strokeWidth={1} />
      </div>
      <div className="guide-actions">
        <button className="button" onClick={() => app.navigate("/developers")}>
          <Code2 size={17} />
          Developer garden
        </button>
        <a className="button" href="/api-docs" target="_blank" rel="noreferrer">
          Explore the API <ArrowRight size={16} />
        </a>
        <a className="button" href="/mochi-source.zip" download>
          <Download size={16} />
          Source code · MIT
        </a>
      </div>
      <label className="inline-search guide-search">
        <Search size={18} />
        <input
          aria-label="Search user guide"
          placeholder="Addons, offline, accounts…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      <div className="guide-topics">
        {topics
          .filter((t) =>
            t.join(" ").toLowerCase().includes(query.toLowerCase()),
          )
          .map(([title, body], i) => (
            <details
              className="guide-topic"
              key={title}
              open={query ? true : undefined}
            >
              <summary>
                <span className="guide-number">
                  {String(i + 1).padStart(2, "0")}
                </span>
                {title}
                <span className="guide-plus">+</span>
              </summary>
              <p>{body}</p>
            </details>
          ))}
      </div>
    </>
  );
}
export function Developers() {
  const app = useApp(),
    [id, setId] = useState("org.example.my-world"),
    [name, setName] = useState("My little world"),
    [type, setType] = useState("movie"),
    [copied, setCopied] = useState(false);
  const manifest = {
    id,
    version: "1.0.0",
    name,
    description: "An independent Mochi / Stremio addon",
    types: [type],
    resources: ["catalog", "meta", "stream"],
    catalogs: [
      {
        id: "favorites",
        type,
        name: "My favorites",
        extra: [{ name: "search" }],
      },
    ],
  };
  const value = JSON.stringify(manifest, null, 2);
  return (
    <>
      <div className="intro-banner">
        <div>
          <span className="eyebrow">THE DEVELOPER GARDEN</span>
          <h2>Small modules. Endless little worlds.</h2>
          <p>
            Fork Mochi, build an addon, or bring a new platform to the party.
          </p>
        </div>
        <Code2 size={54} strokeWidth={1} />
      </div>
      <div className="guide-actions">
        <a className="button primary" href="/addon-starter.zip" download>
          <Download size={16} />
          Download working addon starter
        </a>
        <a className="button" href="/api-docs" target="_blank" rel="noreferrer">
          Swagger API
        </a>
        <a className="button" href="/mochi-source.zip" download>
          Full MIT source
        </a>
        <button className="button" onClick={() => app.navigate("/guide")}>
          User guide
        </button>
      </div>
      <section className="settings-section">
        <h2>Book addons: one file, a whole shelf</h2>
        <p>
          Host an OPDS 1 Atom or OPDS 2 JSON catalog over HTTPS. Direct EPUB,
          PDF, TXT and CBZ acquisitions open in Mochi; credentials for private
          catalogs stay in the encrypted account vault.
        </p>
        <a className="button" href="/opds-example.json" download>
          Download working OPDS 2 example
        </a>
        <pre className="code-block">
          {JSON.stringify(
            {
              metadata: { title: "My book source" },
              publications: [
                {
                  metadata: { title: "My book", author: [{ name: "Author" }] },
                  links: [
                    {
                      rel: "http://opds-spec.org/acquisition/open-access",
                      type: "application/epub+zip",
                      href: "https://library.example/book.epub",
                    },
                  ],
                },
              ],
            },
            null,
            2,
          )}
        </pre>
        <p>
          Sources → OPDS library → Connect a catalog → paste your URL. Add
          navigation and next links for larger libraries. Use stable work IDs;
          do not put a borrow, purchase or DRM fulfillment URL in a direct
          acquisition link. Public catalogs work for guests.
        </p>
        <p>
          Gutenberg, Standard Ebooks public acquisitions, Internet Archive
          unrestricted EPUBs, arXiv, Europe PMC and OpenAlex are integrated catalogs.
          Anna’s Archive / Z-Library remain external search; Kindle supports
          official reading and DRM-free file imports. There is no universal
          provider API that makes these services interchangeable.
        </p>
      </section>
      <div className="developer-grid">
        <section className="settings-section">
          <h2>Your manifest, made easy ✧</h2>
          <p>
            Host a JSON manifest and resource endpoints over HTTPS. Mochi runs
            data adapters without executing addon JavaScript.
          </p>
          <label className="field-label">
            Addon ID
            <input
              aria-label="Addon ID"
              value={id}
              onChange={(e) => setId(e.target.value)}
              maxLength={200}
            />
          </label>
          <label className="field-label">
            Addon name
            <input
              aria-label="Addon name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={160}
            />
          </label>
          <label className="field-label">
            Media type
            <select
              aria-label="Addon media type"
              value={type}
              onChange={(e) => setType(e.target.value)}
            >
              {["movie", "series", "anime", "manga", "book", "paper"].map(
                (t) => (
                  <option key={t}>{t}</option>
                ),
              )}
            </select>
          </label>
          <button
            className="button"
            onClick={() =>
              navigator.clipboard
                .writeText(value)
                .then(() => {
                  setCopied(true);
                  app.toast("Manifest copied ♡");
                })
                .catch(() => app.toast("Select the manifest text to copy it."))
            }
          >
            {copied ? <Check size={16} /> : <Copy size={16} />}Copy manifest
          </button>
        </section>
        <section className="code-panel" aria-label="Generated addon manifest">
          <pre>{value}</pre>
        </section>
      </div>
      <section className="settings-section">
        <h2>Build & run</h2>
        <pre className="inline-code">{`unzip mochi-source.zip -d mochi\ncd mochi\nnpm ci\nnpm run build\nnpm start\n# http://127.0.0.1:8788 · /api-docs`}</pre>
        <p>
          Node 24+. Your database and first-owner setup code live in .mochi,
          outside source control. See README, CONTRIBUTING, SECURITY and docs/
          for architecture, platforms and audited limitations.
        </p>
      </section>
      <section className="settings-section">
        <h2>Book addons: one file, a whole shelf</h2>
        <p>
          Host an OPDS 1 Atom or OPDS 2 JSON catalog over HTTPS. Direct EPUB,
          PDF, TXT and CBZ acquisitions open in Mochi; credentials for private
          catalogs stay in the encrypted account vault.
        </p>
        <a className="button" href="/opds-example.json" download>
          Download working OPDS 2 example
        </a>
        <pre className="code-block">
          {JSON.stringify(
            {
              metadata: { title: "My book source" },
              publications: [
                {
                  metadata: { title: "My book", author: [{ name: "Author" }] },
                  links: [
                    {
                      rel: "http://opds-spec.org/acquisition/open-access",
                      type: "application/epub+zip",
                      href: "https://library.example/book.epub",
                    },
                  ],
                },
              ],
            },
            null,
            2,
          )}
        </pre>
        <p>
          Sources → OPDS library → Connect a catalog → paste your URL. Add
          navigation and next links for larger libraries. Use stable work IDs;
          do not put a borrow, purchase or DRM fulfillment URL in a direct
          acquisition link. Public catalogs work for guests.
        </p>
        <p>
          Gutenberg, Standard Ebooks public acquisitions, Internet Archive
          unrestricted EPUBs, arXiv, Europe PMC and OpenAlex are integrated catalogs.
          Anna’s Archive / Z-Library remain external search; Kindle supports
          official reading and DRM-free file imports. There is no universal
          provider API that makes these services interchangeable.
        </p>
      </section>
      <div className="developer-grid">
        <section className="settings-section">
          <h2>The addon contract</h2>
          <table className="guide-table">
            <thead>
              <tr>
                <th>Resource</th>
                <th>Response</th>
              </tr>
            </thead>
            <tbody>
              {[
                [
                  "/manifest.json",
                  "id, name, version, types, resources, catalogs",
                ],
                [
                  "/catalog/{type}/{id}/{extra}.json",
                  "{ metas: [ { id, type, name, poster } ] }",
                ],
                [
                  "/meta/{type}/{id}.json",
                  "{ meta: { id, name, description, videos } }",
                ],
                [
                  "/stream/{type}/{videoId}.json",
                  "{ streams: [ { url, name, title } ] }",
                ],
                [
                  "/subtitles/{type}/{id}.json",
                  "{ subtitles: [ { url, lang } ] }",
                ],
              ].map(([a, b]) => (
                <tr key={a}>
                  <td>
                    <code>{a}</code>
                  </td>
                  <td>
                    <code>{b}</code>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p>
            Declare resources narrowly. Use IMDb IDs for videos, MAL IDs for
            anime and manga, DOI for papers and ISBN for books. HTTPS URL
            configuration paths and query parameters are preserved. Stremio
            clients understand movie/series; Mochi also understands
            book/manga/paper catalog types.
          </p>
          <a
            className="text-link"
            href="https://github.com/Stremio/stremio-addon-sdk/blob/master/docs/protocol.md"
            target="_blank"
            rel="noreferrer"
          >
            Read the upstream Stremio specification →
          </a>
        </section>
        <section className="settings-section">
          <h2>Ports, not tangled platforms</h2>
          <p>
            <strong>src/core</strong> owns media identity and local state.{" "}
            <strong>src/providers</strong> adapts source responses.{" "}
            <strong>src/features</strong> contains independent screens and
            readers. <strong>server</strong> owns the shared API and moderation
            rules.
          </p>
          <p>
            <strong>server/local</strong> adapts SQLite to the D1 query
            interface. <strong>desktop</strong> owns the narrow Electron bridge.{" "}
            <strong>android / ios</strong> wrap the same built web client. Add a
            source adapter without changing the forum or platform shell.
          </p>
          <h3>Compatibility at a glance</h3>
          <p>
            Stremio HTTPS catalog/meta/stream/subtitles: supported. Direct
            MP4/WebM/HLS: supported where the browser codec permits. Torrent
            infoHash: desktop streaming bridge or system torrent handler.
            MangaDex, MangaPill Weeb Central and MangaFreak: ported
            search/details/chapters/pages adapters for the Tachiyomi/Mihon
            Source contract. Android APK binaries require a JVM/Android runtime;
            these web ports run in Mochi on all platforms. DRM/legacy/IPFS need
            separate runtimes.
          </p>
          <h3>Port a Tachiyomi / Mihon source</h3>
          <p>
            Add a source descriptor to server/manga.mjs and implement search,
            details, chapters and pages. Return canonical MAL identity when
            provided upstream. Validate source IDs, bound responses and
            allowlist image hosts. The client consumes those resources through
            src/providers/manga.ts; the same reader runs on web, Electron and
            Capacitor.
          </p>
          <a
            className="text-link"
            href="https://github.com/keiyoushi/extensions-source"
            target="_blank"
            rel="noreferrer"
          >
            Maintained source implementations →
          </a>
          <h3>Measure what you claim</h3>
          <p>
            Run npm run benchmark:compare for reproducible merge/queue
            baselines, or npm run benchmark for player measurements, and inspect
            docs/audits. Software Chromium results are not a comparison against
            hardware-decoded mpv. We use native decoding and hls.js, bounded
            buffering, lazy engines and throttled progress writes.
          </p>
        </section>
      </div>
      <section className="settings-section">
        <h2>A source collection that respects its boundaries</h2>
        <p>
          Cinemeta, OpenSubtitles v3, WatchHub and Mochi Open Cinema are
          preinstalled. MangaDex, MangaPill, Weeb Central and MangaFreak are
          included manga readers. Built-in discovery also covers MAL/Kitsu, Open
          Library and Crossref. Book, manga and research service cards include
          both direct adapters and external links; each card says which it is.
          No addon APK or arbitrary provider script gets execution privileges.
        </p>
      </section>
    </>
  );
}
