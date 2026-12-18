import { spawnSync } from "node:child_process";
import { mkdir, copyFile, writeFile, readFile, rm } from "node:fs/promises";
import path from "node:path";
if (process.platform !== "darwin")
  throw Error("iOS streaming requires macOS, Xcode and the Apple SDKs.");
const run = (cmd, args, options = {}) => {
  const result = spawnSync(cmd, args, { encoding: "utf8", ...options });
  if (result.error || result.status)
    throw Error(result.stderr || result.error?.message || cmd + " failed");
  return result.stdout.trim();
};
const root = path.resolve("native/stream/build/ios");
await mkdir(root, { recursive: true });
const libraries = [];
for (const [sdk, target] of [
  ["iphoneos", "arm64-apple-ios15.0"],
  ["iphonesimulator", "arm64-apple-ios15.0-simulator"],
]) {
  const dir = path.join(root, sdk);
  await mkdir(dir, { recursive: true });
  const sdkRoot = run("xcrun", ["--sdk", sdk, "--show-sdk-path"]);
  const clang = run("xcrun", ["--sdk", sdk, "--find", "clang"]);
  const archive = path.join(dir, "libMochiStreamCore.a");
  run(
    process.env.MOCHI_GO_BIN || "go",
    [
      "build",
      "-trimpath",
      "-buildmode=c-archive",
      "-ldflags=-s -w -checklinkname=0",
      "-o",
      archive,
      "./cmd/shared",
    ],
    {
      cwd: "native/stream",
      env: {
        ...process.env,
        GOOS: "ios",
        GOARCH: "arm64",
        CGO_ENABLED: "1",
        CC: clang,
        CGO_CFLAGS: `-target ${target} -isysroot ${sdkRoot}`,
        CGO_CXXFLAGS: `-target ${target} -isysroot ${sdkRoot}`,
        CGO_LDFLAGS: `-target ${target} -isysroot ${sdkRoot} -lc++`,
      },
    },
  );
  const headers = path.join(dir, "headers");
  await mkdir(headers, { recursive: true });
  await copyFile(
    archive.replace(/\.a$/, ".h"),
    path.join(headers, "MochiStreamCore.h"),
  );
  await writeFile(
    path.join(headers, "module.modulemap"),
    'module MochiStreamCore { header "MochiStreamCore.h" export * }\n',
  );
  libraries.push("-library", archive, "-headers", headers);
}
// SwiftPM resolves local binary targets relative to the package root and
// rejects targets outside that directory. Keep derived code out of Git.
const output = path.resolve("ios/App/CapApp-SPM/MochiStreamCore.xcframework");
await rm(output, { recursive: true, force: true });
run("xcodebuild", ["-create-xcframework", ...libraries, "-output", output]);
// Run after cap sync: Capacitor regenerates this package manifest.
const file = "ios/App/CapApp-SPM/Package.swift";
let manifest = await readFile(file, "utf8");
if (!manifest.includes('name: "MochiStreamCore"')) {
  manifest = manifest.replace(
    /^    targets: \[/m,
    '    targets: [\n        .binaryTarget(name: "MochiStreamCore", path: "MochiStreamCore.xcframework"),',
  );
  manifest = manifest.replace(
    "            dependencies: [",
    '            dependencies: [\n                "MochiStreamCore",',
  );
  await writeFile(file, manifest);
}
console.log(
  "iOS device and Apple Silicon simulator streaming libraries built. Validate the Xcode app before release.",
);

if(!manifest.includes('.binaryTarget(name: "MochiStreamCore", path: "MochiStreamCore.xcframework")') ||
   !manifest.includes('"MochiStreamCore",\n                .product('))
  throw Error("Missing iOS binary target. Run cap sync ios and inspect the generated Swift package.");
