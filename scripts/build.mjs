import { build as viteBuild, loadEnv } from "vite";
import { build } from "esbuild";
import {
  readFile,
  readdir,
  mkdir,
  writeFile,
  cp,
  rm,
  stat,
} from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  applyPublicOriginToHtml,
  injectMetaCsp,
  precachePaths,
  resolvePublicOrigin,
} from "./build-helpers.mjs";
await rm("dist", { recursive: true, force: true });
await import("./prepare-docs.mjs");
const pkg = JSON.parse(await readFile("package.json", "utf8"));
let revision = "source";
try {
  revision = execFileSync("git", ["rev-parse", "--short=12", "HEAD"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
} catch {}
const buildEnv = loadEnv("production", process.cwd(), "");
for (const name of ["VITE_MOCHI_PUBLIC_ORIGIN", "MOCHI_PUBLIC_ORIGIN"])
  if (process.env[name]) buildEnv[name] = process.env[name];
const publicOrigin = resolvePublicOrigin(buildEnv);
process.env.VITE_MOCHI_VERSION = pkg.version;
process.env.VITE_MOCHI_REVISION = revision;
await viteBuild();
const csp =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; connect-src 'self' blob: https:; media-src 'self' blob: https:; frame-src 'self' blob: https:; worker-src 'self' blob:; font-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'";
const html = await readFile("dist/client/index.html", "utf8");
await writeFile(
  "dist/client/index.html",
  injectMetaCsp(applyPublicOriginToHtml(html, publicOrigin), csp),
);
const assets = {};
const sizes = {};
const mime = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".zip": "application/zip",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".txt": "text/plain; charset=utf-8",
  ".webmanifest": "application/manifest+json",
  ".woff2": "font/woff2",
  ".mp4": "video/mp4",
};
async function walk(dir) {
  for (const file of await readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, file.name);
    if (file.isDirectory()) await walk(p);
    else {
      const url = "/" + path.relative("dist/client", p).replaceAll("\\", "/");
      const bytes = await readFile(p);
      assets[url] = {
        body: bytes.toString("base64"),
        type: mime[path.extname(p)] || "application/octet-stream",
      };
      sizes[url] = bytes.byteLength;
    }
  }
}
await walk("dist/client");
const version = createHash("sha256")
  .update(JSON.stringify(assets))
  .digest("hex")
  .slice(0, 12);
const swTemplate = await readFile("public/sw.js", "utf8");
if (
  !swTemplate.includes("__MOCHI_CACHE__") ||
  !swTemplate.includes("/* __MOCHI_PRECACHE__ */")
)
  throw Error("Service worker build markers are missing.");
const precache = precachePaths(Object.keys(assets));
const sw = swTemplate.replace("__MOCHI_CACHE__", "mochi-" + version).replace(
  /\/\* __MOCHI_PRECACHE__ \*\/\s*\[[\s\S]*?\]/,
  JSON.stringify(precache),
);
await writeFile("dist/client/sw.js", sw);
assets["/sw.js"].body = Buffer.from(sw).toString("base64");
sizes["/sw.js"] = Buffer.byteLength(sw);
await mkdir("dist/server", { recursive: true });
// The local runtime serves dist/client from disk; the single-file Worker also
// embeds every client asset so QA and single-file hosts can serve downloads,
// Swagger and the source ZIP without a separate asset store. Those large
// artifacts stay out of the service-worker precache and are fetched on demand.
await build({
  entryPoints: ["server/index.mjs"],
  bundle: true,
  format: "esm",
  platform: "neutral",
  mainFields: ["module", "main"],
  target: "es2022",
  outfile: "dist/server/index.js",
  define: { __ASSETS__: JSON.stringify(assets) },
  minify: true,
});
await mkdir("dist/.openai", { recursive: true });
await cp(".openai/hosting.json", "dist/.openai/hosting.json");
await cp("drizzle", "dist/drizzle", { recursive: true });
const config = {
  name: "mochi",
  main: "index.js",
  compatibility_date: "2026-06-01",
  compatibility_flags: ["nodejs_compat"],
  d1_databases: [
    {
      binding: "DB",
      database_name: "mochi",
      database_id: "00000000-0000-0000-0000-000000000001",
      migrations_dir: "../../drizzle",
    },
  ],
};
await writeFile("dist/server/wrangler.json", JSON.stringify(config, null, 2));
const formatBytes = (bytes) =>
  bytes >= 1024 * 1024
    ? (bytes / (1024 * 1024)).toFixed(2) + " MB"
    : (bytes / 1024).toFixed(1) + " KB";
const precacheBytes = precache.reduce(
  (total, pathname) =>
    total + (pathname === "/" ? sizes["/index.html"] || 0 : sizes[pathname] || 0),
  0,
);
const embeddedBytes = Object.values(sizes).reduce((total, n) => total + n, 0);
const workerBytes = (await stat("dist/server/index.js")).size;
const largest = Object.entries(sizes)
  .sort((a, b) => b[1] - a[1])
  .slice(0, 3)
  .map(([pathname, bytes]) => `${pathname} ${formatBytes(bytes)}`)
  .join(", ");
console.log(
  `Built modular app and Worker for ${publicOrigin}. Embedded assets: ${Object.keys(assets).length} (${formatBytes(embeddedBytes)} raw; Worker bundle ${formatBytes(workerBytes)}).`,
);
console.log(
  `Service worker precache: ${precache.length} entries (${formatBytes(precacheBytes)}); ${Object.keys(assets).length - (precache.length - 1)} lazy/non-critical assets skipped. Largest embedded: ${largest}.`,
);
