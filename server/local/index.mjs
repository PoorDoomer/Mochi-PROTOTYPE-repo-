import http from "node:http";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { readFile, stat, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";
import { lookup } from "node:dns";
import { isIP } from "node:net";
import { promisify } from "node:util";
import { brotliCompress, gzip, constants as zlibConstants } from "node:zlib";
import { Agent, setGlobalDispatcher } from "undici";
import { openDatabase } from "./sqlite.mjs";
import { createAuth } from "./auth.mjs";
import {
  createIdentityService,
  parseIdentityConfig,
  parsePublicOrigin,
} from "./identity.mjs";
import worker from "../index.mjs";
import { json } from "../security.mjs";
import { staticHeaders } from "../static.mjs";
import { createMonitoring, monitoringEnabled } from "../monitoring.mjs";
const directory = path.dirname(fileURLToPath(import.meta.url));
const brotli = promisify(brotliCompress),
  gzipAsync = promisify(gzip);
const compressibleType =
  /^(?:text\/|application\/(?:javascript|json|manifest\+json|xml|wasm)|image\/svg\+xml)/i;
const staticCache = new Map();
const STATIC_CACHE_LIMIT = 32 * 1024 * 1024;
let staticCacheBytes = 0;
function staticEntryCost(entry) {
  let total = entry.raw.byteLength;
  for (const buffer of Object.values(entry.encodings)) total += buffer.byteLength;
  return total;
}
function rememberStatic(file, entry) {
  const previous = staticCache.get(file);
  if (previous) {
    staticCache.delete(file);
    staticCacheBytes -= previous.cost;
  }
  entry.cost = staticEntryCost(entry);
  staticCache.set(file, entry);
  staticCacheBytes += entry.cost;
  while (staticCache.size > 1 && staticCacheBytes > STATIC_CACHE_LIMIT) {
    const [oldestKey, oldest] = staticCache.entries().next().value;
    staticCache.delete(oldestKey);
    staticCacheBytes -= oldest.cost;
  }
}
function addStaticEncoding(file, entry, encoding, buffer) {
  entry.encodings[encoding] = buffer;
  const cost = staticEntryCost(entry);
  staticCacheBytes += cost - entry.cost;
  entry.cost = cost;
  if (staticCache.get(file) === entry) {
    staticCache.delete(file);
    staticCache.set(file, entry);
  }
  while (staticCache.size > 1 && staticCacheBytes > STATIC_CACHE_LIMIT) {
    const [oldestKey, oldest] = staticCache.entries().next().value;
    staticCache.delete(oldestKey);
    staticCacheBytes -= oldest.cost;
  }
}
const mime = {
  ".webp": "image/webp",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".wasm": "application/wasm",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".vtt": "text/vtt; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".zip": "application/zip",
};
export function publicAddress(address) {
  if (address.includes(":"))
    return (
      !/^(::|fc|fd|fe[89ab]|ff)/i.test(address) &&
      !address.toLowerCase().includes("ffff:")
    );
  const [a, b] = address.split(".").map(Number);
  return (
    a > 0 &&
    a !== 10 &&
    a !== 127 &&
    a < 224 &&
    !(a === 169 && b === 254) &&
    !(a === 172 && b >= 16 && b <= 31) &&
    !(a === 192 && b === 168) &&
    !(a === 100 && b >= 64 && b <= 127) &&
    !(a === 198 && (b === 18 || b === 19))
  );
}
export function guardedLookup(hostname, options, callback) {
  lookup(hostname, { all: true }, (error, addresses) => {
    if (error) return callback(error);
    if (!addresses.length || addresses.some((a) => !publicAddress(a.address)))
      return callback(
        new Error("Source DNS resolves to a private or reserved address."),
      );
    // Pass the checked address into the connection itself; there is no second DNS resolution.
    if (options.all) return callback(null, addresses);
    const chosen =
      addresses.find((a) => !options.family || a.family === options.family) ||
      addresses[0];
    callback(null, chosen.address, chosen.family);
  });
}
function requestClientIp(req, proxied) {
  const socket = String(req.socket?.remoteAddress || "").replace(/^::ffff:/, "");
  if (proxied) {
    const real = String(req.headers["x-real-ip"] || "").trim();
    const forwarded = String(req.headers["x-forwarded-for"] || "")
      .split(",")[0]
      .trim();
    for (const candidate of [real, forwarded]) {
      const clean = candidate.replace(/^::ffff:/, "");
      if (isIP(clean)) return clean;
    }
  }
  return isIP(socket) ? socket : "unknown";
}

export async function startLocal({
  port = 0,
  dataDir = path.resolve(".mochi"),
  assetsDir = path.resolve(directory, "../../dist/client"),
  migrationsDir = path.resolve(directory, "../../drizzle"),
  guardDns = true,
  publicOrigin = null,
  identity = null,
  allowRegistration = true,
  inviteCode = "",
  nativeHandler,
  monitoring,
} = {}) {
  const normalizedOrigin = parsePublicOrigin(publicOrigin);
  if (identity && !normalizedOrigin)
    throw Error("A public origin is required when identity auth is enabled.");
  const metrics =
    monitoring ||
    createMonitoring({
      enabled: monitoringEnabled(process.env),
      service: "mochi-local",
      version: "5.0.0",
    });
  if (guardDns)
    setGlobalDispatcher(
      new Agent({
        // Pooled upstream transport shared by provider and image requests.
        // Every connection still resolves through guardedLookup (public
        // addresses only, pinned to the checked result).
        connections: 32,
        pipelining: 1,
        keepAliveTimeout: 30000,
        keepAliveMaxTimeout: 60000,
        connect: { lookup: guardedLookup },
        headersTimeout: 15000,
        bodyTimeout: 15000,
      }),
    );
  await mkdir(dataDir, { recursive: true, mode: 0o700 });
  const vaultFile = path.join(dataDir, "integration-key");
  let vaultKey;
  try {
    vaultKey = await readFile(vaultFile, "utf8");
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
    vaultKey = randomBytes(32).toString("hex");
    await writeFile(vaultFile, vaultKey, { mode: 0o600 });
  }
  const DB = openDatabase(path.join(dataDir, "mochi.sqlite"), migrationsDir);
  const setupCode = randomBytes(18).toString("base64url"),
    auth = createAuth(DB.raw, setupCode, {
      secure: Boolean(normalizedOrigin),
      identity: Boolean(identity),
      ownerEmail: identity?.ownerEmail || "",
      allowRegistration,
      inviteCode,
    });
  const identityService = identity
    ? createIdentityService({
        config: identity,
        publicOrigin: normalizedOrigin,
        db: DB.raw,
        auth,
      })
    : null;
  if (!identity && !auth.configured())
    await writeFile(path.join(dataDir, "owner-setup.txt"), setupCode, {
      mode: 0o600,
    });
  const server = http.createServer(async (req, res) => {
    const started = Date.now();
      try {
      const host = req.headers.host;
      const expectedHost = normalizedOrigin
        ? normalizedOrigin.host
        : `127.0.0.1:${server.address().port}`;
      if (!host || host !== expectedHost) {
        res.writeHead(403);
        res.end(
          normalizedOrigin
            ? "Use the configured Mochi origin."
            : "Use the loopback Mochi address.",
        );
        return;
      }
      const origin = normalizedOrigin ? normalizedOrigin.origin : `http://${host}`,
        url = new URL(req.url, origin);
      const headers = new Headers(req.headers);
      for (const key of [...headers.keys()])
        if (key.startsWith("oai-") || key.startsWith("x-mochi-"))
          headers.delete(key);
      const disconnected = new AbortController();
      res.once("close", () => {
        if (!res.writableFinished) disconnected.abort();
      });
      const request = new Request(url, {
        signal: disconnected.signal,
        method: req.method,
        headers,
        ...(!["GET", "HEAD"].includes(req.method)
          ? { body: ReadableStream.from(req), duplex: "half" }
          : {}),
      });
      let response;
      if (nativeHandler) response = await nativeHandler(request);
      if (response) {
      } else if (url.pathname.startsWith("/api/auth/identity/")) {
        if (!identityService) response = new Response("Not found", { status: 404 });
        else if (url.pathname === "/api/auth/identity/login")
          response = await identityService.login(request, {
            clientIp: requestClientIp(req, Boolean(normalizedOrigin)),
          });
        else if (url.pathname === "/api/auth/identity/callback")
          response = await identityService.callback(request);
        else response = new Response("Not found", { status: 404 });
      } else if (url.pathname.startsWith("/api/local-auth/"))
        response = await auth.handle(request, {
          clientIp: requestClientIp(req, Boolean(normalizedOrigin)),
        });
      else if (
        url.pathname === "/auth/signin" ||
        url.pathname === "/signin-with-chatgpt"
      )
        response = Response.redirect(
          origin +
            (identityService
              ? "/api/auth/identity/login"
              : "/local-auth") +
            "?return_to=" +
            encodeURIComponent(url.searchParams.get("return_to") || "/"),
          302,
        );
      else if (
        url.pathname === "/auth/signout" ||
        url.pathname === "/signout-with-chatgpt"
      )
        response = Response.redirect(origin + "/local-auth?signout=1", 302);
      else if (
        url.pathname.startsWith("/api/") ||
        url.pathname.startsWith("/addons/mochi/")
      ) {
        const user = auth.identity(request);
        if (user) {
          headers.set("oai-authenticated-user-id", user.id);
          headers.set("oai-authenticated-user-email", user.email);
          headers.set(
            "oai-authenticated-user-full-name",
            encodeURIComponent(user.name),
          );
          headers.set(
            "oai-authenticated-user-full-name-encoding",
            "percent-encoded-utf-8",
          );
        }
        const trusted = new Request(request, { headers });
        response = await worker.fetch(trusted, {
          DB,
          ADMIN_EMAIL: user?.admin ? user.email : "",
          LOCAL_RUNTIME: "true",
          INTEGRATION_KEY: vaultKey,
          MONITORING: metrics,
          MOCHI_SITE_NAME: process.env.MOCHI_SITE_NAME || "",
          MOCHI_SITE_OPERATOR: process.env.MOCHI_SITE_OPERATOR || "",
          MOCHI_CONTACT_EMAIL: process.env.MOCHI_CONTACT_EMAIL || "",
          MOCHI_ABUSE_EMAIL: process.env.MOCHI_ABUSE_EMAIL || "",
          MOCHI_PRIVACY_URL: process.env.MOCHI_PRIVACY_URL || "",
          MOCHI_TERMS_URL: process.env.MOCHI_TERMS_URL || "",
          });
      } else {
        let name = decodeURIComponent(url.pathname);
        if (name === "/api-docs" || name === "/api-docs/")
          name = "/api-docs/index.html";
        const filename = path.resolve(assetsDir, "." + name);
        if (
          filename !== path.resolve(assetsDir) &&
          !filename.startsWith(path.resolve(assetsDir) + path.sep)
        )
          response = new Response("Not found", { status: 404 });
        else {
          let file = filename;
          try {
            if (!(await stat(file)).isFile()) throw new Error();
          } catch {
            if (
              !path.extname(name) ||
              /^\/(?:read|title|manga|search)\//.test(name)
            )
              file = path.join(assetsDir, "index.html");
            else file = "";
          }
          if (file) {
            const info = await stat(file);
            let entry = staticCache.get(file);
            if (
              !entry ||
              entry.mtimeMs !== info.mtimeMs ||
              entry.size !== info.size
            ) {
              entry = {
                mtimeMs: info.mtimeMs,
                size: info.size,
                raw: await readFile(file),
                encodings: {},
                cost: 0,
              };
              rememberStatic(file, entry);
            } else {
              // Refresh LRU position on a hit.
              staticCache.delete(file);
              staticCache.set(file, entry);
            }
            const type =
              mime[path.extname(file)] || "application/octet-stream";
            const compressible = compressibleType.test(type);
            let encoding = "";
            const accepted = req.headers["accept-encoding"];
            if (
              compressible &&
              entry.raw.byteLength >= 1024 &&
              typeof accepted === "string"
            ) {
              if (/\bbr\b/.test(accepted)) encoding = "br";
              else if (/\bgzip\b/.test(accepted)) encoding = "gzip";
            }
            let body = entry.raw;
            if (encoding) {
              let encoded = entry.encodings[encoding];
              if (!encoded) {
                encoded =
                  encoding === "br"
                    ? await brotli(entry.raw, {
                        params: {
                          [zlibConstants.BROTLI_PARAM_QUALITY]: 5,
                        },
                      })
                    : await gzipAsync(entry.raw, { level: 6 });
                addStaticEncoding(file, entry, encoding, encoded);
              }
              body = encoded;
            }
            response = new Response(body, {
              headers: {
                ...staticHeaders(name, type, { length: body.byteLength }),
                ...(compressible ? { Vary: "Accept-Encoding" } : {}),
                ...(encoding ? { "Content-Encoding": encoding } : {}),
              },
            });
          } else response = new Response("Not found", { status: 404 });
        }
      }
      const outHeaders = Object.fromEntries(response.headers);
      const cookies = response.headers.getSetCookie?.();
      if (cookies?.length) outHeaders["set-cookie"] = cookies;
        res.writeHead(response.status, outHeaders);
      if (req.method === "HEAD") res.end();
        else if (response.body)
          await pipeline(Readable.fromWeb(response.body), res);
        else res.end();
          if (
            !url.pathname.startsWith("/api/") &&
          !url.pathname.startsWith("/addons/mochi/")
        )
          metrics.request(
          req.method,
            url.pathname,
            response.status,
            Date.now() - started,
          );
        } catch (e) {
        const clientAborted =
          e?.code === "ERR_STREAM_PREMATURE_CLOSE" || e?.name === "AbortError";
      if (!clientAborted) metrics.log("error", "local.error", { error: e });
      if (res.headersSent) {
        res.destroy();
        return;
      }
      const r = json({ error: e.message || "Request failed." }, 400);
      res.writeHead(r.status, Object.fromEntries(r.headers));
      res.end(await r.text());
    }
  });
  server.requestTimeout = 20000;
  server.headersTimeout = 10000;
  server.maxHeadersCount = 64;
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });
  const localUrl = `http://127.0.0.1:${server.address().port}`;
  return {
    url: localUrl,
    localUrl,
    publicUrl: normalizedOrigin?.origin || null,
    setupCode: identity || auth.configured() ? null : setupCode,
    monitoring: metrics,
    stats: () => metrics.snapshot(),
    close: () =>
      new Promise((resolve) =>
        server.close(() => {
          DB.close();
          resolve();
        }),
      ),
  };
}
if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const publicOrigin = parsePublicOrigin(process.env.MOCHI_PUBLIC_ORIGIN);
  const identity = parseIdentityConfig(process.env, publicOrigin);
  const app = await startLocal({
    port: Number(process.env.MOCHI_PORT || 8788),
    dataDir: process.env.MOCHI_DATA_DIR || path.resolve(".mochi"),
    publicOrigin,
    identity,
    allowRegistration: process.env.MOCHI_ALLOW_REGISTRATION !== "false",
    inviteCode: process.env.MOCHI_INVITE_CODE || "",
  });
  console.log("Mochi is listening at " + (publicOrigin?.origin || app.url));
  if (app.setupCode)
    console.log(
      "First owner setup code is in " +
        path.join(process.env.MOCHI_DATA_DIR || ".mochi", "owner-setup.txt"),
    );
  for (const signal of ["SIGTERM", "SIGINT"])
    process.on(signal, () => app.close().then(() => process.exit(0)));
}
