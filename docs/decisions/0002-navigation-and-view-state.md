# ADR 0002: Visits own temporary views; URLs own shareable filters

Status: accepted, 2026-10-11.

The previous pathname-only router discarded manga results on title navigation. Library filters and pagination lived in component state, and returning from readers created another visit rather than returning to the original list.

Each history entry now has a stable visit key, URL, depth, scroll checkpoint and a bounded breadcrumb trail. `useViewState` retains committed view state in a tab-local LRU of 48 visits; it does not sync or store result payloads in localStorage. `useUrlState` serializes library/discovery/forum filters with `replaceState`, keeping typing out of the Back stack. Manga and federated searches write committed queries to the URL; unfinished drafts belong to the visit. Refresh refetches remote results, while durable files, preferences and per-chapter progress keep their existing storage owners.

Edition details use a same-URL overlay entry. Back dismisses it and Forward restores it; opening a reader replaces the overlay entry with one real destination. Other dialogs use transient entries and navigation consumes them. A shared focus scope handles visible controls, nested Escape/Tab behavior and focus return without scrolling.

List scroll is checkpointed before departure. A ResizeObserver waits for sufficient real content height, without arbitrary delays; user input cancels a pending restoration. Overlay scrolling cannot rewrite the list checkpoint. Readers restore their own page position instead of competing with document scroll restoration. A reader's chapter-list return distance survives more than 32 chapter switches; title Back skips reader entries to avoid a resume/deep-link loop.

Tradeoffs: result caching is bounded and lasts only for this tab session. The 49th visit can evict the first and cause a refetch from its URL. Browser restart does not preserve fetched results or drafts. Provider results intentionally refresh on a full page reload; sources may have changed. History metadata is browser-controlled UI context, never an authorization source. A new tab has no originating list and uses an explicit fallback.

Invariants are tested through real browser interactions in Chromium at five widths, Firefox and WebKit. Controlled API/image failures are fixtures; live-source stories and service-worker/offline stories remain separate.

The skip link focuses the main landmark without creating a native hash-history entry. Focus movement must not replace a visit or discard its origin metadata. This keyboard path is part of the connected search/reader regression.

Reader image readiness follows chapter/page/URL identity. A passive effect must not reset an already completed cached load. A different image resource mounts fresh state, while retry resets loading before replacing the image. The event-ordering regression holds later network delivery to prevent it from masking the early-load race; separate real-source and offline checks await actual decoding and removal of the loading placeholder.

Selected video episodes are a destination rather than a typing/filter draft: they create distinct URL visits, so Back/Forward selects the previous episode and each reader restores that episode’s checkpoint. The reader’s contextual Back skips episode visits to return to its browsing origin.
