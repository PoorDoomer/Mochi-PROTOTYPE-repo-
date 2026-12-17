import { spawnSync } from "node:child_process";
import { mkdir, copyFile } from "node:fs/promises";
import path from "node:path";
const platform = process.env.MOCHI_STREAM_OS || process.platform;
const target =
  { win32: "windows", darwin: "darwin", linux: "linux" }[platform] || platform;
const arch = { x64: "amd64", arm64: "arm64" }[
  process.env.MOCHI_STREAM_ARCH || process.arch
];
if (!arch || !["windows", "darwin", "linux"].includes(target))
  throw Error("Unsupported desktop stream target.");
const packageOS = { windows: "win", darwin: "mac", linux: "linux" }[target];
const packageArch = arch === "amd64" ? "x64" : "arm64";
const directory = path.resolve("desktop/native", packageOS, packageArch);
await mkdir(directory, { recursive: true });
const output = path.join(
  directory,
  "mochi-stream" + (target === "windows" ? ".exe" : ""),
);
if (process.env.MOCHI_NATIVE_BINARY)
  await copyFile(process.env.MOCHI_NATIVE_BINARY, output);
else {
  const result = spawnSync(
    process.env.MOCHI_GO_BIN || "go",
    [
      "build",
      "-trimpath",
      "-ldflags=-s -w -checklinkname=0",
      "-o",
      output,
      "./cmd/mochi-stream",
    ],
    {
      cwd: "native/stream",
      stdio: "inherit",
      env: { ...process.env, GOOS: target, GOARCH: arch, CGO_ENABLED: "0" },
    },
  );
  if (result.error || result.status)
    throw Error(
      "Mochi Stream build failed. Install the Go version in native/stream/go.mod, or supply MOCHI_NATIVE_BINARY.",
    );
}
console.log(`Mochi Stream built for ${target}/${arch}.`);
