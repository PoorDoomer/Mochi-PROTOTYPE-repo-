# Add a book source to Mochi

Mochi consumes data over HTTPS; it never executes addon JavaScript. The simplest book addon is an OPDS 2 JSON catalog. No SDK dependency or Mochi account is required for a public catalog.

1. Copy `/opds-example.json` from the deployed developer guide.
2. Replace publications with your own authorized acquisitions. Metadata needs title and author; links need `rel`, `type`, and an HTTPS `href`. Use stable identifiers across catalog updates.
3. Host the JSON over public HTTPS, with `application/opds+json`. Acquisitions can be EPUB (`application/epub+zip`), PDF (`application/pdf`), TXT (`text/plain`) or CBZ (`application/x-cbz`). Relative links resolve against the feed, with OPDS 1 `xml:base` support.
4. In Sources → OPDS library → Connect a catalog, paste the feed URL. Browse navigation, open a supported edition, or save it offline. Public catalogs work as a guest.
5. Add OPDS navigation and next links for larger catalogs. Keep pages small; Mochi bounds parsed entries and downloads. OPDS 1 Atom also works.
6. For private catalogs, sign in → Accounts → OPDS credentials. Only that configured origin receives the encrypted credentials. Credentials never belong in URLs, feeds or exports.

Use `http://opds-spec.org/acquisition/open-access` or the base acquisition relation for direct files. Purchase, borrow and DRM fulfillment links are not direct acquisitions and are excluded from the reader. They need the provider's authorized lending client.

Built-in public acquisitions: Gutenberg text, Standard Ebooks public HTML/EPUB catalog (its OPDS feeds require patron credentials), Internet Archive unrestricted EPUB items, arXiv PDFs, Europe PMC full text, and OpenAlex PDF locations. Open Library/Crossref are metadata catalogs; lending and full-text availability vary by edition. An HTTP 200 HTML page is not a valid EPUB: selected public book acquisitions check ZIP signatures and reject unavailable or restricted items.

Anna's Archive and Z-Library currently have external search adapters, not a supported stable acquisition API in Mochi. Import available DRM-free files or add an authorized OPDS acquisition service. Kindle has no general third-party reading API; the official reader and DRM-free imports remain supported. Do not label these integrations as in-app downloads when they only provide external search.

To add a maintained built-in adapter, implement search mapping in `server/catalogs.mjs`, selected acquisition resolution with HTTPS/host/type/size/timeout checks, a frontend source definition, deterministic contract fixtures, and a live reading check. Never scrape account passwords or evaluate provider code.
