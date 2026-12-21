# Head-to-head reader engine benchmark

Generated 2026-12-21T23:47:40.403Z on win32 (v26.12.1).

| Workload | Old/baseline | Mochi engine | Result |
| --- | ---: | ---: | ---: |
| 25,000-page lookup (4,000 probes) | 42.2018 ms linear scan | 0.4869 ms Fenwick index | **86.7× faster** |
| Open 64-page / 16.0 MB CBZ | 8.5 ms + 16.0 MB unpacked | 0.92 ms open; 14.69 ms first 3 pages | **9.2× faster open, central directory only** |
| Bytes decoded to read first 3 pages | 16.0 MB full archive | 768 KB (4.6899999999999995% of full) | **bounded by requested entries** |
| PrefetchBrain planning | — | 5.54 ms for 100k updates/plans | bounded O(1) |

Status: **PASS**
