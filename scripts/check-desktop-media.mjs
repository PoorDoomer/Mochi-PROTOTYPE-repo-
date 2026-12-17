import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
const os = { win32: "win", darwin: "mac", linux: "linux" }[process.platform];
for (const name of ["ffmpeg", "ffprobe"]) {
  const bundled = path.resolve(
    "desktop/native",
    os,
    process.arch,
    "ffmpeg/bin",
    name + (process.platform === "win32" ? ".exe" : ""),
  );
  const target =
    existsSync(bundled) || process.platform === "win32" ? bundled : name;
  const r = spawnSync(target, ["-version"], {
    stdio: "ignore",
    shell: false,
    windowsHide: true,
  });
  if (r.error || r.status)
    throw Error(
      "Missing " +
        name +
        ". Build the pinned on-device tools using npm run media:build (docs/desktop.md). Linux/macOS source development can also use installed FFmpeg.",
    );
}
