# ADR 0001: One validated snapshot boundary and explicit device decisions

Status: accepted, 2026-10-11.

Mochi stores local metadata and optionally synchronizes a whole versioned snapshot. Previously browser restoration validated nested structures while the server accepted a superficially shaped object. The merge also scanned both entry arrays for every result, making lookup work quadratic.

Keep the snapshot contract/validator in `shared/workspace.ts` and the immutable indexed merge in `shared/merge.ts`. Browser imports and server sync admission use the same validator. Type-only imports add no browser dependency to the Worker. A conditional SQL statement's `RETURNING` row is the only evidence of CAS success; a later read cannot reliably establish who won.

Metadata stays capped at 900 KB per cloud snapshot. User backups allow 10 MB metadata and separately bounded files. Entry lookup is O(n + m); bounded reading history is sorted and truncated to its newest 2,000 sessions. Session IDs originate on one device, so taking the maximum observed seconds preserves the growing counter. Tombstones use own-key lookup to support arbitrary media IDs safely.

Merge choices select positions and appearance while retaining local addon/source configuration. Configuration entities lack deletion tombstones; automatically unioning them would resurrect uninstalled sources. A separate, explicitly labeled reviewed-device restore replaces the full metadata configuration and does not write to the cloud. Download availability is derived from bytes on the receiving device.

This is simpler than introducing a CRDT/event log without demonstrated need. Tradeoffs remain: clock skew can affect timestamp arbitration, whole-entry merges can lose independent field edits, snapshots have a size ceiling, and localStorage plus IndexedDB are not one transaction. If those limitations become material, add field revisions/entity tombstones and a transactional metadata store with a measured migration; do not imply they are already solved.
