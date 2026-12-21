import { test } from "node:test";
import assert from "node:assert/strict";
import {
  checkForDesktopUpdate,
  compareVersions,
  isOfficialReleaseUrl,
  parseVersion,
  pickUpdateAsset,
  selectLatestDesktopRelease,
} from "../server/update.mjs";

const release = (tag, overrides = {}) => ({
  tag_name: tag,
  name: "Mochi Desktop " + tag,
  draft: false,
  prerelease: tag.endsWith("-test"),
  html_url:
    "https://github.com/PoorDoomer/Mochi-PROTOTYPE-repo-/releases/tag/" + tag,
  published_at: "2026-12-21T12:00:00Z",
  body: "Release notes",
  assets: [],
  ...overrides,
});

const asset = (name) => ({
  name,
  browser_download_url:
    "https://github.com/PoorDoomer/Mochi-PROTOTYPE-repo-/releases/download/desktop-v4.0.3-test/" +
    name,
});

test("desktop version parsing and semver comparison", () => {
  assert.deepEqual(parseVersion("desktop-v4.0.2-test"), {
    major: 4,
    minor: 0,
    patch: 2,
    prerelease: ["test"],
    normalized: "4.0.2-test",
  });
  assert.equal(parseVersion("v4.0.2").normalized, "4.0.2");
  assert.equal(parseVersion("unknown"), null);
  assert.ok(compareVersions("4.0.3", "4.0.2") > 0);
  assert.ok(compareVersions("4.0.10", "4.0.9") > 0);
  assert.ok(compareVersions("4.0.3-test", "4.0.3") < 0);
  assert.ok(compareVersions("4.0.3-test.2", "4.0.3-test") > 0);
  assert.ok(compareVersions("desktop-v4.1.0-test", "4.0.2") > 0);
  assert.equal(compareVersions("4.0.2", "4.0.2"), 0);
});

test("newest desktop release wins, drafts and other platforms are ignored", () => {
  const releases = [
    release("android-v9.0.0-test"),
    release("desktop-v9.9.9-test", { draft: true }),
    release("desktop-v4.0.2-test"),
    release("desktop-v4.0.3-test", {
      published_at: "2026-12-22T12:00:00Z",
      html_url:
        "https://github.com/PoorDoomer/Mochi-PROTOTYPE-repo-/releases/tag/desktop-v4.0.3-test",
      assets: [
        asset("SHA256SUMS.txt"),
        asset("Mochi-4.0.3.AppImage"),
        asset("Mochi-4.0.3-arm64.dmg"),
        asset("Mochi-Setup-4.0.3.exe"),
      ],
    }),
  ];
  const windows = selectLatestDesktopRelease(releases, "4.0.2", {
    platform: "win32",
    arch: "x64",
  });
  assert.equal(windows.available, true);
  assert.equal(windows.latestVersion, "4.0.3-test");
  assert.equal(windows.currentVersion, "4.0.2");
  assert.equal(windows.assetName, "Mochi-Setup-4.0.3.exe");
  assert.match(windows.downloadUrl, /Mochi-Setup-4\.0\.3\.exe$/);
  assert.equal(windows.prerelease, true);
  assert.equal(windows.pageUrl, releases[3].html_url);
  const linux = selectLatestDesktopRelease(releases, "4.0.2", {
    platform: "linux",
    arch: "x64",
  });
  assert.equal(linux.assetName, "Mochi-4.0.3.AppImage");
  const mac = selectLatestDesktopRelease(releases, "4.0.2", {
    platform: "darwin",
    arch: "arm64",
  });
  assert.equal(mac.assetName, "Mochi-4.0.3-arm64.dmg");
  const current = selectLatestDesktopRelease(releases, "4.0.3-test", {
    platform: "win32",
    arch: "x64",
  });
  assert.equal(current.available, false);
  assert.deepEqual(
    selectLatestDesktopRelease(releases, "not-a-version"),
    { available: false, currentVersion: "not-a-version" },
  );
});

test("update release URLs must stay on the official repository", () => {
  assert.equal(
    isOfficialReleaseUrl(
      "https://github.com/PoorDoomer/Mochi-PROTOTYPE-repo-/releases/tag/desktop-v4.0.3-test",
    ),
    true,
  );
  assert.equal(
    isOfficialReleaseUrl(
      "https://github.com/PoorDoomer/Mochi-PROTOTYPE-repo-/releases/download/desktop-v4.0.3-test/Mochi-Setup-4.0.3.exe",
    ),
    true,
  );
  assert.equal(
    isOfficialReleaseUrl(
      "http://github.com/PoorDoomer/Mochi-PROTOTYPE-repo-/releases/tag/desktop-v4.0.3-test",
    ),
    false,
  );
  assert.equal(
    isOfficialReleaseUrl(
      "https://github.com.evil.example/PoorDoomer/Mochi-PROTOTYPE-repo-/releases/tag/x",
    ),
    false,
  );
  assert.equal(
    isOfficialReleaseUrl(
      "https://github.com/Other/repo/releases/tag/desktop-v4.0.3-test",
    ),
    false,
  );
  assert.equal(
    isOfficialReleaseUrl(
      "https://user:pass@github.com/PoorDoomer/Mochi-PROTOTYPE-repo-/releases/tag/x",
    ),
    false,
  );
  assert.equal(
    isOfficialReleaseUrl(
      "https://github.com/PoorDoomer/Mochi-PROTOTYPE-repo-/releases/../../Other/repo",
    ),
    false,
  );
  assert.equal(
    pickUpdateAsset(
      [
        {
          name: "Mochi-Setup-4.0.3.exe",
          browser_download_url: "https://evil.example/Mochi-Setup-4.0.3.exe",
        },
      ],
      "win32",
      "x64",
    ),
    undefined,
  );
});

test("checkForDesktopUpdate sends GitHub headers and reports failures clearly", async () => {
  const seen = [];
  const result = await checkForDesktopUpdate({
    currentVersion: "4.0.2",
    platform: "win32",
    arch: "x64",
    fetchImpl: async (url, options) => {
      seen.push({ url, options });
      return new Response(
        JSON.stringify([
          release("desktop-v4.0.3-test", {
            assets: [asset("Mochi-Setup-4.0.3.exe")],
          }),
        ]),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    },
  });
  assert.equal(result.available, true);
  assert.equal(result.latestVersion, "4.0.3-test");
  assert.equal(seen.length, 1);
  assert.match(seen[0].url, /api\.github\.com\/repos\/PoorDoomer\/Mochi-PROTOTYPE-repo-\/releases/);
  assert.equal(seen[0].options.headers.Accept, "application/vnd.github+json");
  assert.match(seen[0].options.headers["User-Agent"], /^Mochi-Desktop\/4\.0\.2$/);
  await assert.rejects(
    checkForDesktopUpdate({
      currentVersion: "4.0.2",
      fetchImpl: async () => new Response("{}", { status: 403 }),
    }),
    /GitHub limited update checks/,
  );
  await assert.rejects(
    checkForDesktopUpdate({
      currentVersion: "4.0.2",
      fetchImpl: async () => new Response('{"message":"nope"}', { status: 200 }),
    }),
    /Unexpected update response/,
  );
});
