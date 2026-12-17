# Web app became reader-only

Date: 2026-12-18

## Decision

Mochi's web app (`dist/client`, shared by the Cloudflare Worker, Electron and
Capacitor) is now the reader: manga, books and locally imported files. Watching
or streaming remote video requires Mochi Desktop (Electron, `window.mochiDesktop`)
or Mochi for Android/iOS (Capacitor plugin `MochiStream`). The gate is applied at
runtime through `nativeTorrentBridge()` / `canWatchVideo()` in
`src/core/nativeStreaming.ts`, so the same bundle keeps native playback intact.

## What changed

- Runtime gate: `src/core/nativeStreaming.ts` exports `canWatchVideo()`.
  `src/features/Reader.tsx` derives `remoteVideo = isVideo && !media.localFile`
  and `watchBlocked = remoteVideo && !canWatch`. When blocked it skips episode
  lookup, stream search, id mapping, subtitle lookup and the removed
  `/playback-service` probe, and renders a `reader-notice` region ("Watch in the
  Mochi apps") with a guide link and back action.
- Removed web-only playback: deleted `BrowserTorrentPlayer.tsx`,
  `MochiTorrentPlayer.tsx`, `playbackCapability.ts`; deleted Reader states
  (`browserTorrent`, `serviceTorrent`, `serviceConfigured`), the Webtor note and
  the Webtor/external-tab and "Play in Mochi" action branches. Native
  `streamTorrent`/`playTorrent`/`openTorrent` paths, stream lists, subtitles,
  episodes, manga/book readers and local MP4/WebM playback are unchanged.
- Copy: `src/features/Details.tsx` shows "Watch in Mochi app" for remote video
  titles on web (local files and native shells keep "Watch / find streams");
  `src/features/Guide.tsx` and the bundled Torrentio description describe
  reader-only web + native streaming.
- Worker cleanup: removed `/api/torrent/browser`, `/api/playback-service`,
  `/api/playback-service/session` and `/api/playback-service/media/*` from
  `server/index.mjs` and `server/openapi.mjs`; deleted
  `server/browser-torrents.mjs`, `server/media-relay.mjs` and `server/media/*`;
  removed the related npm scripts, QA worker bindings, Playwright media config,
  `scripts/dev-media-worker.mjs`, `scripts/benchmark-media-service.mjs`,
  `scripts/benchmark-media-startup.mjs`, `tests/browser-torrents.test.mjs`,
  `tests/media-service.test.mjs`, `tests/media-container-smoke.mjs`,
  `tests/e2e/media-service.spec.ts` and the CI `media` suite. Monitoring no
  longer records relay/media requests. Assets used by native apps
  (`/api/addons/manifest`, `/api/addons/resource`, `/api/stream-ids`,
  `/api/subtitle`, `/api/anime-map`, `/api/openapi.json`) remain.
- Tests: `tests/e2e/torrentio.spec.ts` now asserts the web notice, the absence
  of stream/resource/browser/playback-service requests and no player/iframe,
  while keeping native desktop handoff and Torrentio settings/install coverage.
  `tests/e2e/live-naruto.spec.ts` adapted to the notice in web mode and live
  stream listing through the native bridge. `tests/e2e/media.spec.ts` local MP4
  playback remains unchanged. `tests/monitoring.test.mjs` updated.
- Docs: updated `docs/native-stream.md`, `docs/media-service.md`,
  `docs/addons/torrentio.md`, `docs/verification-v4.md`, `docs/player.md`,
  `docs/testing.md` and `docs/deployment.md`.

## Gates run

- `npm run typecheck` — 0 diagnostics.
- Unit tests with FFmpeg on PATH (`node --test tests/*.test.mjs`) — 155 tests, 152 pass, 0 fail, 3 skipped.
- `npm run build` + `node scripts/verify-studio.mjs` — 12 routes, 98 offline assets, 51 API paths.
- `npx playwright test tests/e2e/torrentio.spec.ts tests/e2e/media.spec.ts
  --project=desktop` — all 12 Torrentio tests passed (including the web
  notice/no-requests contract and native Desktop handoff) and the imported-MP4
  local playback test passed. Two pre-existing `tests/e2e/media.spec.ts` cases
  failed for unrelated fixture/copy drift: the public-domain book test looks for
  "Alice in Wonderland" while the catalog title is "Alice's Adventures in
  Wonderland", and the MAL import progress field reads 0 instead of 4.

## Remaining gaps

- The native mobile player (`playTorrent`) does not receive external addon
  subtitles; subtitle selection remains web-player/desktop only.
- No deep link yet opens the native app from the web notice; the notice links to
  `/guide` and the back action only.
- Existing installed desktop/Android packages keep their previous bundled
  frontend until rebuilt; the Worker no longer serves the removed routes, so old
  web builds lose their browser playback rather than degrading gracefully.
- No live device run was done for Android/iOS with the gate in place; the
  Capacitor bridge is exercised only through its existing code and mocked
  desktop tests.
