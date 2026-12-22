# Ranked product opportunities

These are engineering proposals for Mochi's readers, local library and HTTP addon contracts, with implementation status reconciled against current code and tests as of 2026-12-22. Scores are subjective priorities, not competitor benchmarks. Each criterion is 1–5; rank uses user impact × 2 plus originality, feasibility and engineering elegance, with impact breaking ties. Nothing here is claimed to be an industry first. Status is not a 5.0 release claim: see [VERIFICATION.md](../VERIFICATION.md) and the [5.0 readiness audit](audits/mochi-5.0-readiness-audit.md) for release gates and known gaps.

| Rank | Capability                           | Impact | Originality | Feasibility | Elegance | Weighted total | State                               |
| ---- | ------------------------------------ | -----: | ----------: | ----------: | -------: | -------------: | ----------------------------------- |
| 1    | Reviewed workspace handoff           |      5 |           3 |           5 |        5 |             23 | Implemented                         |
| 2    | Explainable device conflicts         |      5 |           3 |           5 |        5 |             23 | Implemented                         |
| 3    | Cancellable source-budget search     |      5 |           3 |           5 |        4 |             22 | Implemented                         |
| 4    | Trip packs with readiness proof      |      5 |           4 |           3 |        4 |             21 | Proposed                            |
| 5    | Addon contract laboratory            |      4 |           4 |           4 |        5 |             21 | Partial; SDK + CLI probe exists     |
| 6    | Paper citation trail                 |      4 |           4 |           4 |        4 |             20 | Partial; PDF citation portals exist |
| 7    | Source continuity maps               |      5 |           4 |           2 |        3 |             19 | Partial; edition finder/links exist |
| 8    | Content-addressed offline vault      |      4 |           4 |           3 |        4 |             19 | Implemented                         |
| 9    | Durable reader anchors               |      5 |           4 |           2 |        3 |             19 | Implemented                         |
| 10   | Capability-scoped private connectors |      4 |           3 |           3 |        4 |             18 | Partial; encrypted vault exists     |

## 1. Reviewed workspace handoff

**What / value:** A new device retrieves a signed-in workspace, reviews it, then restores library metadata, addon configurations, saved searches, appearance and goals with one explicit action. Users avoid rebuilding a personalized installation. It fits the existing snapshot contract and is distinctive through the breadth of the handoff and an explicit preview.

**Implementation:** `WorkspaceTools` validates the remote snapshot, applies metadata, recomputes offline availability from this device's IndexedDB inventory, and records the reviewed revision. This action makes no cloud write. The separate merge actions preserve this device's source configuration, avoiding accidental resurrection of uninstalled addons without entity tombstones.

**Performance / security:** Linear inventory/entry work; no downloaded-byte transfer or vault-secret export. Cloud snapshots retain the 900 KB limit. Configured addon URLs can contain private keys. Metadata replacement is stated beside the button. Cross-store localStorage/IndexedDB atomicity remains a limitation.

**Difficulty / maintenance:** Low / low, using the shared validator. **Success:** desktop/mobile restoration reproduces saved searches, addon settings and goals; cloud revision and POST count remain unchanged. Real Worker/D1 browser tests now verify this.

## 2. Explainable device conflicts

**What / value:** Before merging, show title additions, removals and the number of conflicting reading positions, with a bounded list of affected titles. Users can understand what their choice changes rather than approving an opaque sync.

**Implementation:** Pure `reviewSnapshots` derives the review from the same indexed merge used to apply it. The user chooses positions and appearance; annotations, collections and history merge. Deletion tombstones and growing session counters have explicit rules. A concurrent cloud edit returns a new review through HTTP 409.

**Performance / security:** O(n + m) entry lookup; at most 20 conflict titles render. Shared validation rejects poisoned nested snapshots. The review is local computation; no new endpoint or secret handling. Clock skew and whole-entry timestamp conflicts are documented, rather than claiming CRDT semantics.

**Difficulty / maintenance:** Low / low. **Success:** identical concurrent writes have one winner, review counts match applied changes, choices preserve the selected position, and long titles fit all four themes at both tested widths. Regression and browser tests cover these invariants.

## 3. Cancellable source-budget search

**What / value:** Search installed sources progressively, cancel immediately, or replace the query while slow sources are outstanding. This directly addresses addon-heavy installations and unstable mobile networks.

**Implementation:** Six workers consume provider jobs. A Stremio job queries its eligible catalogs sequentially so the request budget is not multiplied inside the job. One AbortController reaches every client request; generation guards exclude stale results. Completed results survive cancellation.

**Performance / security:** At most six active client requests for this search; provider contracts retain their server-side limits. Browser abort does not guarantee that an already dispatched upstream Worker request stops. No addon executable code is introduced. The tradeoff is slower completion for an addon with many catalogs.

**Difficulty / maintenance:** Low / low. **Success:** with 20 installed test addons, peak outstanding requests stays ≤6, cancellation aborts them, and a replacement search works. Browser tests verify the actual request lifecycle.

## 4. Trip packs with readiness proof

**What / value:** Select a collection and a byte budget, download the next chapters/books, then get a verified “ready offline” result. A pack should prove completeness, rather than infer it from a queue checkmark. Travelers and commuters care about missing pages precisely when they cannot recover them.

**Implementation:** Build a deterministic pack plan from existing queue contracts. Check IndexedDB bytes and chapter completion markers after each bounded batch, warm the reader shell, and record a manifest of verified items. Resume incomplete plans idempotently; run an offline-opening check before marking ready.

**Performance / security:** Reuse two-image chapter concurrency and current transfer limits; estimate quota before starting and stop on storage failure. Keep credentials out of manifests. Hashes prove bytes match the saved plan, not that a remote publisher is trustworthy.

**Difficulty / maintenance:** Medium / medium, particularly provider expiry and storage eviction. **Success:** zero false-ready packs in interrupted/quota-exhausted tests, measured missing-page rate, and successful offline first-open for every declared item.

## 5. Addon contract laboratory

**What / value:** A developer submits a manifest and runs search → details → chapters → decoded page → download → offline resume as one diagnostic story. Users see evidence about an addon before depending on it. The SDK already validates manifests; this adds reader-level behavior and resource provenance.

**Current state:** Partial. The standalone SDK includes an offline CLI probe (`sdk/manga-addon/probe.mjs`, `npm run addon:probe`, `tests/addon-probe.test.mjs`) that reports timings, MIME/shape violations, expired-image recovery and failure steps as JSON. The reader-level laboratory UI/provenance story remains proposed.

**Implementation:** Extend the standalone SDK with a reader-level interactive laboratory and an isolated Playwright story on top of the existing probe. Keep probes opt-in for third-party endpoints.

**Performance / security:** Limit titles, pages, bytes and concurrency; use production URL policy and exact image host declarations. Never run addon JavaScript. Store sanitized diagnostics without private configured query strings.

**Difficulty / maintenance:** Medium / medium; providers change frequently. **Success:** broken manifest/resource examples fail at the correct step, working addons complete offline resume, and contributor setup requires no Mochi-specific framework knowledge.

## 6. Paper citation trail

**What / value:** Follow references from a paper into a local reading trail, preserving DOI provenance and showing which referenced works have open-access files. This removes repetitive metadata copying for research reading.

**Current state:** Partial. PDF in-document citation/figure/table/equation portals and DOI metadata resolution plus BibTeX/RIS/Zotero import/export exist (`src/core/reader/pdf-references.ts`, `src/features/ProviderHub.tsx`, `tests/reader-epub-pdf.test.mjs`, `tests/e2e/reader-parity.spec.ts`). A cross-paper reference trail graph with per-reference resolution and provenance remains proposed.

**Implementation:** Resolve structured DOI references with Crossref/OpenAlex, cache by DOI, allow user-approved bibliography import, and present a bounded local graph/list. Opening a node reuses Mochi's existing paper reader and annotations. Do not pretend unstructured PDF extraction is authoritative.

**Performance / security:** Batch/deduplicate lookups with concurrency and response limits; cache failures briefly. Keep personal trails local unless the user enables sync. Public metadata has provenance and may be incomplete; OA URLs pass the existing HTTPS policy.

**Difficulty / maintenance:** Medium / medium, driven by metadata quality and API changes. **Success:** valid reference-resolution rate, requests per resolved DOI, and time to open a referenced OA paper compared with manual lookup.

## 7. Source continuity maps

**What / value:** When a manga source disappears, propose a matching edition/chapter on another installed source and retain the discussion/work identity. Users avoid losing their place, while reviewing ambiguous translations or numbering.

**Current state:** Partial. Exact-edition search and explicit `editionLinks` exist, and canonical work identity keeps discussions attached across editions (`src/features/MangaEditionFinder.tsx`, `shared/media-identity.ts`, `src/features/Details.tsx`). Cross-source chapter mapping, candidate scoring and saved mapping provenance remain proposed.

**Implementation:** Combine explicit tracker IDs with chapter number/title and optional local page fingerprints. Generate bounded candidates; require approval when identity or chapter mapping is uncertain. Save mapping provenance independently from edition progress.

**Performance / security:** Cache approved mappings and cap candidate requests; do not download entire series to match them. A matching title alone cannot prove equivalence. Source permissions and image policies still apply.

**Difficulty / maintenance:** High / high because editions and chapter numbering diverge. **Success:** approved mapping accuracy, false-match rate, and recovery time after an unavailable source. Start with explicit canonical IDs before heuristics.

## 8. Content-addressed offline vault

**What / value:** Repeated imports or identical chapter pages across editions share bytes while preserving independent positions and metadata. This could make constrained-device storage substantially more useful.

**Current state:** Implemented. OPFS is the primary content-addressed offline tier with SHA-256 deduplication, serialized index writes, IndexedDB/vault fallback and bounded migration/reconciliation tests (`src/core/contentStore.ts`, `src/core/reader/opfs-store.ts`, `tests/content-store.test.mjs`, `npm run benchmark:offline-dedup`). Deduplication is per device/user; see the current limits in [before/after](audits/mochi-before-after.md).

**Implementation:** Hash blobs in a worker, store content by digest, and keep edition-to-content references in transactional IndexedDB. Use reference counts with a recoverable mark/sweep reconciliation. Migrate incrementally after measuring actual duplication.

**Performance / security:** Hashing costs CPU and memory bandwidth; avoid reading a large blob twice and benchmark representative devices. Never deduplicate across users/servers, which could reveal possession. Migration must not delete the last reference or claim unavailable files are offline.

**Difficulty / maintenance:** Medium–high / medium–high due to crash recovery and migration. **Success:** actual bytes saved, import latency, peak working memory and zero lost blobs in interrupted migration tests. Do not implement before duplication evidence justifies it.

## 9. Durable reader anchors

**What / value:** Notes and resume positions survive a revised DRM-free edition. EPUB spine identifiers plus short text context, PDF page/text context and comic image fingerprints make position portability more robust than a page number alone.

**Current state:** Implemented for EPUB text anchors, PDF text anchors and comic image fingerprints (`src/core/anchors.ts`, `src/core/reader/epub-cfi.ts`, `tests/reader-anchors.test.mjs`). Uncertain matches require approval, numerical positions remain fallbacks, and passage text stays out of sync/backups unless the reader opts in.

**Implementation:** Add versioned, format-specific anchors; search a bounded neighborhood first, then a cached index. Present uncertain matches for approval. Keep existing numerical positions as fallbacks and migrate lazily when a file opens.

**Performance / security:** Build indexes off the main thread and only for opened files. Anchor text is private reading data; include it only in explicitly enabled sync/backups. Sanitization remains necessary regardless of anchor matching.

**Difficulty / maintenance:** High / high across file formats. **Success:** match precision on revised fixtures, bounded recovery latency, and no silent jump for ambiguous repeated passages. Begin with EPUB, where semantic anchors are strongest.

## 10. Capability-scoped private connectors

**What / value:** Each connected account advertises exact read/import/write operations, with a preview before tracker writes and clear revocation. Users understand what an integration can do instead of granting a vaguely universal connection.

**Current state:** Partial. AES-GCM credential storage, fixed-origin MAL/AniList/Zotero/OPDS adapters, token verification and explicit disconnect exist (`server/integrations.mjs`, `src/features/TrackerConnections.tsx`). Per-operation capability records, write previews and scoped revocation remain proposed.

**Implementation:** Extend the existing encrypted vault and fixed-origin adapters with declarative capability records, operation previews and scoped provider tokens where supported. Validate connector request/response contracts; revoke the stored credential and local capability together.

**Performance / security:** Avoid verification round trips on every capability listing; refresh provider state explicitly. Credentials remain user-bound AES-GCM records and never enter snapshots. Unsupported provider scopes must be labeled honestly. Do not accept arbitrary code as a connector.

**Difficulty / maintenance:** Medium / medium–high due to provider OAuth requirements. **Success:** correct capability displays, revoked-token denial, explicit write preview accuracy, and no cross-account credential access. Live private-account tests require user-issued provider credentials.
