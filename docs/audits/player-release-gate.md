# Streaming player release gate

Generated 2026-12-22T22:23:00.547Z on win32 (v26.12.1, 13th Gen Intel(R) Core(TM) i7-1355U).

- Overall status: `PASS`
- Deterministic Node gate: @mochi/player-core release intelligence, subtitle engine, timeline/skip segments, playback state machine, and 1,000-seek/50-track-swap/19-episode-switch soak.

| Area | Result |
| --- | --- |
| Player-core unit suites | PASS (8 files) |
| Release parse / rank / fingerprint | 214.06 ms / 262.5 ms / 102.98 ms |
| Subtitle parse / lookup | 21.13 ms / 26.78 ms |
| Segments / state machine / soak | 19.12 ms / 26.73 ms / 0.79 ms |

No violations.
