# Prolonged playback session soak

Measured 2026-12-17T17:38:21.243Z on win32 (v22.22.2, Intel(R) Xeon(R) CPU E5-1620 v3 @ 3.50GHz).

Accelerated simulated clock: 4 simulated hours at 5-second ticks against the real PlaybackSession via esbuild, mock media element, deterministic stalls/seeks/audio/quality/source switches; no wall-clock endurance, decoder, GPU or OS audio device measurement.

| Scenario | Operations | Result |
| --- | --- | --- |
| Simulated playback | 4 h, 2880 ticks of 5 s | 38.2 ms wall clock (9.55 ms per simulated hour) |
| Stalls | 77 waiting/playing transitions | watchdog timers cleared; peak armed timers 1 |
| Seeks | 54 seeking/seeked cycles | position checkpoints 2936 |
| Audio switches | 99 | selected track stayed enabled after each switch |
| Quality switches | 47 | profile applied to the session |
| Source switches | 4 sessions disposed and reopened | resume position equal to previous checkpoint |
| Listeners after dispose | video 0, audioTracks 0, window 0, document 0 | peak video 14, audioTracks 3 |
| Timers after dispose | 0 pending | peak 1 |
| Object URLs | created 0, revoked 0 | playback creates none |
| Metrics event log | max 43 | bounded at 64 |
| Final checkpoint | [1990,3600] | expected [1990,3600] |
| Heap delta | 3.33 MB | single sample, GC not forced |

Reading sessions use the same accelerated approach in `scripts/soak-reading.mjs` (see `docs/audits/reading-soak.md`); this run covers playback only.

These are simulated, in-process measurements on one development machine: no decoder, GPU, sound device, real phone or multi-hour wall-clock run is covered.
