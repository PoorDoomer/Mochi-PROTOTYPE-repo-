# ADR 0003: one captured playback session, mature streaming engines

Status: accepted, 2026-10-12.

The app needs reliable progress, bounded recovery and navigation across progressive media, HLS, DASH and native/external players. Extending one React effect with several independent engine listeners would make teardown and stale events implicit.

A small owning session captures the media element. The React hook destroys it before attaching a successor; a disposed session cannot start after an async import. The session owns position checkpoints, listener/timer/frame cleanup and finite recovery. The UI owns controls/preferences; validated work + episode keys own durable progress and browser history. Engine retry precedes app retry. Manual retry recreates a session instead of assuming a failed manifest/attachment can resume.

Keep hls.js/native HLS and add the DASH-only Shaka build lazily. Do not bundle a second HLS implementation, custom ABR, codec or FFmpeg transcoder. Browser-native HLS is deliberately allowed to manage quality. Optional engine downloads happen when needed, so an offline book/local-video user does not pay their initial network cost.

Tradeoffs: a session module and an optional dependency add code; some small-fixture CPU/seek measurements are worse than the old wrapper or bare reference. The defaults retain recent buffered content after measured seek/re-download regressions; data saving limits quality/forward speculation. No buffer setting promises total process-memory bounds. Physical device, long-session, codec/DRM entitlement and live-stream verification remain separate gates.

See [architecture and measurements](../player.md) and [the audit](../audits/player-2026-10-12.md).
