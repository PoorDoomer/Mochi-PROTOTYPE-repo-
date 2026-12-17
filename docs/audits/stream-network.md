# Real-network streaming benchmark

Status **MEASURED** — measured 2026-12-17T17:40:43.118Z on win32 (v22.22.2, Intel(R) Xeon(R) CPU E5-1620 v3 @ 3.50GHz).

Sequential HTTPS range requests to the public open-film endpoints built by server/open-cinema.mjs from shared/open-films.json; first byte, cold seek and bounded 2 MiB sustained throughput per endpoint; plus the existing localhost legacy-vs-native engine comparison as a child process. Policy: server/security.mjs safeUrl on the initial URL and every redirect hop (HTTPS, no credentials, public hostnames), server/local guardedLookup for DNS, no Authorization/cookies, one request at a time, 20 s per-request timeout, 256 KiB / 64 KiB / 2 MiB byte caps.

## Public HTTPS endpoints

| Film | Requested URL | HTTP status (first byte / seek / sustained) | Time to first byte | Cold seek (1 MiB offset) | Sustained throughput | Sustained bytes |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| Big Buck Bunny | https://dn801203.us.archive.org/0/items/BigBuckBunny_328/BigBuckBunny_512kb.mp4 | 206 / 206 / 206 | 692.9 ms | 481.1 ms | 0.24 MB/s | 2097152 B |
| Sintel | https://dn601208.us.archive.org/0/items/Sintel/sintel-2048-stereo_512kb.mp4 | 206 / 206 / 206 | 685.5 ms | 403.7 ms | 1.768 MB/s | 2097152 B |



## Existing localhost comparison

| Engine | Metadata P50 | First bytes P50 | First bytes P95 | Seek P95 |
| --- | ---: | ---: | ---: | ---: |
| legacy | 1261.4 ms | 1282.4 ms | 2012.4 ms | 7.5 ms |
| mochi | 59.5 ms | 63.3 ms | 90.8 ms | 5.1 ms |

## Limits

- One sample per endpoint; CDN node assignment varies between runs
- Throughput is a bounded 2 MiB read over a residential/office link, not a swarm or long-stream study
- No codec, decode, DRM, player or device measurement is included
- The localhost comparison is the existing synthetic 2,988-byte seed benchmark and cannot speak for Internet swarms

Reproduce with `node scripts/stream-network-benchmark.mjs`. The run fails cleanly to a SKIPPED report when the network is unavailable.
