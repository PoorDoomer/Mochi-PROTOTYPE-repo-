import { createMediaService } from "./service.mjs";
import { execFileSync } from "node:child_process";
for (const binary of ["ffmpeg", "ffprobe"]) {
  try {
    execFileSync(binary, ["-version"], { stdio: "ignore", timeout: 5000 });
  } catch {
    throw Error("Install FFmpeg and ffprobe before starting Mochi media.");
  }
}
const port = Number(process.env.MOCHI_MEDIA_PORT || 7400);
const publicUrl = new URL(
  process.env.MOCHI_MEDIA_PUBLIC_URL || "http://127.0.0.1:" + port,
);
if (publicUrl.protocol !== "https:" && publicUrl.hostname !== "127.0.0.1")
  throw Error("Public media service requires HTTPS.");
if (
  publicUrl.pathname !== "/" ||
  publicUrl.search ||
  publicUrl.hash ||
  publicUrl.username ||
  publicUrl.password
)
  throw Error("Use a media-service origin, without a path or credentials.");
const service = createMediaService({
  key: process.env.MOCHI_MEDIA_SERVICE_KEY,
  publicUrl: publicUrl.origin,
  origins: (process.env.MOCHI_MEDIA_ORIGINS || "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean),
  maxSessions: Number(process.env.MOCHI_MEDIA_MAX_SESSIONS || 4),
  maxEncoders: Number(process.env.MOCHI_MEDIA_MAX_ENCODERS || 2),
});
service.server.listen(port, process.env.MOCHI_MEDIA_BIND || "127.0.0.1", () =>
  console.log("Mochi media service is listening on port " + port),
);
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => void service.close().then(() => process.exit(0)));
