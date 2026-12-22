/**
 * Minimal mpv JSON-IPC adapter for Mochi Desktop's pro playback tier.
 *
 * mpv remains an externally installed binary (or bundled by the packager);
 * this module only owns safe argument construction, line-based JSON IPC
 * parsing, property observation and lifecycle cleanup. No shell is used.
 */
import { spawn as defaultSpawn } from "node:child_process";
import { EventEmitter } from "node:events";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { randomBytes } from "node:crypto";

export function mpvPipePath(platform = process.platform, id) {
  const suffix =
    String(id || randomBytes(6).toString("hex"))
      .replace(/[^a-zA-Z0-9_-]/g, "")
      .slice(0, 40) || "mochi";
  return platform === "win32"
    ? `\\\\.\\pipe\\mochi-mpv-${suffix}`
    : path.join(os.tmpdir(), `mochi-mpv-${suffix}.sock`);
}

export function mpvTime(seconds) {
  const total = Math.max(0, Number(seconds) || 0);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = Math.floor(total % 60);
  const ms = Math.floor((total - Math.floor(total)) * 1000);
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${String(ms).padStart(3, "0")}`;
}

export function buildMpvArgs({
  url,
  ipcPath,
  startSeconds = 0,
  title = "",
  subtitleFiles = [],
  audioLanguage = "",
  audioId,
  sid,
  fullscreen = false,
  shaders = [],
  extra = [],
}) {
  if (typeof url !== "string" || !url) throw new Error("mpv requires a media URL.");
  const args = [
    "--no-config",
    "--force-window=yes",
    "--really-quiet",
    "--keep-open=no",
    "--input-ipc-server=" + ipcPath,
    "--idle=no",
  ];
  if (Number.isFinite(startSeconds) && startSeconds > 0)
    args.push("--start=" + startSeconds.toFixed(3));
  if (title) args.push("--title=" + String(title).slice(0, 200));
  if (audioLanguage) args.push("--alang=" + String(audioLanguage).slice(0, 40));
  if (Number.isInteger(audioId) && audioId >= 0) args.push("--aid=" + audioId);
  if (Number.isInteger(sid) && sid >= 0) args.push("--sid=" + sid);
  if (fullscreen) args.push("--fs");
  for (const subtitle of subtitleFiles) {
    if (typeof subtitle === "string" && subtitle) args.push("--sub-file=" + subtitle);
  }
  for (const shader of shaders) {
    if (typeof shader === "string" && shader) args.push("--glsl-shader=" + shader);
  }
  // Fixed option values only; `--` terminates option parsing before the URL.
  args.push("--", url);
  return [...args, ...extra];
}

export function parseMpvLine(line) {
  const text = typeof line === "string" ? line.trim() : "";
  if (!text) return null;
  try {
    const value = JSON.parse(text);
    return value && typeof value === "object" ? value : null;
  } catch {
    return null;
  }
}

export class MpvSession extends EventEmitter {
  constructor({
    binary = "mpv",
    args,
    ipcPath = mpvPipePath(),
    spawn = defaultSpawn,
    connect = (target) => net.createConnection(target),
    requestTimeoutMs = 4000,
    connectRetries = 30,
    connectDelayMs = 100,
  } = {}) {
    super();
    this.binary = binary;
    this.ipcPath = ipcPath;
    this.args = args || ["--no-config"];
    this.spawn = spawn;
    this.connect = connect;
    this.requestTimeoutMs = requestTimeoutMs;
    this.connectRetries = connectRetries;
    this.connectDelayMs = connectDelayMs;
    this.child = null;
    this.socket = null;
    this.buffer = "";
    this.nextRequestId = 1;
    this.pending = new Map();
    this.disposed = false;
  }

  async start() {
    if (this.child) return this;
    this.child = this.spawn(this.binary, this.args, {
      shell: false,
      windowsHide: true,
      stdio: ["ignore", "ignore", "ignore"],
    });
    this.child.once?.("exit", (code, signal) => {
      this.emit("exit", { code, signal });
      this.rejectAll(new Error("mpv process exited."));
    });
    this.child.once?.("error", (error) => {
      this.emit("error", error);
      this.rejectAll(error);
    });
    let lastError;
    for (let attempt = 0; attempt < this.connectRetries; attempt++) {
      if (this.disposed) throw new Error("mpv session was disposed.");
      try {
        this.socket = await new Promise((resolve, reject) => {
          const socket = this.connect(this.ipcPath);
          const timer = setTimeout(
            () => reject(new Error("mpv IPC connect timed out.")),
            this.requestTimeoutMs,
          );
          socket.once("connect", () => {
            clearTimeout(timer);
            resolve(socket);
          });
          socket.once("error", (error) => {
            clearTimeout(timer);
            reject(error);
          });
        });
        break;
      } catch (error) {
        lastError = error;
        await new Promise((resolve) => setTimeout(resolve, this.connectDelayMs));
      }
    }
    if (!this.socket) throw lastError || new Error("mpv IPC unavailable.");
    this.socket.setEncoding?.("utf8");
    this.socket.on("data", (chunk) => this.onData(chunk));
    this.socket.on("close", () => {
      this.rejectAll(new Error("mpv IPC connection closed."));
    });
    return this;
  }

  onData(chunk) {
    this.buffer += String(chunk);
    for (;;) {
      const newline = this.buffer.indexOf("\n");
      if (newline < 0) break;
      const message = parseMpvLine(this.buffer.slice(0, newline));
      this.buffer = this.buffer.slice(newline + 1);
      if (!message) continue;
      if (typeof message.request_id === "number") {
        const pending = this.pending.get(message.request_id);
        if (pending) {
          clearTimeout(pending.timer);
          this.pending.delete(message.request_id);
          if (message.error && message.error !== "success")
            pending.reject(new Error("mpv: " + message.error));
          else pending.resolve(message.data);
        }
      }
      this.emit("message", message);
      if (message.event) this.emit(message.event, message);
    }
  }

  command(command, extra) {
    if (this.disposed || !this.socket)
      return Promise.reject(new Error("mpv session is not connected."));
    const requestId = this.nextRequestId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(requestId);
        reject(new Error("mpv command timed out."));
      }, this.requestTimeoutMs);
      this.pending.set(requestId, { resolve, reject, timer });
      try {
        this.socket.write(
          JSON.stringify({
            command: Array.isArray(command) ? command : [command],
            request_id: requestId,
            ...(extra ? extra : {}),
          }) + "\n",
        );
      } catch (error) {
        clearTimeout(timer);
        this.pending.delete(requestId);
        reject(error);
      }
    });
  }

  observe(property, id = Math.floor(Math.random() * 1_000_000) + 1) {
    return this.command(["observe_property", id, property]);
  }

  async setProperty(property, value) {
    await this.command(["set_property", property, value]);
  }

  async getProperty(property) {
    return this.command(["get_property", property]);
  }

  rejectAll(error) {
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(error);
    }
    this.pending.clear();
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.rejectAll(new Error("mpv session was disposed."));
    try {
      this.socket?.end?.();
      this.socket?.destroy?.();
    } catch {}
    this.socket = null;
    try {
      this.child?.kill?.();
    } catch {}
    this.child = null;
  }
}
