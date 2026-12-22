# Mochi player core — head-to-head benchmark

Generated 2026-12-22T22:23:00.517Z on win32 (v26.12.1).

| Workload | Result | Target |
| --- | ---: | ---: |
| Release parse (20000 streams) | 214.06 ms (10.7 µs/stream) | ≤ 500 ms |
| Release ranking (50×500 releases) | 262.5 ms | ≤ 600 ms |
| Release fingerprint (5,000) | 102.98 ms | ≤ 500 ms |
| Subtitle parse (5000 cues SRT) | 21.13 ms | ≤ 120 ms |
| Active cue lookup (100000 probes) | 26.78 ms (0.268 µs/call) | ≤ 300 ms |
| Dual subtitle compose (20,000) | 14.53 ms | ≤ 250 ms |
| Segment / skip evaluation (200,000) | 19.12 ms | ≤ 150 ms |
| State machine (500004 transitions) | 26.73 ms (0.053 µs/call) | ≤ 450 ms |
| Soak (1,000 seeks / 50 swaps / 19 episodes) | 0.79 ms | ≤ 250 ms |

Status: **PASS**
