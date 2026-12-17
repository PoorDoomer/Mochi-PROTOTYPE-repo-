# Published v14 player reference

These three files are unchanged snapshots from commit
`59774c17699238eda817adc0149bff944e580c7d`. They are benchmark-only and are never
imported by the application. The harness substitutes its own preferences store;
the decoding engines are the same installed dependency versions as the final
player. This preserves a reproducible comparison in source ZIPs without requiring
access to earlier Git history.

```sh
MOCHI_PLAYER_BASELINE=tests/benchmarks/apex-v14/src/features/VideoPlayer.tsx \
MOCHI_BENCH_PROTOCOLS=direct,hls,dash MOCHI_BENCH_NETWORKS=fast \
MOCHI_BENCH_LABEL=apex-v14-player node scripts/benchmark-player.mjs --before
MOCHI_BENCH_PROTOCOLS=direct,hls,dash MOCHI_BENCH_NETWORKS=fast \
MOCHI_BENCH_LABEL=apex-final-player node scripts/benchmark-player.mjs
MOCHI_BENCH_PROTOCOLS=direct,hls,dash MOCHI_BENCH_NETWORKS=fast \
MOCHI_BENCH_LABEL=apex-reference-player node scripts/benchmark-player.mjs --reference
```

Generate player fixtures first and stop other tests/builds before measurement.
See [testing conditions](../../../docs/testing.md) and the
[Apex report](../../../docs/audits/apex-service.md). Three samples per case are
exploratory; raw failures remain in the results.
