# Mochi on Android

Open the [Android 5.0.0 release](https://github.com/PoorDoomer/Mochi-PROTOTYPE-repo-/releases/tag/android-v5.0.0) in your Android browser and choose **Mochi-5.0.0.apk** for direct sideloading (a signed **Mochi-5.0.0.aab** is attached for Play Store/distribution pipelines). Mochi 5.0.0 supports Android 7 or later on ARM64 and x86-64 and is **production-signed** (APK Signature Scheme v2; signer certificate SHA-256 `4B:98:11:08:5B:88:D1:87:A0:E1:C2:DC:05:8E:5C:DF:B7:49:5F:61:69:97:A4:0C:0D:F1:8D:AE:3E:34:76:06`). Older `*-test.apk` prereleases remain **debug-signed** evaluation builds. Physical-device checks are still recommended before a store rollout; keep the signing keystore backed up for future update continuity.

1. Compare the downloaded file's SHA-256 with the release checksum.
2. Open the APK in Downloads. If prompted, allow installation from that browser or file manager for this install, then turn that permission back off.
3. If Android rejects an update because of a different signing key (for example moving from a debug test build to a signed release), export your library before removing the old app. Uninstalling erases local app data.

Android 7/API 24+ is required. Bundled web assets support local imports and downloaded content offline. Remote catalogs use the configured HTTPS backend. The shared forum opens in the app. Use Accounts to sign in through the browser and paste the five-minute connection code back into Mochi. Browser cookies stay in the browser. The same shared forum also works directly in mobile browsers without installing the APK.

## Build

Install Node 24+, **JDK 21**, Android Studio or command-line SDK, Android platform **36** and build tools **36.0.0**. Set `JAVA_HOME` and `ANDROID_HOME`. Install Go 1.27.2 and Android NDK r28c (28.2.13676358), and set `ANDROID_NDK_HOME` to that NDK directory.

```sh
npm ci
npm run build
npm run stream:android
npm run mobile:sync
cd android
./gradlew assembleDebug
```

Use `gradlew.bat` on Windows. Output: `android/app/build/outputs/apk/debug/app-debug.apk`. Install with `adb install -r` on a booted device/emulator. `npm run mobile:android` opens Android Studio.

For production, keep a signing key outside the repository, configure release signing through private environment/Gradle properties, increment `versionCode`, and build `bundleRelease`. Back up your key. Review platform distribution requirements and test physical devices before publishing. No signing key is supplied here; the signed 5.0 artifact must be produced and verified by the repository's signing/release workflow before it is described as a signed release.

With a debug app installed, `ANDROID_HOME=/path/to/sdk npm run test:android` exercises the actual WebView. Real-provider checks need the current hosted API and available source. Responsive browser tests do not certify every native device.

iOS sources are in `ios/`; sync and build/sign with Xcode on macOS. This release includes no verified iOS binary.

New native builds embed Mochi Stream and Media3. Torrent traffic stays on-device; only API/forum traffic uses the configured web backend. See [native streaming](native-stream.md) for engine architecture, codec limits and tests.
