import { spawnSync } from "node:child_process";
import { mkdir, access, copyFile } from "node:fs/promises";
import path from "node:path";
const ndk = process.env.ANDROID_NDK_HOME;
if (!ndk)
  throw Error("Set ANDROID_NDK_HOME to Android NDK r28c (28.2.13676358).");
const host = process.platform === "darwin" ? "darwin-x86_64" : "linux-x86_64";
const tools = path.join(ndk, "toolchains/llvm/prebuilt", host, "bin");
for (const [abi, goarch, prefix] of [
  ["arm64-v8a", "arm64", "aarch64-linux-android"],
  ["x86_64", "amd64", "x86_64-linux-android"],
]) {
  const cc = path.join(tools, prefix + "24-clang");
  await access(cc);
  const dir = path.resolve("android/app/src/main/jniLibs", abi);
  await mkdir(dir, { recursive: true });
  const result = spawnSync(
    process.env.MOCHI_GO_BIN || "go",
    [
      "build",
      "-trimpath",
      "-buildmode=c-shared",
      "-ldflags=-s -w -checklinkname=0",
      "-o",
      path.join(dir, "libmochistream.so"),
      "./cmd/shared",
    ],
    {
      cwd: "native/stream",
      stdio: "inherit",
      env: {
        ...process.env,
        GOOS: "android",
        GOARCH: goarch,
        CGO_ENABLED: "1",
        CC: cc,
        CXX: cc + "++",
      },
    },
  );
  if (result.error || result.status)
    throw Error(`Native Android engine failed for ${abi}.`);
  await copyFile(
    path.join(
      ndk,
      "toolchains/llvm/prebuilt",
      host,
      "sysroot/usr/lib",
      prefix,
      "libc++_shared.so",
    ),
    path.join(dir, "libc++_shared.so"),
  );
}
console.log(
  "Android on-device torrent libraries built for arm64-v8a and x86_64.",
);
