# Head-to-head reader engine benchmark

Generated 2026-12-25T14:14:35.965Z on win32 (v26.12.1).

| Workload | Old/baseline | Mochi engine | Result |
| --- | ---: | ---: | ---: |
| 25,000-page lookup (4,000 probes) | 119.3999 ms linear scan | 1.5068 ms Fenwick index | **79.2× faster** |
| Open 64-page / 16.0 MB CBZ | 25.42 ms + 16.0 MB unpacked | 4.66 ms open; 65.37 ms first 3 pages | **5.5× faster open, central directory only** |
| Bytes decoded to read first 3 pages | 16.0 MB full archive | 768 KB (4.6899999999999995% of full) | **bounded by requested entries** |
| PrefetchBrain planning | — | 12.48 ms for 100k updates/plans | bounded O(1) |

Status: **PASS**
