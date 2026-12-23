# Head-to-head reader engine benchmark

Generated 2026-12-23T15:56:59.542Z on win32 (v26.12.1).

| Workload | Old/baseline | Mochi engine | Result |
| --- | ---: | ---: | ---: |
| 25,000-page lookup (4,000 probes) | 63.1777 ms linear scan | 0.7483 ms Fenwick index | **84.4× faster** |
| Open 64-page / 16.0 MB CBZ | 9.54 ms + 16.0 MB unpacked | 0.78 ms open; 15.28 ms first 3 pages | **12.2× faster open, central directory only** |
| Bytes decoded to read first 3 pages | 16.0 MB full archive | 768 KB (4.6899999999999995% of full) | **bounded by requested entries** |
| PrefetchBrain planning | — | 5.47 ms for 100k updates/plans | bounded O(1) |

Status: **PASS**
