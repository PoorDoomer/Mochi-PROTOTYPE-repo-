# Mochi engineering audit — 2026-10-11

This is an implementation-backed internal review of baseline commit `042e10437fa1680a3df09567f3c2572fb54a7bcd`. It is not independent certification and does not establish that Mochi is the world's fastest reader/player. The goal was to remove demonstrated failure modes and unnecessary work while retaining the local-first product.

## Assessment

Scores are engineering judgment after this work, not a standardized external rating.

| Area                 | Score / 10 | Basis and remaining gap                                                                                                                                                                                                               |
| -------------------- | ---------: | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Architecture         |        7.5 | HTTP addon contracts and thin native shells are useful boundaries; one shared snapshot validator removes contract drift. Global React context and broad feature modules remain coupled.                                               |
| Performance          |        7.5 | Indexed merge, batched queue persistence and bounded search remove measured work. Main-thread snapshot serialization, full offline warming and large embedded Worker assets still impose costs.                                       |
| Security             |        7.5 | Atomic abuse admission, schema validation, vault isolation, restrictive URL/image policy and top-frame IPC have adversarial tests. Hosted DNS enforcement, native process containment and private OAuth grants need further evidence. |
| Reliability          |          7 | CAS acknowledgements, abort/late-completion guards and native lifecycle recovery are stronger. Browser eviction/quota failures and cross-store metadata/file atomicity remain material limitations.                                   |
| Code quality         |        7.5 | Pure shared merge, clear bounds and few added abstractions aid inspection. Several large screens and handlers still mix orchestration and presentation.                                                                               |
| Testing              |          8 | Regression tests reproduce failures; real Worker/D1 journeys, live reading and theme/viewport scans add behavioral evidence. Firefox/Safari, real Android/iOS and human assistive-technology testing are incomplete.                  |
| Developer experience |          8 | Portable deterministic runner, pinned CI, accurate migration metadata, reproducible reference benchmarks and OSS guides improve contributor setup. GitHub workflow execution and release signing remain external tasks.               |
| Product innovation   |          7 | Reviewed whole-workspace handoff, explainable position conflicts and cancellable multi-source search fit an extensible reader. Several stronger offline/edition-continuity ideas remain proposals.                                    |

## Reconnaissance and real execution paths

The repository contains a React 19 / TypeScript client built with Vite, lazy feature modules, a shared local library/workspace store and IndexedDB media storage. A service worker warms reader assets and serves the offline shell. HLS.js/PDF.js and citation parsing load with their features. React is an established shared UI choice; Vite produces portable static assets rather than tying the product to one host.

The HTTP backend runs as a hosted Worker with D1 or as Node 24 with a small SQLite/D1 compatibility adapter. Most queries are explicit parameterized SQL; Drizzle describes schema/migration history rather than adding an ORM layer to request execution. Electron and Capacitor wrap the same web client. Electron adds narrow player/torrent capabilities; local torrents use a separate process and streamed loopback responses. No queue service or distributed job framework is necessary for this device-oriented application.

Traced journeys included:

1. Guest source search → registry/provider request → metadata → saved edition → full-page reader → persisted position → offline chapter/file reopening.
2. Manifest install/update → bounded validation/cache → resource normalization → declared image host/path policy → page decode/retry → chapter completion marker.
3. Local file import → bounded archive parsing → sanitized EPUB or PDF worker → IndexedDB files → annotations/history → reviewed backup/restore.
4. Signed-in workspace read → shared nested validation → conditional D1 write → conflict review → indexed merge or whole-device restore. Download availability is recomputed locally.
5. Authenticated forum write → request admission → thread quota/lock check → conditional insert; moderation → transactional removal of related rows. Guest reading and signed-in forum boundaries remain separate.
6. Provider credential verification → user/provider-bound AES-GCM storage → fixed-origin operations → explicit tracker writes. Credentials do not enter snapshots.
7. Electron top-frame IPC → validated hash → isolated torrent process → capability-protected range response → actual HTML5 playback → stop/cleanup.

Baseline checks passed: 15 Node tests, 74 browser stories, typecheck and build. The dependency inventory reported 757 packages and no known advisories; `node_modules` was approximately 1.5 GB, client build 9.1 MB and embedded Worker 13 MB. Passing baseline tests did not cover the concurrency and backup failures found below.

## Important discoveries, ranked

| Priority           | Confirmed finding                                                                                                                                                | Evidence                                                                                                                                                          | Resolution / tradeoff                                                                                                                                                          |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| High               | Forum quotas were count-then-insert, allowing concurrent requests past admission limits.                                                                         | Twelve parallel thread requests all succeeded before the fix; expected five. The regression also exercises 45 parallel reply requests.                            | Conditional SQL admission in the insert makes SQLite/D1 serialization authoritative. It retains existing user limits, rather than inventing an application-wide traffic quota. |
| High correctness   | Identical concurrent sync writes could both be acknowledged as winners of one revision. A read after an unsuccessful write matched the winning payload.          | Eight identical version-zero writes produced eight successes. Afterward one succeeds and seven return 409.                                                        | `RETURNING version` proves success within the conditional write. Conflict reads happen only after failure.                                                                     |
| Medium             | Server sync accepted poisoned nested workspace data that reader consumers could not use safely.                                                                  | Nested annotations string returned 200 before the fix; now rejected with 400. Arbitrary timestamp objects and malformed nested addon resources are also rejected. | Reuse the browser's shared validator at the server boundary; bound UTF-8 bytes, not JavaScript character count.                                                                |
| Medium             | Legacy restoration could mutate part of a library before discovering an invalid later entry.                                                                     | Browser regression imports a valid first entry followed by a poisoned one and asserts no partial restoration.                                                     | Validate the entire file first; one indexed update preserves current device availability.                                                                                      |
| Medium             | Mochi could export a metadata backup larger than its own 1 MB restore ceiling.                                                                                   | A genuine exported 1,000-title backup over 1 MB failed restoration.                                                                                               | Consistent 10 MB export/import metadata bounds; file archives remain separately capped and validated.                                                                          |
| Medium             | Torrent stop/start could leave pending startup unresolved or let stale worker events affect a newer session. New range requests also canceled unrelated streams. | Controlled lifecycle regression plus actual concurrent seeded byte ranges.                                                                                        | Worker identity guards, explicit pending rejection, death invalidation and four bounded concurrent GET streams. Separate process is not an OS sandbox.                         |
| Medium performance | Merge scanned both libraries for every result, and queueing serialized all preceding tasks once per chapter.                                                     | Frozen before/after benchmarks below.                                                                                                                             | Map-indexed lookup and atomic batch enqueue; avoid repeated work rather than adding a cache/framework.                                                                         |
| Medium DX          | Drizzle history omitted the already applied hand-written workspace migration.                                                                                    | Existing SQL and schema contained three tables absent from the last tracked snapshot.                                                                             | Restore journal/snapshot metadata; `db:generate` now reports no schema changes. No deployed SQL or database data changed.                                                      |
| Low                | Thread deletion left subscription rows; canceled file commits could later overwrite paused tasks; repeated fresh manifest loads multiplied requests.             | Orphan-count, late-commit and eight-request singleflight regressions.                                                                                             | Transactional subscription removal, post-await abort guard and bounded per-endpoint manifest singleflight.                                                                     |
| Low                | Navigation cached identical HTML under multiple routes; build cache injection depended on fragile formatting. Long conflict titles overflowed the screen.        | Browser cache probe had four navigation keys; interaction scan failed eight theme/width combinations for the long title.                                          | One `/` shell, explicit checked build markers, and scoped conflict-title wrapping.                                                                                             |

Regression logs before correction are retained in the execution workspace. Tests remain in the repository. Unit identity headers represent a trusted-transport seam; they do not prove a hosted attacker can supply trusted identity headers.

The final interaction scan also caught two transient primary-button hover contrast failures in matcha/lavender. Primary foreground/background colors now change together, retaining transform motion without fading through an unreadable intermediate pair. Theme scans wait for navigation transitions and fonts to settle; the active-search scan separately exercises the hovered button.

## Changes and module boundaries

| Files / system                                                                                         | What changed and why                                                                                                                                                                                                                                                                 |
| ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `server/index.mjs`, `server/enhanced.mjs`                                                              | Atomic forum/rate/subscription admission, conditional lock/existence checks, related-row cleanup, atomic CAS acknowledgement, shared snapshot validation, UTF-8 payload bounds. Owner lookup is limited to session/admin routes; regular signed-in source reads avoid that DB query. |
| `shared/workspace.ts`, `shared/merge.ts`, `src/core/workspace.ts`                                      | One portable snapshot contract/validator and immutable merge; indexes replace repeated scans; own-key tombstone lookup handles prototype-like IDs; reading sessions keep maximum observed seconds and newest bounded history. Browser-only persistence remains in the client module. |
| `src/features/WorkspaceTools.tsx`, `Accounts.tsx`, `src/core/SyncService.tsx`                          | Whole-file legacy validation, consistent backup sizes, actionable sync preview, explicit full-device restore and sync-review notification after application. Buttons prevent duplicate in-flight review actions.                                                                     |
| `src/core/downloads.ts`, `Store.tsx`, `src/features/Manga.tsx`                                         | Atomic deduplicating batch enqueue, 1,000-task capacity, one durable enqueue checkpoint, coalesced progress with final writes, visible storage errors, abort-safe completion and cancellation when removing media.                                                                   |
| `src/features/FederatedSearch.tsx`, `src/providers/index.ts`, `Reader.tsx`                             | Six-request source budget, propagated AbortSignal, cancellation/replacement search and unmount cleanup; bounded remote EPUB/TXT transfer with 60-second timeout and post-await guards.                                                                                               |
| `server/manga-addons.mjs`                                                                              | Share concurrent manifest requests by endpoint, including fresh refreshes, with 64 pending/cache entries and cleanup on failure. Existing TTL and resource validation remain.                                                                                                        |
| `desktop/main.mjs`, `server/native/torrent*.mjs`, `scripts/prepare-native.mjs`, `desktop/package.json` | Exact top-frame/origin IPC boundary, recoverable worker lifecycle, bounded independent range streams, and shared schema copied into native runtime.                                                                                                                                  |
| `public/sw.js`, `scripts/build.mjs`, `src/styles.css`                                                  | Single navigation shell and resilient version/precache injection; long reviewed titles wrap within their panel. Offline APIs/auth/download ZIPs remain excluded from caching.                                                                                                        |
| `drizzle/meta/0002_snapshot.json`, `_journal.json`                                                     | Repair migration-generation history to match existing SQL; no new migration.                                                                                                                                                                                                         |
| `tests/*`, `scripts/benchmark-*`, `scripts/test-deterministic.mjs`, `.github/workflows/verify.yml`     | Failure-path regressions, real browser stories, portable fixture-only CI runner, frozen reference comparisons and commit-pinned/read-only CI.                                                                                                                                        |
| `README.md`, `CONTRIBUTING.md`, `VERIFICATION.md`, `docs/*`                                            | Accurate architecture/trust boundaries, contributor/testing instructions, tradeoff ADR, evidence and ranked product proposals.                                                                                                                                                       |

No production dependency was added. Queue capacity is explicitly capped at 1,000 tasks; saved oversized old queues load their first 1,000. Manifest refresh coalesces simultaneous work, so it does not promise independent network reads for every caller. Sequential catalogs trade some per-addon latency for a strict global client budget. Offline warming deliberately keeps all reader assets; removing large chunks without preserving offline readers would be a regression.

## Performance evidence

Recorded results and every sample live in [engineering-benchmarks.json](engineering-benchmarks.json). Run `npm run benchmark:compare` on an idle machine. Both versions use identical generated inputs, two warmups and ten measured runs, sequentially. Frozen references are benchmark-only copies from the baseline commit; ZIP users do not need private Git history.

The workspace workload uses fully overlapping minimal-metadata entries with changed video positions at 1,000 and 10,000 entries per device. The queue workload uses 1,000 chapters with repeated representative metadata while offline. Its localStorage is memory-backed to isolate synchronous serialization work; timings are not disk, network, reader frame-rate or whole-app startup results. Ten samples make P95 coarse and do not support P99, sustained throughput or peak-memory claims.

| Metric                                |      Before |    After | Reduction |
| ------------------------------------- | ----------: | -------: | --------: |
| Merge 1,000 entries/device, P50       |     8.02 ms |  1.12 ms |    86.00% |
| Merge 1,000 entries/device, P95       |     9.36 ms |  2.12 ms |    77.40% |
| Merge 10,000 entries/device, P50      |   760.49 ms |  9.74 ms |    98.72% |
| Merge 10,000 entries/device, P95      |   793.79 ms | 16.80 ms |    97.88% |
| Enqueue 1,000 chapters, P50           |   542.37 ms |  3.26 ms |    99.40% |
| Enqueue 1,000 chapters, P95           |   610.36 ms |  4.79 ms |    99.22% |
| Persistent queue checkpoints          |       1,000 |        1 |    99.90% |
| Serialized characters per queue batch | 407,593,485 |  814,671 |    99.80% |

The merge's lookup complexity changed from O(n × (n + m)) to O(n + m); only bounded history is sorted. The queue avoids 1,000 progressively larger checkpoints by committing once. This reduces work before considering browser storage latency or quota pressure. There is no claim that those ratios apply to complete reading journeys.

Other measured work reductions:

- Eight concurrent fresh manifest loads: **8 → 1** upstream fetch calls, counted by the regression's real fetch seam.
- Signed-in manga-registry read: **1 → 0** owner-related database calls, traced through the baseline/current Worker with a counted DB seam; no latency claim.
- Navigating `/`, `/guide`, `/accounts`, `/library`: **4 → 1** cached HTML shell copies, checked in browser CacheStorage and followed by offline reader reopening.

The earlier player benchmark in [performance.md](performance.md) remains separate historical evidence. Both players share Chromium decoding; it is not a benchmark victory over mpv/VLC. Large lazy PDF/HLS chunks and embedded static Worker assets are still build warnings/costs, not erased by these algorithmic changes.

The Vite build logs show initial application JS growing slightly from 280.09 kB to 281.91 kB (gzip 87.14 → 87.73 kB). These are rounded decimal build-log sizes, not an improvement claim. The added queue guards/batching and cancellation controls cost some client code; heavy reader engines remain lazy. No production dependency was added.

## Features delivered and strongest remaining ideas

Implemented: explainable conflict review, reviewed whole-workspace device handoff, cancellable source-budget search, and reliable large-library backup portability. These improve actual device/source journeys without adding a plugin execution runtime or synchronization framework.

The [ranked ten-feature roadmap](../roadmap.md) specifies user value, implementation, performance/security implications, difficulty, maintenance and success measures. The next highest-leverage products are verified offline trip packs and a reader-level addon contract laboratory. Content-addressed storage and durable edition anchors need workload evidence and migration design first.

## Verification and final adversarial review

See [VERIFICATION.md](../../VERIFICATION.md) for final command results and [testing.md](../testing.md) for reproducible boundaries. Before fixes, deliberately failing tests demonstrated concurrency, malformed-state, orphan, large-backup, manifest duplication, stale-worker and navigation-cache problems. After correction, regressions exercise actual implementations rather than recreated algorithms.

The skeptical final pass challenged false CAS success, simultaneous quota requests, prototype IDs, latest tombstones, growing session counters, canceled storage completion, compressed Content-Length semantics, stale native worker exit, full-device configuration loss, self-incompatible backup sizes, fragile service-worker build injection, missing migration metadata and very long title layouts. Confirmed problems were fixed and checked. No independent security certification, universal speed claim or absence-of-bottlenecks claim is made.

It also caught stale local verification: an explicitly started QA Worker kept an older embedded build after files were rebuilt. Playwright now refuses to reuse a running server, and the final affected stories were rerun with a fresh Worker. A direct HTML comparison established the stale-build mismatch before that correction; passing tests alone were insufficient evidence.

## Remaining debt and next steps

1. **Transactional local metadata:** Move metadata and file references into one IndexedDB transaction with versioned migration/recovery. Current backup file writes are transactional, but metadata setters and file storage do not form one atomic commit; browser storage can be evicted or fail quota.
2. **Sync scale and semantics:** Snapshot sync has a 900 KB ceiling, clock-based whole-entry arbitration, no configuration-entity tombstones and bounded history. Measure real libraries before incremental/field-revision sync; add explicit removal semantics before unioning addon settings.
3. **Abuse/resource budgets:** Conditional user write quotas now hold under concurrency. Public provider requests still consume host resources; use deployment traffic evidence for platform quotas and per-origin/provider budgets. Manifest singleflight does not cache every resource result.
4. **Module/state scope:** Split large reader/workspace orchestration components when the change reduces coupling. Measure global-context re-render cost with real reading sessions before replacing the store or adding another state library.
5. **Forum operations:** Report listing needs explicit pagination/bounds at larger scale; vote toggle semantics could benefit from an idempotent desired-state API. Add concurrency regressions before changing those contracts.
6. **Platform/security evidence:** Verify Firefox/Safari and real Android/iOS; complete signing/notarization and human screen-reader checks. Native process separation is not a filesystem/network OS sandbox. Hosted public-DNS enforcement belongs to the platform. Live private-account mutations require actual user-issued grants.
7. **Provider scope:** Stremio HTTP compatibility has codec/DRM/torrent/platform limits. Tachiyomi/Mihon APKs require source-contract ports. Kindle DRM and direct Anna's Archive/Z-Library acquisition are still unimplemented, explicitly labeled capabilities. Existing in-app manga ports and public-domain/DRM-free/OA readers are tested separately.
8. **Build/dependencies:** The dependency tree includes sizeable native/dev tooling and the Worker embeds static assets. Measure a split packaging/static delivery proposal before migrating. Keep reproducible offline support while reducing transfer/parse cost; validate on constrained devices.

## Five substantive engineering highlights

1. **Write-result proof instead of read-back inference.** Conditional SQL `RETURNING` makes quota admission and CAS winner acknowledgement atomic without introducing lock services or distributed coordination.
2. **Shared validation plus a pure indexed merge.** Trust boundaries use one nested contract; merge behavior is independently testable, immutable and linear in entry lookup, with explicit deletion/position/history rules.
3. **Bounded durable download work.** Atomic batch enqueue and coalesced progress avoid repeated serialization; final state and chapter markers are written after bytes, and late cancellation cannot claim completion.
4. **HTTP extensibility without foreign-code execution.** Stremio/manga contracts retain configured resources while enforcing shape, HTTPS, response bounds and exact image policies. Singleflight reduces duplicate manifest work without a new service.
5. **Capability-bound native streaming.** Top-frame IPC, separate worker session identity, random range-stream capabilities, backpressure and bounded independent seeks connect native torrents to the same reader without exposing a general shell or plugin interpreter.
