import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { readFile } from "node:fs/promises";
import { manifest, resource } from "../server/providers.mjs";

async function loadTs(entryPoint) {
  const result = await build({
    entryPoints: [entryPoint],
    bundle: true,
    write: false,
    format: "esm",
  });
  return import(
    "data:text/javascript;base64," +
      Buffer.from(result.outputFiles[0].text).toString("base64")
  );
}
const helpers = await loadTs("src/providers/stremio.ts");
const setup = await loadTs("src/providers/torrentio.ts");
const bundled = JSON.parse(
  await readFile("src/providers/bundled.json", "utf8"),
);
const torrentio = bundled.find((a) => a.id === helpers.TORRENTIO_ID);

test("Torrentio configuration never launches an OS scheme and preserves unknown settings", () => {
  const endpoint =
    "stremio://torrentio.strem.fun/providers=yts|sort=qualitysize|custom=future/manifest.json";
  const parsed = setup.torrentioSettings(endpoint);
  parsed.set("limit", "3");
  const next = setup.configuredTorrentio(
    { ...torrentio, enabled: false },
    setup.torrentioEndpoint(parsed),
  );
  assert.equal(next.enabled, false);
  assert.equal(
    next.endpoint,
    "https://torrentio.strem.fun/providers=yts|sort=qualitysize|custom=future|limit=3/manifest.json",
  );
  for (const url of [
    "javascript:alert(1)",
    "http://torrentio.strem.fun/manifest.json",
    "https://torrentio.strem.fun.evil.test/manifest.json",
    "https://user:pass@torrentio.strem.fun/manifest.json",
    "https://torrentio.strem.fun/configure",
    "https://torrentio.strem.fun/a=%2Fprivate/manifest.json",
    "https://torrentio.strem.fun/a=1|a=2/manifest.json",
  ])
    assert.throws(() => setup.torrentioSettings(url));
});

test("Torrentio resource selection respects ID prefixes, media types and enabled state", () => {
  assert.ok(torrentio);
  for (const id of ["tt1254207", "tt1234567:2:3", "kitsu:123:4"])
    assert.equal(
      helpers.supportsResource(torrentio, "stream", "series", id),
      true,
    );
  for (const [resourceName, type, id] of [
    ["catalog", "movie", "tt1254207"],
    ["stream", "other", "tt1254207"],
    ["stream", "movie", "open-film"],
    ["stream", "series", "mal:anime:123"],
  ])
    assert.equal(
      helpers.supportsResource(torrentio, resourceName, type, id),
      false,
    );
  assert.equal(
    helpers.supportsResource(
      { ...torrentio, enabled: false },
      "stream",
      "movie",
      "tt1254207",
    ),
    false,
  );
  assert.equal(
    helpers.supportsResource(
      { ...torrentio, resources: ["stream"] },
      "stream",
      "movie",
      "custom:id",
    ),
    true,
  );
});

test("torrent selection preserves original file indices and never substitutes a missing episode", () => {
  const files = [
    { index: 0, name: "sample.mp4" },
    { index: 3, name: "episode.mp4" },
  ];
  assert.equal(helpers.selectTorrentFile(files, 3), files[1]);
  assert.equal(helpers.selectTorrentFile(files, 0), files[0]);
  assert.equal(helpers.selectTorrentFile(files, undefined), undefined);
  assert.equal(
    helpers.selectTorrentFile(files, undefined, "episode.mp4"),
    files[1],
  );
  assert.equal(helpers.selectTorrentFile(files, null, "wrong.mp4"), undefined);
  assert.equal(helpers.selectTorrentFile([files[1]], undefined), files[1]);
  assert.throws(() => helpers.selectTorrentFile(files, 1), /selected episode/);
  for (const idx of [-1, 0.5, "3", Number.NaN, Number.MAX_SAFE_INTEGER + 1])
    assert.throws(
      () => helpers.selectTorrentFile(files, idx),
      /invalid torrent file index/,
    );
  assert.throws(() => helpers.selectTorrentFile([], undefined), /no playable/);
});

test("Torrentio configured manifests retain settings and episode stream fields", async () => {
  const previous = globalThis.fetch;
  const endpoint =
    "https://torrentio.strem.fun/providers=yts,eztv|sort=qualitysize/manifest.json";
  const seen = [];
  globalThis.fetch = async (url) => {
    seen.push(String(url));
    return new Response(
      JSON.stringify(
        String(url).endsWith("manifest.json")
          ? torrentio
          : {
              streams: [
                {
                  infoHash: "a".repeat(40),
                  fileIdx: 3,
                  behaviorHints: { filename: "episode.mp4" },
                },
              ],
            },
      ),
    );
  };
  try {
    const installed = await manifest(endpoint.replace("https:", "stremio:"));
    assert.equal(installed.endpoint, endpoint);
    const response = await resource({
      endpoint: installed.endpoint,
      resource: "stream",
      type: "series",
      id: "tt1234567:2:3",
    });
    assert.equal(
      new URL(seen[1]).pathname,
      "/providers=yts,eztv|sort=qualitysize/stream/series/tt1234567%3A2%3A3.json",
    );
    assert.equal(response.streams[0].fileIdx, 3);
    assert.equal(response.streams[0].behaviorHints.filename, "episode.mp4");
  } finally {
    globalThis.fetch = previous;
  }
});

test("bundled upgrade is idempotent and preserves private configuration, disable and uninstall choices", async () => {
  const previous = Object.fromEntries(
    ["window", "localStorage", "location"].map((key) => [
      key,
      Object.getOwnPropertyDescriptor(globalThis, key),
    ]),
  );
  const values = new Map();
  Object.defineProperties(globalThis, {
    window: {
      value: { matchMedia: () => ({ matches: false }) },
      configurable: true,
    },
    location: { value: { origin: "https://mochi.test" }, configurable: true },
    localStorage: {
      value: {
        getItem: (key) => values.get(key) || null,
        setItem: (key, value) => values.set(key, value),
      },
      configurable: true,
    },
  });
  try {
    const { storage } = await loadTs("src/core/storage.ts");
    const fresh = storage.addons();
    assert.equal(fresh.length, bundled.length);
    assert.equal(
      fresh.find((a) => a.id === helpers.TORRENTIO_ID).enabled,
      true,
    );
    assert.equal(
      fresh[0].endpoint,
      "https://mochi.test/addons/mochi/manifest.json",
    );

    values.clear();
    values.set("mochi.bundled.v2", "1");
    values.set(
      "mochi.addons",
      JSON.stringify([{ ...bundled[0], enabled: false }]),
    );
    const upgraded = storage.addons();
    assert.equal(upgraded.length, 2);
    assert.equal(upgraded[0].enabled, false);
    assert.equal(upgraded[1].id, helpers.TORRENTIO_ID);

    storage.save(
      "addons",
      upgraded.filter((a) => a.id !== helpers.TORRENTIO_ID),
    );
    assert.equal(storage.addons().length, 1);

    values.clear();
    values.set("mochi.bundled.v2", "1");
    const configured = {
      ...torrentio,
      enabled: false,
      endpoint: "https://torrentio.strem.fun/providers=yts/manifest.json",
    };
    values.set("mochi.addons", JSON.stringify([configured]));
    assert.deepEqual(storage.addons(), [configured]);
    assert.deepEqual(storage.addons(), [configured]);
  } finally {
    for (const [key, descriptor] of Object.entries(previous))
      descriptor
        ? Object.defineProperty(globalThis, key, descriptor)
        : delete globalThis[key];
  }
});

test("catalog records stay usable when manifest metadata is incomplete", () => {
  const addon = { id: "example.test", name: "Example" };
  const valid = {
    id: "tt12345",
    name: "Title",
    genres: ["Drama", 3, "Drama"],
    poster: "file:///local",
    website: "javascript:bad",
  };
  const rows = helpers.catalogItems(
    [
      null,
      {},
      { id: 1 },
      valid,
      valid,
      { id: "another", name: {}, genres: "Comedy", description: 22 },
    ],
    addon,
    "series",
  );
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0].tags, ["Drama"]);
  assert.equal(rows[0].kind, "series");
  assert.equal(rows[0].cover, "");
  assert.equal(rows[0].url, undefined);
  assert.equal(rows[1].title, "another");
  assert.deepEqual(rows[1].tags, []);
  assert.throws(() => helpers.catalogItems(null, addon, "movie"), /catalog/);
});
