# Offline storage duplication measurement

Measured 2026-12-17T17:28:31.727Z on win32 (v22.22.2, Intel(R) Xeon(R) CPU E5-1620 v3 @ 3.50GHz).

Repo fixtures + synthetic comic volumes written through createContentStore (memory backend, SHA-256 Web Crypto); latency is per-put wall clock in Node, memory is peak process heap/RSS during import.

| Scenario | Items | Logical bytes (MB) | Stored bytes (MB) | Saved bytes (MB) | Share ratio | Import latency | Peak heap |
| --- | --- | --- | --- | --- | --- | --- | --- |
| unique-library | 58 | 3.38 | 3.38 | 0.00 | 0.0% | 85.9 ms (p95 3.3 ms) | 9.9 MB |
| reimported-library | 116 | 6.76 | 3.38 | 3.38 | 50.0% | 141.9 ms (p95 2.63 ms) | 10.1 MB |
| edition-shared-pages | 58 | 3.38 | 1.50 | 1.88 | 55.5% | 55.3 ms (p95 2.22 ms) | 10.1 MB |
| reimported-and-shared | 116 | 6.76 | 1.50 | 5.25 | 77.8% | 141.7 ms (p95 2.26 ms) | 10.2 MB |

## Reading

- `unique-library`: a library with no repeated files or pages — duplication is negligible, so the vault stays behind an opt-in flag for this case and the legacy per-file store behaves identically.
- `reimported-library`: importing the same fixtures twice, the ordinary "download it again" case — 3541955 bytes saved (50.0%).
- `edition-shared-pages`: three editions reprinting twelve identical pages each — 55.5% saved.
- `reimported-and-shared`: the worst realistic duplication — 77.8% saved.

Hashing is charged to import latency: see `import.totalMs` / ms-per-MB above.
These are synthetic Node measurements with an in-memory store; real device
storage quotas, IndexedDB transaction cost and eviction behaviour are not
covered here.
