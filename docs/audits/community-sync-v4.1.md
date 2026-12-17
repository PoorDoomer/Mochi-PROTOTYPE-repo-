# Cross-device forum, moderation and synchronization (v4.1, item 5)

Delivered by the addons/community node. Deterministic SQLite/Worker tests are
the evidence; no hosted account, real signed-in session or second physical
device was used.

## Gap found before this wave

Existing coverage (`tests/workspace-merge.test.mjs`, `tests/worker-invariants.test.mjs`,
`tests/product-sources.test.mjs`, `tests/local-runtime.test.mjs`,
`tests/e2e/workspace.spec.ts`) exercised the merge function, concurrent CAS
writes, single-use pairing codes and comment author rules separately. There was
no end-to-end two-device story through `POST /api/sync` that showed the 409
review and the merge result (positions, annotations, collections, history), no
removal/uninstall tombstone matrix across devices, no report → moderation queue
→ resolve/delete path with privilege checks, no paired-device session expiry and
no direct edit/delete matrix for `changeComment`.

## Added coverage

`tests/community-sync.test.mjs` (4 tests, all through the real worker routes):

1. **Two-device sync**: device A writes revision 1; device B writes revision 2
   from revision 1; device A (stale revision 1) gets **HTTP 409** with the exact
   error `"Another device updated this workspace."`, the current version and the
   remote snapshot; `reviewSnapshots` reports 1 position conflict and names the
   title; `mergeSnapshots(..., "local" | "remote")` chooses the position either
   way; the merged write (revision 2) returns **200 → version 3**; the final
   snapshot keeps all three annotations, both collections, both readings
   sessions (max observed seconds 180 for `h1`), the added title and the chosen
   position.
2. **Removal and uninstall tombstones**: a removed entry and a deleted
   annotation (`deleted["annotation:n1"]`) plus uninstalled Stremio and manga
   addons merge without resurrection; deletion tombstones are carried and synced
   to the other device; a title re-added after the tombstone timestamp survives
   the next merge; configuration entities stay local per
   `docs/decisions/0001-workspace-boundary.md`.
3. **Forum moderation queue**: guest can read a room (no `author_id` leaked) but
   cannot report (401); a short reason is refused (400); a member report lands
   in `GET /api/admin` (owner only — guests and members get 403) with thread
   title and reason; a member cannot resolve (403); the owner resolves (queue
   drains), locks (replies rejected 403 and the lock is visible to the other
   device), unlocks (reply 201) and deletes (room 404, replies and reports
   removed); an unknown moderation action fails (400).
4. **Pairing and sessions**: the `/api/forum…` allow-list contains only forum
   routes and `/api/pair/{redeem,logout}`; minting requires the signed-in site
   origin (403 otherwise); a code redeems once (replay 401) and yields a
   forum-only session without email/admin fields; the paired device can post and
   cannot edit someone else's scope (403); `/api/session`, `/api/sync` and
   `/api/admin` refuse the device token (no identity, no admin); an unknown
   token and an expired session both return 401 with
   `"Your community session expired. Connect again."`.

`tests/product-sources.test.mjs` — new test *"comment edits and deletes stay
author-only inside open discussion rooms"*: author-only edit/delete, guest
(null user) rejected, other reader 403, other room/work 403 with the row
unchanged, unknown id 403, invalid action and too-short body rejected, locked
room 403 for both edit and delete, unlock restores edit, delete leaves no
comment and a later edit is refused.

Existing `tests/worker-invariants.test.mjs` continues to cover concurrent CAS
writes, rate limits, subscription cleanup, pairing origin/revocation and
comment privacy through `worker.fetch`; nothing there was duplicated.

## Browser specs

`tests/e2e/workspace.spec.ts` already contains the two-context story
*"signed-in sync merges devices and preserves private access"* (conflict
"Keep this device's positions" → "Workspace synced", second browser context
"Use the other device's positions" → library has the imported book). See the
node report in `docs/audits/checklist-v4.1-report.md` for whether the browser
run executed in this checkout.

## Honest limits

- No hosted account, real signed-in OAuth session, second physical device or
  concurrent real network latency was used; the 409 path is deterministic.
- The Worker tests use Miniflare/SQLite; D1 behaviour under production load and
  multi-region replication is not measured.
- Forum rate limiting (30 writes/minute) and the 5 outstanding pairing codes are
  exercised in `worker-invariants`/this test only as sequential or local races.
