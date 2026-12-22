import { Agent, fetch as streamFetch } from "undici";
import { fork, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
const loopbackAgent = new Agent();

// The packaged native engine uses the same private worker contract as the
// legacy Node worker. No renderer receives process access or control routes.
export function nativeWorker(binary, spawnProcess = spawn) {
  return (_filename, _args, options) => {
    const child = spawnProcess(binary, [], {
      ...options,
      stdio: ["pipe", "pipe", "ignore"],
    });
    let buffered = "";
    child.connected = true;
    child.send = (message, callback = () => {}) => {
      if (message.type === "stop") {
        child.connected = false;
        child.stdin.end();
        callback();
      } else {
        child.stdin.write(
          JSON.stringify({ hash: message.hash, testPeer: message.testPeer }) +
            "\n",
          callback,
        );
      }
    };
    child.stdin.on("error", (error) => child.emit("error", error));
    child.stdout.on("data", (chunk) => {
      buffered += chunk.toString();
      if (buffered.length > 4 * 1024 * 1024) {
        child.kill();
        child.emit(
          "error",
          Error("Native engine response exceeded its limit."),
        );
        return;
      }
      if (!buffered.includes("\n")) return;
      try {
        const result = JSON.parse(buffered.slice(0, buffered.indexOf("\n")));
        buffered = "";
        if (result.error) return child.emit("message", { error: result.error });
        const url = new URL(result.url);
        if (
          url.protocol !== "http:" ||
          url.hostname !== "127.0.0.1" ||
          url.pathname !== "/" ||
          !/^[a-f0-9]{64}$/.test(result.token) ||
          !Array.isArray(result.files) ||
          !result.files.length ||
          result.files.length > 1000 ||
          result.files.some(
            (f) =>
              !Number.isSafeInteger(f.index) ||
              f.index < 0 ||
              typeof f.name !== "string" ||
              !Number.isSafeInteger(f.size) ||
              f.size <= 0,
          )
        )
          throw Error("Invalid native engine handshake.");
        child.emit("message", { ...result, url: url.origin, ready: true });
      } catch (error) {
        child.emit("error", error);
      }
    });
    return child;
  };
}

export function torrentBridge({
  spawnWorker = fork,
  workerProfile,
  engineBinary,
} = {}) {
  if (engineBinary) spawnWorker = nativeWorker(engineBinary);
  let child, state, capability, cancelPending, activeHash = "", activeTestPeer = "";
  const stop = () => {
    cancelPending?.(Error("Torrent worker stopped or superseded."));
    cancelPending = null;
    const previous = child;
    child = state = capability = null;
    activeHash = activeTestPeer = "";
    if (!previous) return;
    if (previous.connected) previous.send({ type: "stop" }, () => {});
    const timer = setTimeout(() => previous.kill(), 3000);
    timer.unref();
    previous.once("exit", () => clearTimeout(timer));
  };
  async function readStats() {
    if (!state || !child) return null;
    try {
      const response = await streamFetch(state.url + "/stats", {
        dispatcher: loopbackAgent,
        headers: { "x-mochi-native-token": state.token },
        signal: AbortSignal.timeout(2000),
      });
      if (!response.ok) return null;
      return await response.json();
    } catch {
      return null;
    }
  }
  return {
    stop,
    stats: readStats,
    async start(hash, testPeer) {
      const normalized = String(hash || "").toLowerCase();
      if (!/^[a-f0-9]{40}$/.test(normalized))
        throw Error("Invalid torrent identifier.");
      // Season-pack / same-release continuity: reusing the live swarm keeps
      // DHT, peers and verified pieces warm when moving between episodes that
      // live in the same torrent (the engine already streams any file index).
      if (
        state &&
        child &&
        activeHash === normalized &&
        activeTestPeer === String(testPeer || "")
      ) {
        return { files: state.files, token: capability, reused: true };
      }
      stop();
      activeHash = normalized;
      activeTestPeer = String(testPeer || "");
      const current = spawnWorker(
        new URL("./torrent-child.mjs", import.meta.url),
        [],
        {
          stdio: ["ignore", "ignore", "ignore", "ipc"],
          serialization: "advanced",
          env: {
            ...Object.fromEntries(
              [
                "PATH",
                "LD_LIBRARY_PATH",
                "TMPDIR",
                "TEMP",
                "TMP",
                "SystemRoot",
                "WINDIR",
              ]
                .filter((k) => process.env[k])
                .map((k) => [k, process.env[k]]),
            ),
            ELECTRON_RUN_AS_NODE: "1",
          },
        },
      );
      child = current;
      const token = randomBytes(32).toString("hex");
      const ready = await new Promise((resolve, reject) => {
        let settled = false;
        const finish = (error, result) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          current.off("message", message);
          if (child === current) cancelPending = null;
          error ? reject(error) : resolve(result);
        };
        const timer = setTimeout(() => {
          finish(Error("Torrent metadata timed out."));
          if (child === current) stop();
        }, 95000);
        const message = (m) => {
          if (child !== current) return;
          if (m.error) {
            finish(Error(m.error));
            stop();
          } else if (m.ready) finish(null, m);
        };
        cancelPending = (error) => finish(error);
        current.once("error", (error) => {
          finish(error);
          if (child === current) stop();
        });
        current.once("exit", () => {
          finish(Error("Torrent worker stopped."));
          if (child === current) child = state = capability = null;
        });
        current.on("message", message);
        current.send(
          {
            type: "start",
            hash,
            ...(testPeer ? { testPeer } : {}),
            ...(workerProfile ? { profile: workerProfile } : {}),
          },
          (error) => {
            if (error) {
              finish(error);
              if (child === current) stop();
            }
          },
        );
      });
      // stop/start can run between readiness and this continuation.
      if (child !== current) throw Error("Torrent startup was superseded.");
      state = ready;
      capability = token;
      activeHash = normalized;
      activeTestPeer = String(testPeer || "");
      return { files: ready.files, token };
    },
    resolveInput(url) {
      const u = new URL(url);
      if (
        u.pathname !== "/api/native-torrent/stream" ||
        u.searchParams.get("token") !== capability
      )
        throw Error("Invalid torrent stream capability.");
      return this.input(Number(u.searchParams.get("index")));
    },
    input(index) {
      if (!state || !state.files.some((file) => file.index === index))
        throw Error("Unknown torrent file.");
      return {
        url: state.url + "/?index=" + index,
        headers: "x-mochi-native-token: " + state.token + "\r\n",
      };
    },
    async handle(request) {
      const u = new URL(request.url),
        session = state;
      if (
        u.pathname !== "/api/native-torrent/stream" &&
        u.pathname !== "/api/native-torrent/stats"
      )
        return null;
      if (!session || u.searchParams.get("token") !== capability)
        return new Response("Invalid stream capability", { status: 403 });
      const origin = request.headers.get("origin");
      if (origin && origin !== u.origin)
        return new Response("Invalid origin", { status: 403 });
      if (u.pathname === "/api/native-torrent/stats") {
        if (!["GET", "HEAD"].includes(request.method))
          return new Response("Method not allowed", { status: 405 });
        const stats = await readStats();
        return stats
          ? new Response(JSON.stringify(stats), {
              headers: {
                "Content-Type": "application/json",
                "Cache-Control": "no-store",
                "X-Content-Type-Options": "nosniff",
              },
            })
          : new Response("Telemetry unavailable", { status: 503 });
      }
      const index = Number(u.searchParams.get("index"));
      if (!session.files.some((f) => f.index === index))
        return new Response("Unknown file", { status: 404 });
      if (!["GET", "HEAD"].includes(request.method))
        return new Response("Method not allowed", { status: 405 });
      const r = await streamFetch(session.url + "/?index=" + index, {
        dispatcher: loopbackAgent,
        method: request.method,
        headers: {
          "x-mochi-native-token": session.token,
          ...(request.headers.has("range")
            ? { Range: request.headers.get("range") }
            : {}),
        },
        signal: request.signal,
      });
      return new Response(r.body, { status: r.status, headers: r.headers });
    },
  };
}
