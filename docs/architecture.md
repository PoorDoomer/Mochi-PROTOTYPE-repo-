# Mochi module boundaries

The web client is the shared product. Electron and Capacitor supply platform capabilities while keeping media identity, providers, library, readers and discussions in the same modules.

| Module                     | Contract and ownership                                                                                                          |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `src/core/Store.tsx`       | React application state; persisted library, preferences, workspace; router and user/session state                               |
| `shared/workspace.ts`      | Snapshot schema v2 and strict nested validation used by imports and server sync admission                                       |
| `shared/merge.ts`          | Pure immutable indexed merge, deletion arbitration, explicit position choice and growing session counters                       |
| `src/core/workspace.ts`    | Browser workspace persistence, canonical work IDs, exports and resume routes                                                    |
| `src/core/downloads.ts`    | Observable, persistent queue; bounded file transfers and resumable chapter batches                                              |
| `src/core/SyncService.tsx` | Optional metadata synchronization; offline pending flag, CAS revision and explicit conflict review                              |
| `src/core/reading.ts`      | Visible-time reading sessions, bounded history                                                                                  |
| `src/providers`            | Typed HTTP clients; source registry; bundled Stremio manifests; IndexedDB chapter contracts                                     |
| `src/features`             | Lazy screens and focused reader/workspace components; no provider executable code                                               |
| `server/manga.mjs`         | Independently ported source request contracts and exact image allowlists                                                        |
| `server/manga-addons.mjs`  | Schema v1 HTTP manifests, resource normalization, image host policy, bounded metadata cache                                     |
| `server/providers.mjs`     | Stremio resource adapters and book/anime/paper metadata                                                                         |
| `server/enhanced.mjs`      | OPDS acquisitions, DOI/open-access lookup, public books, account workspace CAS and subscriptions                                |
| `server/integrations.mjs`  | Account-bound encrypted credential vault; fixed AniList/MAL/Zotero operations; OPDS credentials restricted to configured origin |
| `server/security.mjs`      | HTTPS URL policy, bounded HTTP bodies, response policy and mutation helpers                                                     |
| `server/local`             | Loopback transport, DNS pinning, local sessions, owner bootstrap and SQLite adapter                                             |
| `server/native`            | Separate torrent process, bounded temporary storage, capability-protected range streams                                         |
| `desktop`                  | Sandboxed Electron renderer and allowlisted IPC; native player launch without shell interpolation                               |
| `db`, `drizzle`            | D1/SQLite schema and append-only migrations; user-bound workspace/credential rows                                               |
| `sdk/manga-addon`          | Portable HTTP addon starter, manifest and validator                                                                             |

## Identities and privacy

A library entry identifies an edition. A canonical work ID connects editions to a discussion when an upstream supplies DOI/ISBN/IMDb/MAL mapping or the user explicitly links search results. Normalized title grouping helps discovery and does not silently claim two editions are the same work.

Guest libraries, downloaded bytes, notes and reading history live on the device. Optional signed-in sync sends a validated versioned metadata snapshot to the current account's row. A conditional SQL write's `RETURNING` row proves compare-and-swap success; stale revisions return HTTP 409. The user reviews additions/removals/position conflicts before merging collections, annotations, history and deletion tombstones. Explicit full-device restoration also moves allowlisted public addon settings and saved searches, without writing to the cloud. Download availability is recomputed from local files. Downloaded bytes are restored separately through a validated file backup.

The merge indexes both entry lists, making lookup work O(n + m), while sorting only bounded history. Queue batches have one checkpoint, a 1,000-task cap, at most four progress checkpoints per second and durable final completion. Search uses six workers with sequential catalogs within each addon job. Manifest TTL caching includes bounded singleflight for simultaneous refreshes. Navigation stores one HTML shell rather than a copy per reader route.

See [the snapshot decision record](decisions/0001-workspace-boundary.md) for tradeoffs: whole snapshots, timestamp arbitration, configuration deletion semantics and cross-store atomicity. New indexes or services are added for demonstrated workloads, rather than as architectural ceremony.

Provider secrets are encrypted with AES-GCM, a random nonce and user/provider associated data. A stable hosted `INTEGRATION_KEY` is required; the local runtime creates a mode-0600 key. Secrets are never returned in connection listings or library backups. Mochi 4 excludes custom manga addons and configured manifest URLs from both backup and sync, preserving local settings during restore. Existing older exports can include those URLs. Reading history and annotations still make backups private.

## Extension boundary

Manga addons serve JSON over public HTTPS and declare search/details/chapters/pages plus exact image hosts and bounded path prefixes. Mochi validates every resource; it does not execute JavaScript from addons or Android APKs. Existing Tachiyomi/Mihon extensions require a contract port. Stremio addons use their existing HTTP manifest/resource contract, retaining configured URL paths and queries.

Adding a provider does not change a reader or forum schema. Adding a native capability requires a narrow transport in the desktop preload bridge, an owning main-process handler, validation and a real platform test.

## Verification boundary

Node tests cover archives, network/identity policy, credentials and native byte streaming. Playwright covers real browser → Worker → D1 → response flows plus explicitly marked provider fixtures. Live provider tests use real manga chapter images and an actual open-access paper. Provider-token tests verify HTTP contracts using QA credentials; they do not certify a user's real OAuth grant. Android/iOS claims require actual device results in addition to a successful build.

## Navigation and experience state

`src/core/navigation.ts` owns visits, contextual Back, same-URL overlays, bounded view restoration and shareable URL filters. `src/core/routes.ts` supplies one naming/grouping map to the shell, breadcrumbs and document titles. `src/core/focus.ts` handles nested focus scopes for dialogs and the mobile drawer. See [ADR 0002](decisions/0002-navigation-and-view-state.md) for state ownership and limits.

Search requests carry cancellation and timeout signals. Discovery responses and chapter-list pagination commit only while their owning request remains active. Chapter route keys prevent page identity from crossing chapters. File-reader retries recreate bounded work in place; empty files/archives and unavailable chapter pages stay explicit failures. Cached reader image URLs can be refreshed separately from per-image retries.

The download pump suspends on committed `pagehide`, aborts its current owner and persists active work as queued. `pageshow` resumes work when a document returns from browser cache. Explicitly paused tasks retain their state; a page leave cannot start another queued task.

## Playback ownership

`PlaybackSession` captures one media element and owns its engine, listeners, recovery budget, position checkpoint, frame observations and teardown. The React hook awaits destruction before attaching a successor to a reused element; disposed imports/events cannot commit. Episode selection is shareable URL state with distinct history entries; checkpoints are keyed by work + selected episode, bounded to 200 per work, validated in backups and explicitly merged with workspace position preferences. A load/reset cannot replace a meaningful checkpoint with an unready zero playhead.

HLS retains hls.js ABR, capability/FPS caps and native Apple playback. DASH uses Shaka’s DASH-only distribution; both engines load on demand and are excluded from initial service-worker precaching. Direct media is browser-decoded. No custom codec, backend encoder or DRM entitlement is implemented. Playback metrics are bounded local counters, never source URLs or titles; they observe presented frames only at startup/seeks rather than rendering React on every video frame. See [player decisions](player.md) and [public-source research](player-research.md).
