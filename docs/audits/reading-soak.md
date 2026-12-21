# Prolonged reading session soak

Measured 2026-12-21T20:06:52.058Z on win32 (v26.12.1, 13th Gen Intel(R) Core(TM) i7-1355U).

720 page turns per bundled book through the real paginate/pageForOffset/pageAnchor code, with chapter jumps, back-tracking and a reopen every 120 turns that rebuilds the page from the stored textOffset checkpoint; no renderer, DOM, speech or wall-clock multi-hour run.

| Book | Bytes | Chapters | Pages | Turns | Chapter jumps | Back tracks | Reopens | Checkpoints | Resume drift |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| alice | 174311 | 12 | 40 | 720 | 7 | 17 | 6 | 721 | 0 |
| pride | 772386 | 61 | 184 | 720 | 7 | 17 | 6 | 721 | 0 |
| all | | | | 1440 | 14 | 34 | 12 | 1442 | 0 |

- Status: `OK` — every reopen rebuilt exactly the page that was saved.
- Wall time: 13.8 ms; heap delta 1.96 MB (single sample, GC not forced).
- Final checkpoints: alice {"page":39,"textOffset":165496}, pride {"page":59,"textOffset":239273}.

These are accelerated, in-process measurements on one development machine: no rendered reader, speech engine, real device or multi-hour wall-clock session is covered.
