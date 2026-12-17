# Legacy optional media-service prototype

This prototype is retained for existing operators and regression coverage. It is not the default deployment architecture. Current work uses Webtor for browsers and [on-device Mochi Stream](native-stream.md) for native apps; no separate media host is required.

This optional Node 24+ service supplies Mochi's own player with video from a chosen torrent. It runs separately from the webapp. The hosted Cloudflare Worker cannot run FFmpeg or connect to BitTorrent peers. Publishing the webapp does **not** provision this server.

The service is implemented and tested with original generated films and local torrent peers. Live public-peer acquisition, production capacity and physical phones require validation on the intended host. Source availability and media permissions still apply. No DRM bypass or service credentials are bundled.

## Data path

```mermaid
flowchart LR
  A[Mochi reader] -->|Private session control| B[Worker API]
  B -->|Server-only key| C[Node media service]
  C --> D[Isolated torrent process]
  D -->|Requested byte ranges| E[ffprobe]
  D -->|Compatible H.264/AAC MP4| A
  D -->|Selected file and time range| F[Bounded FFmpeg jobs]
  F -->|On-demand HLS segments| A
```

The Worker handles small control messages. Production video travels directly from the HTTPS media origin to the player. A strictly loopback development transport rewrites playlists for local testing; that proxy is unavailable on hosted origins.

An explicit original torrent `fileIdx` wins. An exact filename/path can resolve a unique file. Ambiguous or missing supplied filenames require user selection—even when only an unrelated sample is present. Torrent file indices are never reinterpreted as sorted list positions.

Browser-reported format capabilities allow compatible 8-bit MP4 (H.264, HEVC or AV1 with AAC) and WebM (VP8/VP9 with Opus) to stream directly using byte ranges, with at most one audio track. These are coarse format checks, not a guarantee of hardware-efficient decoding; a compatibility option remains available. Other supported containers become clear H.264 Main/AAC HLS. The current service offers 360p and 720p where the source dimensions justify them, never upscales, preserves source frame rates up to 30fps, and caps higher rates for this compatibility profile. hls.js/native HLS retains responsibility for ABR and decoding. This is not a custom codec or a replacement for mature ABR. Known HDR transfer functions are explicitly rejected instead of being silently converted with incorrect colours; an SDR source is needed until validated tone mapping is implemented. Data-saving caps are applied in the service manifest too, so Safari’s native HLS cannot silently choose a higher rendition.

The static VOD timeline addresses four-second segments. Only requested segments are encoded. Each is independently decodable and starts a declared discontinuity; tiny trailing audio-only fragments are merged into the previous segment. Concurrent requests share one encode, completed segments are cached, and abandoned work is cancelled. This avoids preparing an entire movie before a distant seek. It costs process startup/encoding on cold segments; native MP4 remains preferable when compatible. Gapless audio, long-session synchronization and native-device behavior need longer tests before certification.

## Run locally

Install Node 24+, FFmpeg and ffprobe. Run `npm ci` in the repository. Put a random secret of at least 32 characters in `MOCHI_MEDIA_SERVICE_KEY` through your normal secret/environment mechanism; use the same value in the application backend. Do not place it in browser preferences, `VITE_*`, screenshots or Git.

Media-service environment:

| Variable | Example / purpose |
| --- | --- |
| `MOCHI_MEDIA_SERVICE_KEY` | Private control-plane secret; no bundled value |
| `MOCHI_MEDIA_PORT` | `7400` |
| `MOCHI_MEDIA_BIND` | `127.0.0.1` by default |
| `MOCHI_MEDIA_PUBLIC_URL` | `http://127.0.0.1:7400` for local development; a dedicated HTTPS origin for production |
| `MOCHI_MEDIA_ORIGINS` | Comma-separated exact Mochi browser origins |
| `MOCHI_MEDIA_MAX_SESSIONS` | `4` by default, maximum `32` |
| `MOCHI_MEDIA_MAX_ENCODERS` | `2` by default, maximum `8` |

Start the service with `npm run media:start`. For the local application backend, set `MOCHI_MEDIA_SERVICE_URL=http://127.0.0.1:7400` and the same server-only key, then run the normal local Mochi backend. Set the media origin allowlist to the actual local application origin. In development, the player uses the app's same-origin transport.

## Publish on a dedicated host

Use a VPS/container host with Node/FFmpeg compute, sufficient temporary disk, outbound public BitTorrent TCP/UDP access, and HTTPS. No deployment-provider account is assumed. A hostname and deployment access are required before this service can be connected to the current live site.

The Docker image installs only the media runtime dependencies, not React/PDF/player bundles. From the repository root:

```sh
docker build -f server/media/Dockerfile -t mochi-media:local .
docker compose -f server/media/compose.yml up -d --build
```

Supply the required environment variables first. Compose publishes only `127.0.0.1:7400`; put a trusted TLS reverse proxy in front of it. Set `MOCHI_MEDIA_PUBLIC_URL` to that HTTPS origin and `MOCHI_MEDIA_ORIGINS` to the real Mochi origin. Configure `MOCHI_MEDIA_SERVICE_URL` and `MOCHI_MEDIA_SERVICE_KEY` as **server-only runtime variables on the webapp**. The reader then offers **Play in Mochi** for raw torrents. The same service works for web and mobile web views; physical device tests remain necessary.

In the managed development environment, pass the provided proxy CA as a BuildKit secret (`--secret id=proxy_ca,src="$CODEX_PROXY_CERT"`). TLS verification stays enabled; this environment-specific CA is not baked into the image.

Start with the default four viewers/two encoders and measure the target host. Compose applies a non-root user, read-only root filesystem, disk-backed `/tmp` volume, no extra capabilities, 256-process limit, 4GB memory limit and two CPUs. The cache volume must be writable by the container's `node` user. This is an initial bounded deployment, not a claim of unlimited public streaming capacity.

## Resource and trust boundaries

- Control requests require the server key. Redact query strings in reverse-proxy logs; native playback URLs necessarily carry short-lived read tokens. Read-only media tokens and private session-control tokens are separate; a media URL cannot change audio or delete a session.
- Guest admission uses a pseudonymous HMAC of trusted visitor identity/IP. There are at most two sessions per identity, ten admitted creations per minute, four sessions globally by default, and two concurrent encoders. Without a trusted visitor-IP header, anonymous users share the guest quota.
- Encodes share promises, have a 45-second deadline, two decoder/encoder threads, one filter thread and a 4MB output-segment ceiling. Each session permits at most six pending segment jobs and targets a 64MB encoded cache. Active readers can briefly keep the cache above its eviction target; this is not a hard total-memory guarantee.
- Metadata acquisition and probing are bounded. Torrent packs are limited to 20GB/1,000 files and 8MB pieces in this service profile. Source dimensions are limited to 4096×2160 and media duration to six hours. Idle leases expire after five minutes; active leases have an eight-hour ceiling. The existing Desktop profile keeps its two-hour/2GB/100-file policy.
- Lease IDs/control tokens are generated before creation so close/refresh can cancel an admitted request even if its response is delayed. Short cancellation tombstones prevent a late request from resurrecting that lease. Page-hide cleanup is best effort; crashes/network loss recover through idle expiry. Returning from browser cache reacquires a lease while retaining the saved playhead.
- Readiness waits wake on state changes, rather than imposing a one-second polling delay. Each session allows two status waits with an eight-second bound; finished readers use a sparse heartbeat.
- FFmpeg receives only a trusted loopback range endpoint, selected numeric track/time arguments and whitelisted demuxers/protocols. It runs without a shell and without the service key in its environment. Raw stderr is not returned to visitors. Torrent peers cannot connect to blocked private/reserved networks; the local-peer exemption exists only in deterministic test factories.
- Process separation is not a proof against codec-library vulnerabilities. Keep FFmpeg/base images patched and isolate this service from the forum database, application signing credentials and private networks. Container/process metrics are narrower than a full penetration test.

## API and verification

The app exposes `/api/playback-service` and `/api/playback-service/session` in its [Swagger documentation](../README.md). The Node service has `/health`, key-protected `/v1/status`, `/v1/sessions` and `/v1/session`, plus token-protected `/v1/media/{id}/{resource}`. Session operations are status, explicit file selection, audio selection and deletion. Direct files support GET/HEAD/ranges; manifests and segments are generated on demand.

```sh
npm run test:media
npm run test:e2e:media
npm run benchmark:media
node scripts/benchmark-media-startup.mjs
```

The browser suite mocks only discovery metadata. Its playback path uses the actual Worker, private relay, isolated locally seeded torrent, FFmpeg and browser decoding. A deterministic segment failure exercises recovery. The benchmark compares whole-file preparation with one demanded late segment using identical encoding settings; those are different amounts of work, not evidence of superior codec quality. See the [Apex service audit](audits/apex-service.md) for collected results and remaining limitations.

The source Dockerfile installs Debian’s FFmpeg package. The application’s MIT license does not relicense FFmpeg or its enabled codecs; retain package copyright/source-license obligations when redistributing a built image. The present work builds/tests an image locally and does not publish a registry image.
