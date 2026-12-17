# Mochi Manga Addon SDK v1

Run `npm run validate`, then `npm start`. Deploy behind public HTTPS and install `/manifest.json` in Mochi → Library tools. This is a source adapter template: implement pages before advertising a readable source.

## Contract probe

`npm run probe` (or `node probe.mjs --fixture all`) runs the bounded diagnostic story against the built-in offline fixtures: manifest → search → details → chapters → decoded page → download → offline resume. It prints one JSON report per fixture with step timings, MIME/shape violations, expired-image recovery attempts and the exact failing step. Fixture mode uses an in-memory transport: no socket, DNS lookup or `fetch` call is made, and no addon JavaScript is ever executed.

Probe your own endpoint deliberately, because live mode contacts a third-party host:

```
node probe.mjs --live https://your-addon.example.org/manifest.json
```

Live mode uses the production URL policy (public HTTPS, `/manifest.json` without a query), rejects redirects, bounds 3 titles, 2 chapters, 3 pages per chapter, 2 MB per page, 6 MB total and 30 s overall, and reports `status: "SKIPPED"` with exit code 0 when the network is unavailable. Diagnostics are sanitized: reported URLs drop query strings and credentials. The probe verifies the declared image MIME type and the image signature, not pixel-level decoding; a real reader still decodes the pixels.

Fixture names: `working`, `expired-image`, `expired-image-unrecoverable`, `manifest-schema`, `manifest-private-host`, `manifest-endpoint-query`, `search-shape`, `search-html`, `details-shape`, `chapters-shape`, `chapters-descending`, `pages-host`, `image-mime`, `image-signature`, `image-size`. Run `node probe.mjs --fixture <name>` for one fixture; an expected-outcome mismatch exits non-zero.

## Resource contract

Resources: `/search?q=&offset=` → `{items:[{id,title,cover,description,creator,tags}],next:number|null}`; `/details?id=` → `{media:{id,title,...}}`; `/chapters?id=&language=&offset=` → `{chapters:[{id,number,title,language,group,volume?}],next:number|null}`; `/pages?id=&quality=saver|original` → `{pages:[{index,url}]}`.

Preserve source IDs and order chapter numbers ascending. Pages must use declared exact HTTPS `imageHosts` and path prefixes. No arbitrary JavaScript runs inside Mochi. All resources are size-limited, redirects are rejected, and private addresses are prohibited. Change semantic version when updating; schemaVersion remains 1 unless the protocol changes. Updates require explicit user selection in Library tools. Never include site passwords in a manifest.

For a Tachiyomi/Mihon port, implement its Source contract over HTTP. Android APKs cannot run in a browser. Respect the upstream source implementation’s license; these independently implemented adapters do not relicense GPL code. See Mochi’s developer guide and source references.
