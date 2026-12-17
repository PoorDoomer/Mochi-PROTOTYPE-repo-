# Prolonged reading session soak

Measured 2026-12-17T18:44:57.579Z on win32 (v22.22.2, Intel(R) Xeon(R) CPU E5-1620 v3 @ 3.50GHz).

720 page turns per bundled book through the real paginate/pageForOffset/pageAnchor code, with chapter jumps, back-tracking and a reopen every 120 turns that rebuilds the page from the stored textOffset checkpoint; no renderer, DOM, speech or wall-clock multi-hour run.

| Book | Bytes | Chapters | Pages | Turns | Chapter jumps | Back tracks | Reopens | Checkpoints | Resume drift |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| alice | 174311 | 12 | 40 | 720 | 7 | 17 | 6 | 721 | 0 |
| pride | 772386 | 61 | 184 | 720 | 7 | 17 | 6 | 721 | 0 |
| all | | | | 1440 | 14 | 34 | 12 | 1442 | 0 |

- Status: `OK` — every reopen rebuilt exactly the page that was saved.
- Wall time: 23 ms; heap delta 1.72 MB (single sample, GC not forced).
- Final checkpoints: alice {"page":39,"textOffset":165496}, pride {"page":59,"textOffset":239273}.

These are accelerated, in-process measurements on one development machine: no rendered reader, speech engine, real device or multi-hour wall-clock session is covered.
