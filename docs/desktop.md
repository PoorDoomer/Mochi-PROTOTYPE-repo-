# Mochi Desktop

Published desktop packages are listed on the [GitHub releases page](https://github.com/PoorDoomer/Mochi-PROTOTYPE-repo-/releases) (Windows installer, Linux AppImage, checksums; macOS only when published). The current release is [desktop-v5.0.0](https://github.com/PoorDoomer/Mochi-PROTOTYPE-repo-/releases/tag/desktop-v5.0.0) with `Mochi-Setup-5.0.0.exe`, `Mochi-5.0.0.AppImage` and `SHA256SUMS.txt`. For a Linux AppImage, verify its SHA-256 entry, run `chmod +x Mochi-*.AppImage`, then launch it. Without FUSE, run the AppImage with `--appimage-extract` then launch `squashfs-root/AppRun`.

Published desktop 5.0.0 packages are **unsigned**. Checksums detect damaged downloads; they do not independently establish publisher identity. Windows Authenticode and macOS Developer ID/notarization signing are not configured in this repository; do not describe Windows/macOS packages as signed until verified on a clean machine. Do not disable Electron's sandbox for production. The test suite's special `--no-sandbox` environment is not an installation recommendation.

Desktop starts its own loopback SQLite backend and stores application data in Electron's OS user-data directory. Use the first-run owner code there for the local dashboard. Export Accounts backups before uninstalling or clearing data. Mochi Desktop defaults to the shared forum. Open Accounts and use the browser to create a one-time code, valid for five minutes. Paste it back into the app. You can disconnect and choose a separate local forum on this computer.

With Node 24+ and Go 1.27.2, run `npm ci`, `npm run build`, then `npm run desktop`. Package Linux with `npm run desktop:build`. For Windows, run `npm run desktop:prepare` then `npm --prefix desktop ci --omit=dev` and `npx electron-builder --projectDir desktop --win nsis`; on macOS use `--mac dmg`. Build and sign on the intended platform. Signing/notarization credentials are not included. Windows/macOS configurations are provided, but this Linux environment cannot certify those installs.

The renderer has sandboxing, context isolation and no Node integration. Install mpv/VLC yourself for external playback; progress capture varies by player. Torrent streams require compatible browser codecs and do not implement DRM.

Run `npm run test:desktop` with a display or Xvfb for the real Electron shell, bridge boundaries and local torrent/video fixture. See [testing](testing.md).

New desktop builds use the bundled Mochi Stream executable, with no media-server URL or key. It replaces the old WebTorrent worker in packaged desktop apps. [Build and architecture details](native-stream.md). Older installers remain on the previous engine.


## Windows 10/11 x64 portable test package

Extract the entire ZIP to a writable folder and open Mochi.exe. Keep all files together. The app uses its assigned loopback port on subsequent launches so that browser storage remains reachable. A previous version with random ports may require an exported backup. This build is unsigned.

To reproduce from Linux, prepare the native FFmpeg tools below, then run `MOCHI_STREAM_OS=windows npm run stream:build`, `npm run build` and `bash scripts/package-windows.sh /path/to/electron-v44.13.0-win32-x64.zip /path/to/ffmpeg-7e93014c5b.tar.gz`. The packager checks the Electron archive against npm’s versioned checksums and the matching FFmpeg source against a pinned SHA-256. Output goes to releases/desktop.

## Player

Use **Audio** for available languages, **Subtitles** for language, Off and timing, and **Settings** for speed, quality, external players and playback health. The Windows installer includes on-device audio tools; no media host or separate FFmpeg installation is needed. Browser video codec support still applies. VLC installed in the usual Windows Program Files location is detected without editing PATH.

Desktop subtitles also include **OpenSubtitles Sync**. Pick a downloadable subtitle track, then choose **Sync with OpenSubtitles** to sample the video's speech cadence with the bundled audio tools and send a text-free timing fingerprint plus the subtitle text to OpenSubtitles' free sync service. Mochi applies the returned timing correction and shows its confidence (and warns when the match is uncertain). Audio and video never leave the device; only the subtitle text and a tiny speech mask are sent.

Mochi Desktop checks GitHub Releases on launch and every few hours. When a newer desktop build is available, a banner appears under the header with a one-click download link, a dot marks **What's new**, and that panel lists release notes plus **Check for updates**. Dismissing the banner hides it for that version; the What's new panel keeps the update available.

For Linux/macOS development install FFmpeg/ffprobe, or build Mochi's minimal tools. For Windows source development, use MinGW-w64, NASM, bash and make (MSYS2 or a Linux cross compiler):

```sh
# Download and unpack the documented pinned FFmpeg source from upstream.
# Its archive SHA-256 is 065b6c8a9661c62ee6695349ffd2e6ec993c9eebca2e655d5192aa7f125ab177.
# URL: https://codeload.github.com/FFmpeg/FFmpeg/tar.gz/7e93014c5b
npm run media:build -- /absolute/path/to/FFmpeg-7e93014c5b win32
# For native Linux omit win32. Clean the source build before changing targets.
```

`MOCHI_MINGW_PREFIX`, `MOCHI_MEDIA_CC` and `MOCHI_MEDIA_JOBS` select the cross compiler and build parallelism. The Windows package stores source/configuration/license/build instructions beside the tools under `resources/native/ffmpeg/`. The current Windows build is unsigned and was cross-built on Linux; Linux Electron playback tests do not certify physical Windows installation, GPU codecs or sound-device behavior.

Generate fixtures with `npm run fixtures:player`, then run `npm run test:desktop:media` under a display/Xvfb. This tests actual torrent bytes, decoded PCM, language switching, long pause, seeking, subtitle alignment and refresh. Synthetic fixtures are original test content.
