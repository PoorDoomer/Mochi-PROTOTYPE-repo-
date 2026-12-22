# Mochi player core — head-to-head benchmark

Generated 2026-12-22T21:18:54.680Z on win32 (v26.12.1).

| Workload | Result | Target |
| --- | ---: | ---: |
| Release parse (20000 streams) | 217.29 ms (10.86 µs/stream) | ≤ 500 ms |
| Release ranking (50×500 releases) | 328.42 ms | ≤ 600 ms |
| Release fingerprint (5,000) | 112.27 ms | ≤ 500 ms |
| Subtitle parse (5000 cues SRT) | 26.04 ms | ≤ 120 ms |
| Active cue lookup (100000 probes) | 27.79 ms (0.278 µs/call) | ≤ 300 ms |
| Dual subtitle compose (20,000) | 17.45 ms | ≤ 250 ms |
| Segment / skip evaluation (200,000) | 20.86 ms | ≤ 150 ms |
| State machine (500004 transitions) | 28.92 ms (0.058 µs/call) | ≤ 450 ms |
| Soak (1,000 seeks / 50 swaps / 19 episodes) | 0.91 ms | ≤ 250 ms |

Status: **PASS**
