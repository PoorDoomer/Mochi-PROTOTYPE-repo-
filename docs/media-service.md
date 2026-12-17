# Retired optional media-service prototype

Retired 2026-12-18. The Cloudflare Worker no longer exposes
`/api/playback-service`, `/api/playback-service/session`,
`/api/playback-service/media/*` or `/api/torrent/browser`. The standalone Node
relay (`server/media-relay.mjs`, `server/media/*`) was removed together with its
npm scripts, benchmarks and tests. Mochi's web app is reader-only.

Video playback now lives only in the native shells: the Desktop Electron shell
uses its own on-device HLS/FFmpeg pipeline (see [player.md](player.md)), and
Android/iOS use the on-device Mochi Stream engine (see
[native-stream.md](native-stream.md)). Neither requires a separate media host,
service URL or operator key.

Historical measurements and design notes remain in
[audits/apex-service.md](audits/apex-service.md). This file is kept only as a
retirement record.
