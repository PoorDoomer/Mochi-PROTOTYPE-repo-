// Release consistency checks for Mochi. Run before dispatch and optionally
// against a deployed origin with `--live https://mochi.example.com`.
import { readFileSync } from "node:fs";

const failures = [];
const check = (condition, message) => {
  if (!condition) failures.push(message);
};
const read = (file) => readFileSync(file, "utf8");
const parseJson = (file) => JSON.parse(read(file));
const version = parseJson("package.json").version;
const semver = /^\d+\.\d+\.\d+(?:[-.][0-9A-Za-z.-]+)?$/;
check(semver.test(version), `package.json has invalid version "${version}"`);

const rootPkg = parseJson("package.json");
const desktopPkg = parseJson("desktop/package.json");
const rootLock = parseJson("package-lock.json");
const desktopLock = parseJson("desktop/package-lock.json");
check(rootPkg.version === version, "package.json version mismatch");
check(desktopPkg.version === version, "desktop/package.json version mismatch");
check(rootLock.version === version, "package-lock.json version mismatch");
check(rootLock.packages?.[""]?.version === version, "package-lock root package version mismatch");
check(desktopLock.version === version, "desktop/package-lock.json version mismatch");
check(desktopLock.packages?.[""]?.version === version, "desktop/package-lock root package version mismatch");

const gradle = read("android/app/build.gradle");
const androidName = gradle.match(/versionName\s+"([^"]+)"/)?.[1];
const androidCode = Number(gradle.match(/versionCode\s+(\d+)/)?.[1]);
check(androidName === version, `Android versionName "${androidName}" !== "${version}"`);
check(Number.isInteger(androidCode) && androidCode > 10, `Android versionCode ${androidCode} must be greater than 10`);

const ios = read("ios/App/App.xcodeproj/project.pbxproj");
const iosVersions = [...ios.matchAll(/MARKETING_VERSION = ([^;]+);/g)].map((m) => m[1].trim());
const iosBuilds = [...ios.matchAll(/CURRENT_PROJECT_VERSION = ([^;]+);/g)].map((m) => m[1].trim());
check(iosVersions.length > 0 && iosVersions.every((v) => v === version), `iOS MARKETING_VERSION values ${JSON.stringify([...new Set(iosVersions)])} !== "${version}"`);
check(iosBuilds.length > 0 && new Set(iosBuilds).size === 1, `iOS CURRENT_PROJECT_VERSION values are inconsistent: ${JSON.stringify([...new Set(iosBuilds)])}`);

const server = read("server/index.mjs");
const localServer = read("server/local/index.mjs");
const monitoring = read("server/monitoring.mjs");
const openapi = read("server/openapi.mjs");
check((server.match(/version:\s*"([^"]+)"/g) || []).every((line) => line.includes(`"${version}"`)), `server/index.mjs health version is not ${version}`);
check(localServer.includes(`version: "${version}"`), `server/local/index.mjs health version is not ${version}`);
check(monitoring.includes(`version = "${version}"`), `server/monitoring.mjs default version is not ${version}`);
const openapiInfoVersion = openapi.match(/info:\s*\{[\s\S]*?version:\s*"([^"]+)"/)?.[1];
check(openapiInfoVersion === version, `OpenAPI info version "${openapiInfoVersion}" !== "${version}"`);
const shell = read("src/components/Shell.tsx");
check(shell.includes(`"${version}"`), `Shell fallback version is not ${version}`);

async function live(baseArg) {
  const base = new URL(baseArg);
  const healthResponse = await fetch(new URL("/api/health", base), { signal: AbortSignal.timeout(15000) });
  check(healthResponse.ok, `/api/health returned ${healthResponse.status}`);
  const health = await healthResponse.json();
  check(health.status === "ok", `/api/health status is "${health.status}"`);
  check(health.version === version, `/api/health version "${health.version}" !== "${version}"`);
  const readyResponse = await fetch(new URL("/api/health/ready", base), { signal: AbortSignal.timeout(15000) });
  check(readyResponse.ok, `/api/health/ready returned ${readyResponse.status}`);
  const ready = await readyResponse.json();
  check(ready.status === "ok", `/api/health/ready status is "${ready.status}"`);
  const home = await fetch(base, { signal: AbortSignal.timeout(15000) });
  check(home.ok, `home returned ${home.status}`);
  for (const header of [
    "content-security-policy",
    "x-content-type-options",
    "referrer-policy",
    "x-frame-options",
    "permissions-policy",
  ]) {
    check(Boolean(home.headers.get(header)), `missing response header ${header}`);
  }
  if (base.protocol === "https:") {
    check(Boolean(home.headers.get("strict-transport-security")), "missing HSTS header on HTTPS origin");
  }
  console.log(`Live checks verified for ${base.origin} (health version ${health.version}).`);
}

const liveIndex = process.argv.indexOf("--live");
if (liveIndex >= 0) {
  const target = process.argv[liveIndex + 1] || process.env.MOCHI_LIVE_URL;
  check(Boolean(target), "--live requires a URL");
  if (target) {
    try {
      await live(target);
    } catch (error) {
      failures.push(`live check failed: ${error.message}`);
    }
  }
}

if (failures.length) {
  console.error("Release verification failed:");
  for (const failure of failures) console.error(` - ${failure}`);
  process.exit(1);
}
console.log(`Release version consistency verified (${version}, Android versionCode ${androidCode}).`);
