// Desktop update discovery. The packaged app asks the public GitHub Releases
// feed for the newest desktop-* release and compares it with app.getVersion().
// This module is intentionally free of Electron imports so the release
// selection and URL checks can be unit-tested with Node.
export const RELEASE_REPOSITORY = "PoorDoomer/Mochi-PROTOTYPE-repo-";
export const RELEASES_API = `https://api.github.com/repos/${RELEASE_REPOSITORY}/releases?per_page=30`;
export const RELEASES_PAGE = `https://github.com/${RELEASE_REPOSITORY}/releases`;

/** Parse "desktop-v4.0.3-test", "v4.0.3" or "4.0.3" into semver pieces. */
export function parseVersion(value) {
  const raw = String(value ?? "")
    .trim()
    .replace(/^desktop-v/i, "")
    .replace(/^v/i, "");
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(raw);
  if (!match) return null;
  const prerelease = match[4] ? match[4].split(".").filter(Boolean) : [];
  if (match[4] && !prerelease.length) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease,
    normalized: match[4] ? `${match[1]}.${match[2]}.${match[3]}-${prerelease.join(".")}` : `${match[1]}.${match[2]}.${match[3]}`,
  };
}

function comparePrerelease(a, b) {
  if (!a.length && !b.length) return 0;
  if (!a.length) return 1;
  if (!b.length) return -1;
  const length = Math.max(a.length, b.length);
  for (let i = 0; i < length; i++) {
    if (a[i] === undefined) return -1;
    if (b[i] === undefined) return 1;
    if (a[i] === b[i]) continue;
    const aNumber = /^\d+$/.test(a[i]),
      bNumber = /^\d+$/.test(b[i]);
    if (aNumber && bNumber) return Number(a[i]) < Number(b[i]) ? -1 : 1;
    if (aNumber !== bNumber) return aNumber ? -1 : 1;
    return a[i] < b[i] ? -1 : 1;
  }
  return 0;
}

/** Standard semver ordering, tolerating a leading desktop-v/v prefix. */
export function compareVersions(a, b) {
  const left = typeof a === "string" ? parseVersion(a) : a;
  const right = typeof b === "string" ? parseVersion(b) : b;
  if (!left || !right) return 0;
  for (const key of ["major", "minor", "patch"])
    if (left[key] !== right[key]) return left[key] < right[key] ? -1 : 1;
  return comparePrerelease(left.prerelease, right.prerelease);
}

/** Only official release pages and assets may be opened by the desktop shell. */
export function isOfficialReleaseUrl(value) {
  if (typeof value !== "string" || value.length > 2048) return false;
  try {
    const url = new URL(value);
    if (
      url.protocol !== "https:" ||
      url.hostname !== "github.com" ||
      url.username ||
      url.password ||
      (url.port && url.port !== "443")
    )
      return false;
    const base = `/${RELEASE_REPOSITORY}/releases`;
    return url.pathname === base || url.pathname.startsWith(base + "/");
  } catch {
    return false;
  }
}

const matchesArch = (name, arch) =>
  arch === "arm64" || arch === "aarch64"
    ? /(?:arm64|aarch64)/i.test(name)
    : !/(?:arm64|aarch64)/i.test(name);

/** Pick the most convenient installer/download for the current platform. */
export function pickUpdateAsset(assets, platform = process.platform, arch = process.arch) {
  const usable = (Array.isArray(assets) ? assets : []).filter(
    (asset) =>
      asset &&
      typeof asset.name === "string" &&
      typeof asset.browser_download_url === "string" &&
      isOfficialReleaseUrl(asset.browser_download_url) &&
      !/sha256|checksum/i.test(asset.name),
  );
  const find = (pattern, preferArch = false) =>
    usable.find(
      (asset) =>
        pattern.test(asset.name) &&
        (!preferArch || matchesArch(asset.name, arch)),
    );
  if (platform === "win32")
    return (
      find(/setup.*\.exe$/i) ||
      find(/\.exe$/i) ||
      (arch === "arm64" ? find(/\.exe$/i) : undefined)
    );
  if (platform === "darwin")
    return (
      find(/\.dmg$/i, true) ||
      usable.find(
        (asset) => /\.dmg$/i.test(asset.name),
      )
    );
  if (platform === "linux")
    return find(/\.appimage$/i, true) || find(/\.appimage$/i);
  return undefined;
}

function releaseVersion(release) {
  const match = /^desktop-v(.+)$/i.exec(String(release?.tag_name || "").trim());
  return match ? parseVersion(match[1]) : null;
}

/** Select the newest non-draft desktop release newer than the running app. */
export function selectLatestDesktopRelease(
  releases,
  currentVersion,
  { platform = process.platform, arch = process.arch } = {},
) {
  const current = parseVersion(currentVersion);
  if (!current) return { available: false, currentVersion: String(currentVersion || "") };
  let newest;
  for (const release of Array.isArray(releases) ? releases : []) {
    if (!release || release.draft) continue;
    const version = releaseVersion(release);
    if (!version) continue;
    if (!newest || compareVersions(version, newest.version) > 0) {
      newest = { release, version };
      continue;
    }
    if (
      compareVersions(version, newest.version) === 0 &&
      String(release.published_at || "") > String(newest.release.published_at || "")
    )
      newest = { release, version };
  }
  if (!newest || compareVersions(newest.version, current) <= 0)
    return { available: false, currentVersion: current.normalized };
  const { release, version } = newest;
  const asset = pickUpdateAsset(release.assets, platform, arch);
  const pageUrl = isOfficialReleaseUrl(release.html_url)
    ? release.html_url
    : `${RELEASES_PAGE}/tag/${encodeURIComponent(release.tag_name)}`;
  return {
    available: true,
    currentVersion: current.normalized,
    latestVersion: version.normalized,
    tagName: release.tag_name,
    releaseName: String(release.name || `Mochi Desktop ${version.normalized}`).slice(0, 160),
    notes: String(release.body || "").trim().slice(0, 1600),
    publishedAt: release.published_at || "",
    prerelease: !!release.prerelease,
    pageUrl,
    downloadUrl: asset?.browser_download_url || pageUrl,
    assetName: asset?.name || "",
  };
}

export async function checkForDesktopUpdate({
  currentVersion,
  platform = process.platform,
  arch = process.arch,
  fetchImpl = globalThis.fetch,
  endpoint = RELEASES_API,
  timeoutMs = 8000,
} = {}) {
  if (typeof fetchImpl !== "function") throw Error("Update checks are unavailable.");
  const current = parseVersion(currentVersion);
  if (!current) return { available: false, currentVersion: String(currentVersion || "") };
  const response = await fetchImpl(endpoint, {
    headers: {
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": `Mochi-Desktop/${current.normalized}`,
    },
    signal: AbortSignal.timeout(timeoutMs),
    redirect: "error",
  });
  if (!response.ok)
    throw Error(
      response.status === 403 || response.status === 429
        ? "GitHub limited update checks right now. Try again later."
        : `Update check failed (${response.status}).`,
    );
  const releases = await response.json();
  if (!Array.isArray(releases)) throw Error("Unexpected update response.");
  return selectLatestDesktopRelease(releases, current.normalized, { platform, arch });
}
