# Mochi player core — head-to-head benchmark

Generated 2026-12-22T12:00:36.371Z on win32 (v26.12.1).

| Workload | Result | Target |
| --- | ---: | ---: |
| Release parse (20000 streams) | 390.25 ms (19.51 µs/stream) | ≤ 500 ms |
| Release ranking (50×500 releases) | 447.77 ms | ≤ 600 ms |
| Release fingerprint (5,000) | 139.67 ms | ≤ 500 ms |
| Subtitle parse (5000 cues SRT) | 48.19 ms | ≤ 120 ms |
| Active cue lookup (100000 probes) | 42.35 ms (0.423 µs/call) | ≤ 300 ms |
| Dual subtitle compose (20,000) | 24.54 ms | ≤ 250 ms |
| Segment / skip evaluation (200,000) | 31.3 ms | ≤ 150 ms |
| State machine (500004 transitions) | 38.28 ms (0.077 µs/call) | ≤ 450 ms |
| Soak (1,000 seeks / 50 swaps / 19 episodes) | 1.11 ms | ≤ 250 ms |

Status: **PASS**
