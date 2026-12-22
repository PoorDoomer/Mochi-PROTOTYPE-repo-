# Reader performance & soak release gate

Generated 2026-12-22T21:18:57.445Z on win32 (v26.12.1, 13th Gen Intel(R) Core(TM) i7-1355U).

- Overall status: `PASS`
- Deterministic Node gate: virtual reader window/prefetch/spread/comic URL soak over real pure helpers, accelerated reading/playback soaks, and committed realistic browser benchmark gate evidence. Use --benchmark to re-run the 240-page browser benchmark with gates enabled.

| Area | Result |
| --- | --- |
| Paged virtual soak | 15000 turns, max prefetch 4 |
| Vertical/webtoon virtual soak | 30000 shifts, max mounted window 9 |
| Text resume soak | 5000 turns, 0 drift |
| Comic object-URL soak | 5043 created, 5038 revoked, max live 6 |
| Reading soak evidence | OK · 1440 turns · drift 0 |
| Playback soak evidence | leaked listeners 0 · pending timers 0 · final checkpoint true |
| Browser benchmark evidence | realistic · 2 sample(s) · gate PASS |
| Head-to-head engine benchmark | PASS · Fenwick lookup 90.9× faster · streaming ZIP open 0.87 ms vs 11.08 ms full unpack · 4.7% bytes read |

No violations.
