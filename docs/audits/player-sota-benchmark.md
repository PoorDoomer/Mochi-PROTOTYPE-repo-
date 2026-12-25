# Mochi player core — head-to-head benchmark

Generated 2026-12-25T14:14:04.850Z on win32 (v26.12.1).

| Workload | Result | Target |
| --- | ---: | ---: |
| Release parse (20000 streams) | 490.55 ms (24.53 µs/stream) | ≤ 500 ms |
| Release ranking (50×500 releases) | 529.34 ms | ≤ 600 ms |
| Release fingerprint (5,000) | 166.97 ms | ≤ 500 ms |
| Subtitle parse (5000 cues SRT) | 44.32 ms | ≤ 120 ms |
| Active cue lookup (100000 probes) | 50.41 ms (0.504 µs/call) | ≤ 300 ms |
| Dual subtitle compose (20,000) | 31.35 ms | ≤ 250 ms |
| Segment / skip evaluation (200,000) | 39.97 ms | ≤ 150 ms |
| State machine (500004 transitions) | 43.81 ms (0.088 µs/call) | ≤ 450 ms |
| Soak (1,000 seeks / 50 swaps / 19 episodes) | 1.51 ms | ≤ 250 ms |

Status: **PASS**
