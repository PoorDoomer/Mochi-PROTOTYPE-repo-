# Mochi player core — head-to-head benchmark

Generated 2026-12-23T15:53:15.073Z on win32 (v26.12.1).

| Workload | Result | Target |
| --- | ---: | ---: |
| Release parse (20000 streams) | 127.93 ms (6.4 µs/stream) | ≤ 500 ms |
| Release ranking (50×500 releases) | 160.06 ms | ≤ 600 ms |
| Release fingerprint (5,000) | 56.82 ms | ≤ 500 ms |
| Subtitle parse (5000 cues SRT) | 14.57 ms | ≤ 120 ms |
| Active cue lookup (100000 probes) | 13.32 ms (0.133 µs/call) | ≤ 300 ms |
| Dual subtitle compose (20,000) | 11.73 ms | ≤ 250 ms |
| Segment / skip evaluation (200,000) | 11.98 ms | ≤ 150 ms |
| State machine (500004 transitions) | 18.33 ms (0.037 µs/call) | ≤ 450 ms |
| Soak (1,000 seeks / 50 swaps / 19 episodes) | 0.83 ms | ≤ 250 ms |

Status: **PASS**
