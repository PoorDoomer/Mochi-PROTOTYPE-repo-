import { existsSync } from "node:fs";
import { transform } from "esbuild";
import { cp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
const root = JSON.parse(await readFile("package.json", "utf8"));
await rm("desktop/dist", { recursive: true, force: true });
await mkdir("desktop/dist", { recursive: true });
await cp("dist/client", "desktop/dist/client", { recursive: true });
await cp("server", "desktop/server", { recursive: true });
// Electron releases can disable Node's TypeScript loader. Keep the packaged
// backend entirely ESM, including the validation shared with the web client.
await rm("desktop/shared", { recursive: true, force: true });
await mkdir("desktop/shared", { recursive: true });
for (const name of ["media-identity", "portable", "workspace"]) {
  const file = "shared/" + name;
  const { code } = await transform(await readFile(file + ".ts", "utf8"), {
    loader: "ts",
    format: "esm",
    target: "es2022",
  });
  await writeFile("desktop/" + file + ".mjs", code);
}
await cp("shared/open-films.json", "desktop/shared/open-films.json");
for (const module of ["discussions", "enhanced", "local/backup"]) {
  const path = "desktop/server/" + module + ".mjs";
  const code = await readFile(path, "utf8");
  await writeFile(
    path,
    code.replace(/(from "(?:\.\.\/)+shared\/[\w-]+)\.ts"/g, '$1.mjs"'),
  );
}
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
