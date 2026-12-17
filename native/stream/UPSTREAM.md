# Upstream component and license

`engine/memstorage.go`, `memstorage_test.go` and `memstorage_bench_test.go` are
derived from the MIT-licensed stremio-server-go repository:

https://github.com/M0Rf30/stremio-server-go/tree/b85b668ce8a02c7929bdb52dabf21bb1a2933b53/internal/engine

Copyright 2026 The stremio-server-go Authors. The original SPDX notices are
retained; [the license](THIRD-PARTY-LICENSE.txt) accompanies these files.
Mochi adds rejection of hostile metadata before piece-table allocation and
immediate eviction notifications. The host intentionally omits the upstream
capacity pointer to avoid its recursive cancelled-read path; read-window and
unverified-byte limits bound outstanding requests instead. Cache budgets still
apply. Verifier entry and teardown are synchronized, and callbacks never run
on cache close.

The complete-piece LRU, lazy recency heap, per-piece locks and eviction/refetch
protocol are retained with their tests. We do not copy the full engine manager,
API, FFmpeg pipeline, archive/NZB/FTP features, settings UI or credentials.

The BitTorrent implementation is `github.com/anacrolix/torrent`, pinned by
`go.mod` and `go.sum` with its transitive dependencies. This project does not
reimplement its wire protocol or claim to improve its decoder (it has none).
