# Mochi Stream

The web app is reader-only: manga, books and locally imported files. Video
streaming is native-only. New native builds bundle an on-device torrent engine:
Electron owns a local process, Android loads the same core through JNI, and the
iOS source provides a C/AVKit integration. There is no separate media server,
service URL, or operator key to provision.

## Research and reuse

| Implementation | What its code establishes | Mochi decision |
| --- | --- | --- |
| [Official Stremio shell](https://github.com/Stremio/stremio-shell) | Qt launches packaged `server.js` using `QProcess`; media services are local. The streaming server itself is not fully open source. | Own the process from Electron; do not pretend its opaque server was audited or copied. |
| [stremio-server-go](https://github.com/M0Rf30/stremio-server-go) | MIT replacement using anacrolix, seekable readers, bounded piece caching and Android shared-library builds. | Reuse its cache and tests; keep only the torrent streaming interface. |
| [stremio-native/stream-server](https://github.com/stremio-native/stream-server) | MIT Rust alternative with libtorrent/librqbit backends and Android JNI. | Useful architectural reference; avoid importing its unrelated FTP/NZB/archive/UI subsystems. |
| [Webtor web-ui](https://github.com/webtor-io/web-ui) | Embed verification, CSRF fields and cookie-free session fallback. | Keep its official SDK on an isolated origin; never bypass CSRF or provider verification. |

Pinned inspected commits: shell `c3a8bcbf857d5569b6ae7444ead0dc0a0814888b`,
Go server `b85b668ce8a02c7929bdb52dabf21bb1a2933b53`, Rust server
`f585ab6eda9b1411034548c131bb0dc30c6f5f9e`, Webtor
`e8b32e933c4a2428c9f3020095195c49cda64745`.
See [the copied component's attribution](../native/stream/UPSTREAM.md).

## Deliberate improvements

- No whole-file `Download()`: readers prioritize only their current range and
  1–8 MiB of contiguous readahead. A seek resets that window; sibling episodes
  stay unrequested. Piece boundaries can include bytes from adjacent files.
- Hash verification remains enabled. Unverified chunks are not delivered early.
- A shared LRU cache targets 64 MiB on desktop and 32 MiB on mobile. Complete
  pieces are invalidated in the torrent client as soon as they are evicted,
  then reverified before downloading again. In-flight
  pieces and pooled buffers can temporarily exceed the resident target; this
  is a cache budget, not a claim about total process/decoder memory.
- The upstream storage-capacity reader can recursively retry after cancellation.
  Mochi avoids that contract: read windows and an 8 MiB unverified-byte limit
  bound requests while the LRU bounds resident data. Timeout errors return
  normally, and read/write deadlines cover separate operations.
- Native request ordering is checked inside the C ABI, so a delayed stop or
  startup cannot replace a newer selected stream.
- Only a loopback stream route is exposed. A random 256-bit capability, exact
  Host, absent cross-origin Origin, original file index and GET/HEAD are checked.
  There is no generic HTTP proxy, public control API, or settings endpoint.
- Private peer addresses and webseeds are blocked. Discovery uses DHT/PEX and two
  pinned public trackers; the test peer is an explicit loopback-only host option.
- Four concurrent HTTP reads, bounded bandwidth, 90-second metadata acquisition,
  per-read stall deadlines and disconnect cancellation limit resource use.
- Metadata is rejected before cache allocation: at most 100 GiB, 1,000 files,
  50,000 pieces and 16 MiB per piece (4–16 MiB pieces are common in public
  releases). A rejection ends the started session immediately instead of waiting
  for metadata that can never complete. Video indices retain their original
  torrent identity. Large file size does not allocate an equally large disk
  file.

MP4, WebM, M4V, MKV, MOV and AVI are recognized containers. Playback still needs
supported codecs: desktop Chromium differs from mpv/VLC, Android Media3 uses the
device decoders, and AVKit does not generally support MKV. No DRM bypass,
transcoding pipeline or invented custom decoder is included.

## Build

Use Node 24 and Go **1.27.2**. `go.sum` pins the engine's module dependencies.

```sh
npm ci
npm run build
npm run desktop:prepare           # builds the host engine and copies app assets
npm run desktop                  # packaged builds require no Go installation
```

`MOCHI_STREAM_OS=win32` / `MOCHI_STREAM_ARCH=x64` cross-build the Windows engine.
Only the matching native executable is copied into each Electron package.
`MOCHI_GO_BIN` selects a Go installation; `MOCHI_NATIVE_BINARY` supplies an
already built target binary. Sign and test installers on the target OS.

Android requires JDK 21, SDK 36 and NDK **r28c / 28.2.13676358**:

```sh
export ANDROID_NDK_HOME=/path/to/ndk/28.2.13676358
npm run stream:android           # arm64-v8a and x86_64, with libc++ runtime
npm run mobile:sync
cd android
./gradlew :app:assembleDebug :app:assembleDebugAndroidTest
./gradlew :app:connectedDebugAndroidTest
```

Release AABs can split native libraries by ABI. The native player uses a
127.0.0.1-only Android cleartext exception; WebView mixed content remains disabled.
The Capacitor bridge must support origin-restricted, main-frame messages.

On macOS with Xcode and Apple Silicon simulator SDKs:

```sh
npm run mobile:sync
npm run stream:ios
xcodebuild -project ios/App/App.xcodeproj -scheme App \
  -destination 'generic/platform=iOS Simulator' CODE_SIGNING_ALLOWED=NO build
```

Run the iOS engine build after Capacitor sync, which regenerates its package
manifest. The generated XCFramework is excluded from Git. Its bridge stays
unavailable when that framework is absent, so an ordinary iOS web build keeps
the browser fallback. This Linux environment cannot certify the Apple build,
AVKit lifecycle, local-network authorization or physical-device codecs.

## Verification and boundaries

```sh
cd native/stream
go test -p 2 -race ./...
go vet ./...
cd ../..
MOCHI_NATIVE_STREAM_BINARY=desktop/native/linux/x64/mochi-stream \
  node --test tests/torrent-bridge.test.mjs
npm run benchmark:stream
npx playwright test --config=playwright.stream.config.ts
```

The retained benchmark compares fresh legacy/new processes against the same
localhost TCP seed, with verified byte ranges and warm seeks. It also verifies an 80 MiB read and re-fetch after cache eviction. It measures
metadata and first bytes, not first decoded frame or Internet swarm throughput.
It is not a benchmark against Stremio, libtorrent or every browser/device.
Public DHT/UDP connectivity cannot be established through this executor's HTTP
proxy. Native Android instrumentation covers JNI request rejection and actual
Media3 decoding of a private loopback fixture, seeking and activity recreation.

Browser torrent playback and the Webtor embed path were removed on 2026-12-18.
The web reader never downloads torrents; raw video streams only through the
native engine. See
[web-reader-only](audits/web-reader-only-2026-12-18.md). Existing 3.1 desktop and
Android packages retain their previous engine.
