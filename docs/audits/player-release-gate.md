# Streaming player release gate

Generated 2026-12-22T12:00:36.467Z on win32 (v26.12.1, 13th Gen Intel(R) Core(TM) i7-1355U).

- Overall status: `PASS`
- Deterministic Node gate: @mochi/player-core release intelligence, subtitle engine, timeline/skip segments, playback state machine, and 1,000-seek/50-track-swap/19-episode-switch soak.

| Area | Result |
| --- | --- |
| Player-core unit suites | PASS (8 files) |
| Release parse / rank / fingerprint | 390.25 ms / 447.77 ms / 139.67 ms |
| Subtitle parse / lookup | 48.19 ms / 42.35 ms |
| Segments / state machine / soak | 31.3 ms / 38.28 ms / 1.11 ms |

No violations.
