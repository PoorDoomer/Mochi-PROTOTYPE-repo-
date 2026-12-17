# Internal security / engineering audit — 2026-10-11

This review combines code inspection, dependency checks, attack-case tests and real application journeys. It is an internal engineering review, not an independent penetration-test certificate.

Reviewed: provider HTTP policy, hosted/local identity boundaries, local passwords/sessions, owner bootstrap, forum/moderation authorization, user-bound synchronization and credentials, request/response limits, database queries/indexes, archives/EPUB/PDF, offline cache, Electron IPC/navigation, torrent streaming, Android permissions and public source packaging.

## Corrections and controls

- Bounded incoming/outgoing bodies; HTTPS public endpoints; private/literal addresses, URL credentials, unsafe ports, redirects and resource path traversal rejected. The local connector pins checked public DNS addresses.
- Forged hosted identity headers are stripped by the hosting transport; local headers are stripped before local authentication. Exact loopback Host validation prevents DNS-rebinding requests.
- Local passwords use scrypt; session tokens are random and hashed; HttpOnly/SameSite cookies, login throttling and atomic first-owner claim apply. Hosted ownership remains the configured owner's authenticated account.
- Same-origin mutation checks and server-enforced forum/admin authorization; parameterized SQL and indexed, bounded listings. Subscription access and private workspace rows are scoped to the authenticated user.
- Snapshot synchronization uses compare-and-swap revisions. Stale updates return HTTP 409 rather than silently replacing another device's state. Imported snapshots validate nested library, preference, annotation, history, addon and saved-search fields before restoration.
- AniList/MAL/Zotero/OPDS credentials use AES-GCM with random nonce and user/provider associated data. Connections verify credentials before storage. Listings return provider names, never tokens. Provider operations have fixed API origins; private OPDS authorization is sent only to its configured origin and never followed across redirects.
- ZIP entry/path/count/expansion limits and asynchronous processing. File backups use stored entries, a validated manifest and one IndexedDB transaction before applying metadata. EPUB content is sanitized, script-free, sandboxed without `allow-scripts`, and has restrictive CSP; no remote tracking or active SVG content. Same-origin access exists only for the parent reader's selection and highlight integration. PDF uses maintained PDF.js with XFA disabled.
- Manga image access is limited to installed-source host/path prefixes and verified image MIME types. HTTP addon manifests are validated and resource fields normalized; arbitrary addon JavaScript and Android APKs are not executed.
- Electron uses context isolation, renderer sandbox and no Node integration. IPC checks the owning top-level frame and origin. Only fixed player executables and validated media resources cross the bridge, without shell interpolation. The test container's `--no-sandbox` flag is not part of the shipped launcher.
- Native torrents run in a separate process with a limited environment, public-peer blocklists, trackers/webseeds/LSD disabled, bounded connections/cache/rates, 2 GB / 100-file metadata limits, timeouts and owned temporary storage. Range streams require random capabilities and exact loopback origins/Host; the internal worker also requires a separate secret header. Streams preserve backpressure. The process boundary does not constitute an OS sandbox or independent codec audit.
- Replaced the vulnerable transitive `ip` package with a narrow, tested decoding-only adapter for the tracker's required formats. No vulnerable public/private address classifier remains. Exact audit results are recorded in VERIFICATION.md.
- Android disallows cleartext traffic and backups and requests only internet access. iOS has no broad ATS exception. Runtime data, credential keys, tokens, setup codes, signing material and native build output are excluded from public source archives.

## Practical limits

Provider token issuance requires the provider's own OAuth/API setup. Fixture tests verify real request shapes and authorization/storage behavior; no personal external account credential was available for a live private write test. Encrypted credential key rotation requires a record migration. Configured addon URLs may contain private keys and are included in user backups, which must remain private.

Public proxy endpoints are bounded but still consume hosting resources. Deployment traffic determines the appropriate platform quotas and abuse controls. Forum request/thread admission now uses conditional inserts instead of count-then-write checks, with real concurrent SQLite regressions; this does not replace platform-level traffic quotas. Hosted DNS/egress enforcement belongs to the hosting platform. Android/iOS native UI, code signing and independent third-party review require their own platform/evidence; build success is not a substitute.

The follow-up [engineering audit](engineering-2026-10-11.md) also fixes false CAS winner acknowledgements for identical concurrent payloads, shared nested sync admission, whole-file legacy import validation, subscription cleanup, top-frame IPC authorization, and stale native worker lifecycle events. Remote EPUB/TXT bodies enforce 100 MB and timeout/abort boundaries. Simultaneous native ranges are independent and capped at four active GET streams. These are confirmed implementation changes with regressions, not an assertion of exhaustive security.

Verification includes malicious EPUB isolation, ZIP traversal/inflation, source/protocol injection, credential associated-data/origin isolation, local owner/CSRF/header/session/persistence, actual seeded torrent bytes/ranges/capabilities, packaged Electron checks, dependency audit and browser journeys. See [VERIFICATION.md](../../VERIFICATION.md).
