# Mochi 4.0.2 release verification

The implementation addresses desktop package imports, MKV attachment inspection, in-player errors, retry of the chosen stream, playback reports, guest resume, offline chapter access, tracker imports and the web playback boundary.

## Repository and package checks

- Run `npm run typecheck`, `npm test`, `npm run build` and `node scripts/verify-studio.mjs`.
- After preparing a desktop build, import the packaged local server and backup modules with Node's TypeScript loader disabled. The native package workflow runs this check.
- Run the browser suite for desktop and mobile, the cross-browser experience suite and the player suite. Browser fixtures advertise the desktop bridge only in tests that exercise native playback interfaces. The plain web tests verify that remote playback issues no stream requests.
- Run the Android native build and Gradle app, test APK and bundle tasks. Verify the certificate and SHA-256 digest of the final APK. Verify upgrade using the same signing identity as the installed build.

## Device and deployment gates

- On Windows 10 and 11 x64, install the package and test local video, a permitted direct stream, a torrent, a timed-out stream, an episode pack and a codec the device cannot decode. Verify audio, retry, session cleanup and library persistence after restart.
- On Android, install or update from the release URL on arm64 and run the Media3 instrumentation suite on a compatible device or emulator. Test playback, headphones, seeking, captions, rotation, Back and community pairing on a phone.
- Confirm the deployed revision in the guide and query `/api/health/ready`. Smoke-test guest reading and the hosted forum without modifying production data. Use the previous Sites version to roll back application code if needed. Verify database restoration separately in staging with an isolated copy.
- Keep signing keys out of the repository. Production Android signing uses the `android-production` environment. Tester APKs signed by the existing test certificate are for the existing test channel.

The playback report copies a build revision, playback stage, error classification and timing when available. It excludes source URLs, filenames, titles, peer addresses and credentials. Public books with stable supported URLs can resume after reload. Reopen private or signed editions from their catalog after restarting Mochi.
