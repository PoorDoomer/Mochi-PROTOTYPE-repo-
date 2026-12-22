# Head-to-head reader engine benchmark

Generated 2026-12-22T21:18:57.365Z on win32 (v26.12.1).

| Workload | Old/baseline | Mochi engine | Result |
| --- | ---: | ---: | ---: |
| 25,000-page lookup (4,000 probes) | 69.8032 ms linear scan | 0.7678 ms Fenwick index | **90.9× faster** |
| Open 64-page / 16.0 MB CBZ | 11.08 ms + 16.0 MB unpacked | 0.87 ms open; 22.47 ms first 3 pages | **12.7× faster open, central directory only** |
| Bytes decoded to read first 3 pages | 16.0 MB full archive | 768 KB (4.6899999999999995% of full) | **bounded by requested entries** |
| PrefetchBrain planning | — | 6.14 ms for 100k updates/plans | bounded O(1) |

Status: **PASS**
