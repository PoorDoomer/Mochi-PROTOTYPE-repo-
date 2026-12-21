# Head-to-head reader engine benchmark

Generated 2026-12-21T20:06:53.154Z on win32 (v26.12.1).

| Workload | Old/baseline | Mochi engine | Result |
| --- | ---: | ---: | ---: |
| 25,000-page lookup (4,000 probes) | 51.3485 ms linear scan | 0.5686 ms Fenwick index | **90.3× faster** |
| Open 64-page / 16.0 MB CBZ | 10.33 ms + 16.0 MB unpacked | 1.88 ms open; 25.66 ms first 3 pages | **5.5× faster open, central directory only** |
| Bytes decoded to read first 3 pages | 16.0 MB full archive | 768 KB (4.6899999999999995% of full) | **bounded by requested entries** |
| PrefetchBrain planning | — | 5.22 ms for 100k updates/plans | bounded O(1) |

Status: **PASS**
