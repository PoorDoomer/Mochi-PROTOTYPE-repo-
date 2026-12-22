import { existsSync } from "node:fs";
import { transform } from "esbuild";
import { cp, mkdir, readdir, writeFile, readFile, rm } from "node:fs/promises";
import path from "node:path";
const root = JSON.parse(await readFile("package.json", "utf8"));
const rewriteSharedImports = (code) =>
  code.replace(
    /((?:from\s+|import\s*\(\s*)["'](?:\.\.?\/)+shared\/[\w.-]+)\.ts(["'])/g,
    "$1.mjs$2",
  );
const rewriteRelativeTsImports = (code) =>
  code.replace(
    /((?:from\s+|import\s*\(\s*)["']\.\/[\w.-]+)\.ts(["'])/g,
    "$1.mjs$2",
  );
await rm("desktop/dist", { recursive: true, force: true });
await mkdir("desktop/dist", { recursive: true });
await cp("dist/client", "desktop/dist/client", { recursive: true });
await cp("server", "desktop/server", { recursive: true });
// Electron releases can disable Node's TypeScript loader. Keep the packaged
// backend entirely ESM, including the validation shared with the web client.
await rm("desktop/shared", { recursive: true, force: true });
await mkdir("desktop/shared", { recursive: true });
for (const entry of await readdir("shared", { withFileTypes: true })) {
  if (!entry.isFile()) continue;
  const source = path.join("shared", entry.name);
  if (entry.name.endsWith(".ts")) {
    const { code } = await transform(await readFile(source, "utf8"), {
      loader: "ts",
      format: "esm",
      target: "es2022",
    });
    await writeFile(
      path.join("desktop/shared", entry.name.replace(/\.ts$/, ".mjs")),
      rewriteRelativeTsImports(code),
    );
  } else {
    await cp(source, path.join("desktop/shared", entry.name));
  }
}
async function rewriteServerDir(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      await rewriteServerDir(target);
    } else if (entry.isFile() && entry.name.endsWith(".mjs")) {
      const code = await readFile(target, "utf8");
      const next = rewriteSharedImports(code);
      if (next !== code) await writeFile(target, next);
    }
  }
}
await rewriteServerDir("desktop/server");
await cp("drizzle", "desktop/drizzle", { recursive: true });
const pkg = JSON.parse(await readFile("desktop/package.json", "utf8"));
// The app directory intentionally has runtime dependencies only. Tell the
// packager which locked root Electron to use instead of guessing there.
const electron = JSON.parse(
  await readFile("node_modules/electron/package.json", "utf8"),
);
pkg.build.electronVersion = electron.version;
// Reuse npm's verified distribution, including in proxied/offline builds.
if (existsSync("node_modules/electron/dist/version"))
  pkg.build.electronDist = "../node_modules/electron/dist";
else delete pkg.build.electronDist;
await cp("vendor", "desktop/vendor", { recursive: true });
pkg.overrides = { ...(pkg.overrides || {}), ip: "file:./vendor/ip-compat" };
delete pkg.dependencies.webtorrent; // torrent transport is the bundled Go engine
pkg.dependencies.undici = root.dependencies.undici;
pkg.dependencies.linkedom = root.dependencies.linkedom;
await writeFile("desktop/package.json", JSON.stringify(pkg, null, 2) + "\n");
console.log(
  "Desktop runtime prepared. Launch: npm run desktop; package: npm run desktop:build",
);
