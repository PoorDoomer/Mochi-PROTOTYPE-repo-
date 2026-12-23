# Streaming player release gate

Generated 2026-12-23T15:53:15.089Z on win32 (v26.12.1, 13th Gen Intel(R) Core(TM) i7-1355U).

- Overall status: `PASS`
- Deterministic Node gate: @mochi/player-core release intelligence, subtitle engine, timeline/skip segments, playback state machine, and 1,000-seek/50-track-swap/19-episode-switch soak.

| Area | Result |
| --- | --- |
| Player-core unit suites | PASS (8 files) |
| Release parse / rank / fingerprint | 127.93 ms / 160.06 ms / 56.82 ms |
| Subtitle parse / lookup | 14.57 ms / 13.32 ms |
| Segments / state machine / soak | 11.98 ms / 18.33 ms / 0.83 ms |

No violations.
