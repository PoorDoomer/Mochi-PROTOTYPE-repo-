# Releases

GitHub begins with one initial snapshot commit; earlier development Git history is not imported. Tags point to release snapshots. Future updates should use reviewable commits, without force-rewriting public history.

The [Android 4.0.2 prerelease](https://github.com/PoorDoomer/Mochi-PROTOTYPE-repo-/releases/tag/android-v4.0.2-test) provides a debug APK and its SHA-256 checksum. This version number applies to the Android package. Desktop and store distribution require separate builds, signing and verification.

1. Update root/desktop versions and lockfiles, Android's monotonic `versionCode`/`versionName`, and iOS marketing version.
2. Run type checks, unit/integration tests, build, `node scripts/verify-studio.mjs`, deterministic E2E and the experience matrix. Also record `npm audit --audit-level=moderate`, `npm run addon:probe`, `npm run source:health`, the v4.1 checklist gates from `docs/audits/checklist-v4.1-report.md` and the v5 library/streaming gates (`npm run test:library`, `npm run browser:library`, `MOCHI_LIVE=1 node --test tests/torrentio.test.mjs`) from `docs/audits/v5-library-streaming-report.md`. Test native packages and document unavailable gates.
3. Build artifacts from the same clean source; compute checksums and record the source SHA and tool versions. The manual native-artifact workflow builds without publishing.
4. Commit/tag/push, create a draft GitHub release, attach the tested artifacts/checksums, review, then publish.

Never attach an old build under a new version. Generated packages/runtime libraries are release assets, not committed source. Keep signing keys, `.mochi/`, `.env` and provider tokens excluded. Lockfiles fix dependency resolution; timestamps and build platforms can still change binary bytes. Checksums identify particular artifacts, not universal byte-for-byte reproducibility.
