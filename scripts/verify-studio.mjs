// Validate the packaged Worker and offline image graph without a network or browser.
import worker from "../dist/server/index.js";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { unzipSync } from "fflate";
const origin = "https://mochi.test";
async function get(path) {
  const r = await worker.fetch(new Request(origin + path), {});
  assert.equal(r.status, 200, path);
  return r;
}
const routes = [
  "/",
  "/explore?kind=movie&source=org.mochi.open-cinema",
  "/search?q=Alice",
  "/manga",
  "/title/mochi%3Adelivery",
  "/read/manga/mochi/delivery/letter",
  "/read/manga/mochi/delivery/train",
  "/read/gutenberg%3A11",
  "/library",
  "/community",
  "/sources",
  "/appearance",
];
for (const path of routes) {
  const html = await (await get(path)).text();
  assert.match(html, /assets\/fredoka\.woff2/);
  assert.match(html, /assets\/sprouts-0\.webp/);
}
const sw = await (await get("/sw.js")).text();
const assets = JSON.parse(sw.match(/const PRECACHE = (\[.+\]);/)[1]);
const artwork = [
  "mochi-journey",
  "mochi-night",
  "movietime",
  "rabbit",
  ...["mochi-stamps", "sprouts"].flatMap((prefix) =>
    Array.from({ length: 6 }, (_, i) => prefix + "-" + i),
  ),
].map((n) => "/assets/" + n + ".webp");
for (const path of [...artwork, "/assets/fredoka.woff2"])
  assert.ok(assets.includes(path), path);
assert.ok(
  assets.some((p) => /^\/assets\/pdf\.worker(?:\.min)?-.*\.mjs$/.test(p)),
  "PDF worker must be precached so a saved PDF opens offline first",
);
assert.ok(
  assets.includes("/theme-boot.js"),
  "Theme bootstrap script must be precached for offline cold launch",
);
assert.ok(
  !assets.some((p) => /^\/assets\/(?:alice|pride)\.txt$/.test(p)),
  "Public-domain texts must stay out of the first-run precache",
);
assert.ok(
  !assets.some((p) => /^\/assets\/catalog-/.test(p)),
  "Catalog cover art must stay out of the first-run precache",
);
assert.ok(!assets.some((p) => p.endsWith(".jpg")), "Catalog JPG covers skipped");
assert.ok(
  !assets.some((p) => p.startsWith("/api-docs/") || p.endsWith(".zip")),
  "Build/download artifacts stay out of the precache",
);
for (const path of assets) {
  const r = await get(path);
  const bytes = Buffer.from(await r.arrayBuffer());
  assert.ok(bytes.length, path);
  if (artwork.includes(path)) {
    assert.equal(r.headers.get("Content-Type"), "image/webp");
    assert.equal(bytes.toString("ascii", 8, 12), "WEBP");
  }
  if (path.includes("fredoka"))
    assert.equal(bytes.toString("ascii", 0, 4), "wOF2");
  if (path.endsWith(".css")) assert.match(bytes.toString(), /\.spotlight/);
}
const catalog = await (
  await get("/addons/mochi/catalog/movie/open-films.json")
).json();
assert.equal(catalog.metas.length, 3);
for (const film of catalog.metas) {
  const s = await (
    await get("/addons/mochi/stream/movie/" + film.id + ".json")
  ).json();
  assert.match(s.streams[0].url, /^https:\/\//);
}
const spec = await (await get("/api/openapi.json")).json();
assert.ok(Object.keys(spec.paths).length);
const zip = unzipSync(
  new Uint8Array(await (await get("/mochi-source.zip")).arrayBuffer()),
);
for (const file of [
  "src/studio.css",
  "docs/licenses/Fredoka-OFL.txt",
  "src/features/VideoPlayer.tsx",
  ...artwork.map((a) => "public" + a),
])
  assert.ok((await readFile(file)).equals(zip[file]), file);
assert.deepEqual(
  JSON.parse(new TextDecoder().decode(zip[".openai/hosting.json"])),
  { project_id: null, d1: "DB", r2: null },
);
delete zip[".openai/hosting.json"];
assert.ok(
  !Object.keys(zip).some((path) =>
    /(^|\/)\.env($|\.)|^\.git\/|^\.openai\//.test(path),
  ),
);
console.log(
  "Verified Worker",
  routes.length,
  "routes,",
  assets.length,
  "offline assets,",
  artwork.length,
  "new illustrations,",
  catalog.metas.length,
  "film stream listings,",
  Object.keys(spec.paths).length,
  "API paths and matching source ZIP",
);
