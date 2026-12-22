# Streaming player release gate

Generated 2026-12-22T21:18:54.705Z on win32 (v26.12.1, 13th Gen Intel(R) Core(TM) i7-1355U).

- Overall status: `PASS`
- Deterministic Node gate: @mochi/player-core release intelligence, subtitle engine, timeline/skip segments, playback state machine, and 1,000-seek/50-track-swap/19-episode-switch soak.

| Area | Result |
| --- | --- |
| Player-core unit suites | PASS (8 files) |
| Release parse / rank / fingerprint | 217.29 ms / 328.42 ms / 112.27 ms |
| Subtitle parse / lookup | 26.04 ms / 27.79 ms |
| Segments / state machine / soak | 20.86 ms / 28.92 ms / 0.91 ms |

No violations.
