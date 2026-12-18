import { build as viteBuild } from "vite";
import { build } from "esbuild";
import { readFile, readdir, mkdir, writeFile, cp, rm } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
await rm("dist", { recursive: true, force: true });
await import("./prepare-docs.mjs");
const pkg = JSON.parse(await readFile("package.json", "utf8"));
let revision = "source";
try {
  revision = execFileSync("git", ["rev-parse", "--short=12", "HEAD"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
} catch {}
process.env.VITE_MOCHI_VERSION = pkg.version;
process.env.VITE_MOCHI_REVISION = revision;
await viteBuild();
const csp =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; connect-src 'self' blob: https:; media-src 'self' blob: https:; frame-src 'self' blob: https:; worker-src 'self' blob:; font-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'";
const html = await readFile("dist/client/index.html", "utf8");
await writeFile(
  "dist/client/index.html",
  html.replace(
    "<head>",
    `<head><meta http-equiv="Content-Security-Policy" content="${csp}">`,
  ),
);
const assets = {};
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
      assets[url] = {
        body: (await readFile(p)).toString("base64"),
        type: mime[path.extname(p)] || "application/octet-stream",
      };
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
const sw = swTemplate.replace("__MOCHI_CACHE__", "mochi-" + version).replace(
  /\/\* __MOCHI_PRECACHE__ \*\/\s*\[[\s\S]*?\]/,
  JSON.stringify([
    "/",
    ...Object.keys(assets).filter(
      (p) =>
        p !== "/sw.js" &&
        p !== "/index.html" &&
        !p.startsWith("/api-docs/") &&
        !p.endsWith(".zip") &&
        // Optional streaming engines are fetched/cached on first use. Local
        // MP4/WebM and book readers remain available in the offline shell.
        !/^\/assets\/(hls-|shaka-player\.)/.test(p),
    ),
  ]),
);
await writeFile("dist/client/sw.js", sw);
assets["/sw.js"].body = Buffer.from(sw).toString("base64");
await mkdir("dist/server", { recursive: true });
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
console.log(
  "Built modular app and Worker. Embedded assets:",
  Object.keys(assets).length,
);
