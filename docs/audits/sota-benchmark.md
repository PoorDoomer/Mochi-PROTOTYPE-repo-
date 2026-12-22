# Head-to-head reader engine benchmark

Generated 2026-12-22T22:23:02.706Z on win32 (v26.12.1).

| Workload | Old/baseline | Mochi engine | Result |
| --- | ---: | ---: | ---: |
| 25,000-page lookup (4,000 probes) | 62.8813 ms linear scan | 0.7076 ms Fenwick index | **88.9× faster** |
| Open 64-page / 16.0 MB CBZ | 10.33 ms + 16.0 MB unpacked | 0.8 ms open; 17.7 ms first 3 pages | **12.9× faster open, central directory only** |
| Bytes decoded to read first 3 pages | 16.0 MB full archive | 768 KB (4.6899999999999995% of full) | **bounded by requested entries** |
| PrefetchBrain planning | — | 6.26 ms for 100k updates/plans | bounded O(1) |

Status: **PASS**
