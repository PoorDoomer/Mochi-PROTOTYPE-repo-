# Streaming player release gate

Generated 2026-12-25T14:14:04.884Z on win32 (v26.12.1, 13th Gen Intel(R) Core(TM) i7-1355U).

- Overall status: `PASS`
- Deterministic Node gate: @mochi/player-core release intelligence, subtitle engine, timeline/skip segments, playback state machine, and 1,000-seek/50-track-swap/19-episode-switch soak.

| Area | Result |
| --- | --- |
| Player-core unit suites | PASS (8 files) |
| Release parse / rank / fingerprint | 490.55 ms / 529.34 ms / 166.97 ms |
| Subtitle parse / lookup | 44.32 ms / 50.41 ms |
| Segments / state machine / soak | 39.97 ms / 43.81 ms / 1.51 ms |

No violations.
