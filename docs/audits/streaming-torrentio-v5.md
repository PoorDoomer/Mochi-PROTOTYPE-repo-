# Streaming and Torrentio audit (v5) — the Naruto Shippuden failure

Date: 2026-12-17. Scope: bundled catalogue → stream source → playback, with the
reported title **Naruto Shippuden** (`mal:anime:1735`) as the live test case.
Every request below was made from this machine with live network; nothing here
is a fixture.

## 1. Root causes (proved live)

### 1.1 The stream request was never made (id mismatch)

`src/core/catalog.ts:118` bundles Naruto Shippuden as
`{ id: "mal:anime:1735", kind: "anime" }` with no `sourceId`.
`streamTarget()` (`src/providers/stremio.ts:6`) returns
`media.sourceId || media.id.replace(/^imdb:/, "")` → **`mal:anime:1735`**.

Torrentio's live manifest declares:

```
GET https://torrentio.strem.fun/manifest.json -> 200
"resources":[{"name":"stream","types":["movie","series","anime"],"idPrefixes":["tt","kitsu"]}]
```

`supportsResource()` (`src/providers/stremio.ts:14`) honours `idPrefixes`, so
`"mal:anime:1735"` is rejected and **no request is sent at all**. The reader then
showed only “No enabled stream addon supports this identifier”.

### 1.2 Kitsu is the wrong target for this title

The app's existing anime path (`/api/anime-map`) resolves MAL → Kitsu
(`kitsu:1555`) and builds `kitsu:1555:<n>`. Live:

```
GET /stream/series/kitsu%3A1555%3A1%3A1.json -> 200 {"streams":[],"cacheMaxAge":60,...}   0 streams
```

So a kitsu mapping cannot play Naruto. The id that works is IMDb `tt0988824`.

### 1.3 A series id alone returns nothing

```
GET /stream/series/mal%3Aanime%3A1735.json -> 200 {"streams":[]}                          0 streams
GET /stream/series/tt0988824%3A1%3A1.json  -> 200 141 streams                            141 streams
GET /stream/series/tt0988824.json          -> 200 {"streams":[]}                          0 streams
```

Torrentio answers **only** the Stremio episode form `<id>:<season>:<episode>`.
A series search must therefore pick an episode first.

### 1.4 Cinemeta lists specials first

With `tt0988824` mapped, the first episode CinemaMeta lists is
`tt0988824:0:1` (season 0, specials) → 0 streams. The first *regular* episode
(season ≥ 1) must be chosen.

### 1.5 Raw torrent results carry no playable URL

Live sample of the 141 streams (`/stream/series/tt0988824:1:1.json`):

```
streams 141, with url: 0, with infoHash: 141
sample: {"name":"Torrentio\n1080p",
         "title":"Naruto Shippuden (001-500) [Complete Series + Movies (1080p)] (Dual Audio)\nSeason 01 (001-032)/Naruto Shippuden Episode 001 Homecoming.mkv\n👤 201 💾 262.85 MB ⚙️ NyaaSi",
         "infoHash":"ee34425d5595f37297bc8c94dab3184c02d43daf","fileIdx":11,
         "behaviorHints":{"filename":"Naruto Shippuden Episode 001 Homecoming.mkv"}, "sources":["tracker:udp://..."]}
```

`url` only appears when the user configures a debrid service in the Torrentio
manifest. Therefore “selecting Naruto” can be fixed to *produce streams*, but a
plain browser still cannot play them without a debrid key, the hosted media
service, or an external browser player.

## 2. The id chain, end to end

| Step | Request | Result |
| --- | --- | --- |
| catalogue | `src/core/catalog.ts:118` | `mal:anime:1735` |
| MAL → titles | `POST https://graphql.anilist.co` (`Media(idMal:1735,type:ANIME)`) | 200, `idMal 1735`, romaji `NARUTO: Shippuuden`, english `Naruto: Shippuden`, format TV, year 2007 |
| titles → IMDb | `GET https://v3-cinemeta.strem.io/catalog/series/top/search=Naruto%20Shippuden.json` | 200, `tt0988824` “Naruto: Shippuden” 2007 (exact normalised name + year) |
| mapping API | `GET /api/stream-ids?mal=1735` | `{"id":"tt0988824","type":"series","title":"Naruto: Shippuden","year":2007,"source":"MyAnimeList → Cinemeta"}` |
| episodes | Cinemeta `resource(meta, series, tt0988824)` | season 0 specials first, then `tt0988824:1:1` … |
| streams | `resource(stream, series, tt0988824:1:1)` | 141 streams (`infoHash` + `fileIdx`), sample above |
| playback | default manifest: no `url` | Webtor tab / direct HTTPS only after configuring a debrid service |

Notes: AniList is the same metadata source Mochi already uses for accounts
(`/api/anilist`); `api.jikan.moe` was tried first and timed out from this
machine (curl exit 28), so it is not used. The mapping is cached in a bounded
200-entry map (6 h for hits, 5 min for misses) and fails honestly when no IMDb
entry matches the title; no credentials, no API keys, at most one AniList and
three Cinemeta requests per lookup.

## 3. What changed

| File | Change |
| --- | --- |
| `src/providers/streamIds.ts` (new) | `episodeStreamId` (`<id>:<season>:<episode>`), `isStreamableId`, `needsStreamIdMapping`, `malAnimeId`, `declaredIdPrefixes`, `unsupportedIdMessage` |
| `server/stream-ids.mjs` (new) | `streamIdMapping(mal)` — AniList exact `idMal` → titles → Cinemeta title+year match, bounded cache, honest failure |
| `server/index.mjs`, `server/openapi.mjs` | `GET /api/stream-ids?mal=` (public route, CORS, documented) |
| `src/providers/index.ts` | `resolveStreamId(mal, signal)` |
| `src/core/streamSearch.ts` | each source result now carries `outcome: "ok" \| "empty" \| "timeout" \| "error"`; new `streamOutcomeLabel()` |
| `src/features/Reader.tsx` | bundled `mal:anime:*` ids are mapped before the stream request; the first regular-season episode is selected automatically (URL shows `?episode=tt0988824:1:1`); kitsu episode ids now use the correct `<kitsu:id>:1:<n>` form; zero-stream, refused-id and per-source results are printed next to the source; the old generic "no addon supports this identifier" message now names the id and the accepted prefixes |
| `src/features/BrowserTorrentPlayer.tsx` | platform capability from `playbackCapability.ts`; iPhone/iPad Safari gets an explicit panel instead of a spinner |

The same class of bug is fixed for every bundled video entry: the audit of
`src/core/catalog.ts` shows only the four `mal:anime:*` entries (`52991`, `21`,
`38000`, `1735`) are non-streamable; `imdb:tt0245429` and `imdb:tt5311514` were
already `tt` ids and always worked.

## 4. Per-platform playback reality

Default (unconfigured) Torrentio manifest: every stream is `infoHash` only.

| Platform | Direct HTTPS (`url`, debrid configured) | Raw torrent (`infoHash` only) | Required to play Naruto |
| --- | --- | --- | --- |
| Desktop Chrome / Edge / Firefox | plays in Mochi's `<video>` | no `<video>` path; opens Webtor in a tab (`https://webtor.io/<hash>`, answered **403** to a plain request, i.e. anti-bot protected) | configure a debrid service in Torrentio → direct HTTPS; or host the optional media service; or use the Webtor tab |
| Desktop Safari | plays in Mochi's `<video>` | embed refused by the provider (CSRF, see `docs/audits/torrentio-embed-2026-10-13.md`), own tab only | debrid direct HTTPS, or Webtor tab |
| iOS Safari | plays in Mochi's `<video>` | impossible — no WebRTC torrent engine, no desktop player launch; Mochi now says so and names the fix | debrid direct HTTPS (or the media service when configured) |
| Mochi Desktop | plays | plays through the on-device Go engine (`native/stream`) | nothing |

The hosted media service (`/api/playback-service`) only answers `configured:
true` when an operator sets `MOCHI_MEDIA_SERVICE_URL`/`_KEY`; the static browser
build has no server of its own, so no playback path may assume it.

## 5. Verification actually run

- `npm run typecheck` — clean.
- `npm test` — 168 tests, 162 pass, 3 skipped, 3 fail: `tests/media-service.test.mjs:325`
  and `tests/desktop-media.test.mjs:78` / `:153`, all three "Audio compatibility
  tools are unavailable" (missing ffmpeg binary in this environment). No test was
  weakened or skipped.
- `node --test tests/torrentio.test.mjs` — 12 pass before the live flag, 13 with
  `MOCHI_LIVE=1`.
- `MOCHI_LIVE=1 node --test tests/torrentio.test.mjs`:
  `MOCHI_LIVE tt0988824 tt0988824:1:1: 141 streams, first = Naruto Shippuden
  (001-500) [Complete Series + Movies (1080p)] (Dual Audio)` and
  `MOCHI_LIVE kitsu:1555:1:1: 0 streams`.
- `node scripts/probe-streaming-live.mjs` — the requests quoted in sections 1.1–1.5.
- `MOCHI_LIVE=1 npx playwright test tests/e2e/live-naruto.spec.ts --project=desktop`
  — 2 passed:
  - Naruto: `/api/stream-ids?mal=1735` 200 → `/api/addons/resource` 200 → 30 rows
    rendered (limit 30 of 141), first row `Torrentio 1080p · Torrent · Webtor ·
    Torrentio · 1080p · DUAL AUDIO · 262.85 MB · 201 peers · Naruto Shippuden
    Episode 001 Homecoming…`; rows with a direct HTTPS url = **0**; the player
    panel offers `https://webtor.io/ee34425d5595f37297bc8c94dab3184c02d43daf?file=…`
    which answered **403**; `<video>` elements = **0** — no bytes can start for a
    magnet-only stream.
  - Bundled open film (Big Buck Bunny, `tt1254207`): `src=https://archive.org/download/BigBuckBunny_328/BigBuckBunny_512kb.mp4`,
    `currentTime 0.70 s`, `readyState 4`, `videoHeight 240`, `playing` — the
    `<video>` path itself works with live bytes.
- `npm run test:e2e` (full default suite, run before the last Reader fix) — 170
  passed, 12 failed. Six distinct failures ×2 projects: `torrentio.spec.ts:935`
  (my regression — a zero-stream source was printed in the error box, so
  `expect(.error-box).toHaveCount(0)` failed; fixed by keeping per-source
  zero-stream results in the checks list only), plus
  `experience.spec.ts:517`, `media.spec.ts:270`, `workspace.spec.ts:241` and
  `:434` (Library/Home/Discover — files owned by another node) and
  `manga.spec.ts:4` (`@live` external manga sources).
- After that fix: `npx playwright test tests/e2e/torrentio.spec.ts` — **38 passed**
  (19 tests × desktop + mobile).
- `npm run test:stream` (`go test -p 2 -race ./...` in `native/stream`) — cannot
  run here: module downloads now succeed (`go vet ./engine` exit 0 with
  `GOMODCACHE=D:\Moshi\tools\go\pkg\mod`), but `-race` fails with
  `cc1.exe: sorry, unimplemented: 64-bit mode not compiled in` (pre-existing
  32-bit C compiler gap). No pass is claimed; the Go engine was not modified.

## 6. Still not working, and why

- **Naruto in a plain browser with default Torrentio**: streams are found and
  listed, but every one is a magnet. Without a debrid key there is no HTTPS video
  URL, the Webtor embed stays off (`MOCHI_WEBTOR_EMBED_ENABLED`), and webtor.io
  answered 403 to a non-browser request, so in-browser playback is not claimed.
- **iPhone Safari**: cannot play a magnet at all; the UI now states the required
  configuration instead of failing silently.
- **Bundled anime without an IMDb match**: fails with an explicit message rather
  than an empty list.
