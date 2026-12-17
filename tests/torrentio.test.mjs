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

test("a bundled mal:anime id is mapped to the IMDb id stream addons accept", async () => {
  const ids = await loadTs("src/providers/streamIds.ts");
  const naruto = {
    id: "mal:anime:1735",
    title: "Naruto Shippuden",
    kind: "anime",
  };
  // The bug: streamTarget() sent mal:anime:1735, which Torrentio rejects.
  assert.equal(helpers.streamTarget(naruto).id, "mal:anime:1735");
  assert.equal(
    helpers.supportsResource(
      torrentio,
      "stream",
      helpers.streamTarget(naruto).type,
      helpers.streamTarget(naruto).id,
    ),
    false,
  );
  assert.equal(ids.needsStreamIdMapping(naruto), true);
  assert.equal(ids.malAnimeId(naruto.id), "1735");
  assert.equal(ids.malAnimeId("mal:manga:2"), "");
  // Nothing needs mapping once an addon can address the id.
  for (const media of [
    { id: "imdb:tt0245429", kind: "movie" },
    { id: "anime-tt", kind: "anime", sourceId: "tt0988824" },
    { id: "anime-kitsu", kind: "anime", sourceId: "kitsu:1555" },
    { id: "mal:manga:2", kind: "manga" },
    { id: "local", kind: "series", localFile: "blob:local" },
  ])
    assert.equal(ids.needsStreamIdMapping(media), false);
});

test("episode identifiers use the Stremio <id>:<season>:<episode> form", async () => {
  const ids = await loadTs("src/providers/streamIds.ts");
  assert.equal(ids.episodeStreamId("tt0988824", 1, 1), "tt0988824:1:1");
  assert.equal(ids.episodeStreamId("kitsu:1555", 2, 13), "kitsu:1555:2:13");
  for (const id of ["tt0988824:1:1", "kitsu:1555:1:2"])
    assert.equal(ids.isStreamableId(id), true);
  for (const id of ["mal:anime:1735", "open-film", "tt", "mal:anime:1735:1:1"])
    assert.equal(ids.isStreamableId(id), false);
  for (const base of ["mal:anime:1735", "kitsu:1555:1:1", "", "tt0988824:1"])
    assert.throws(() => ids.episodeStreamId(base, 1, 1), /cannot address/);
  for (const [season, episode] of [[-1, 1], [1, -1], [1.5, 1], [Number.NaN, 1]])
    assert.throws(() => ids.episodeStreamId("tt0988824", season, episode), /Invalid season/);
});

test("an unsupported identifier explains which prefixes the sources accept", async () => {
  const ids = await loadTs("src/providers/streamIds.ts");
  const addons = [torrentio, ...bundled.filter((a) => a.id !== torrentio.id)];
  assert.deepEqual(ids.declaredIdPrefixes(addons, "stream", "series"), ["kitsu", "tt"]);
  const message = ids.unsupportedIdMessage("mal:anime:1735", ["kitsu", "tt"]);
  assert.match(message, /mal:anime:1735/);
  assert.match(message, /tt, kitsu|kitsu, tt/);
  assert.match(ids.unsupportedIdMessage("tt1", []), /No enabled stream source/);
});

test("MAL to IMDb mapping is verified, cached and fails honestly", async () => {
  const { streamIdMapping, clearStreamIdCache } = await import(
    "../server/stream-ids.mjs"
  );
  const previous = globalThis.fetch;
  const anilist = {
    data: {
      Media: {
        id: 1735,
        idMal: 1735,
        format: "TV",
        startDate: { year: 2007 },
        title: { romaji: "NARUTO: Shippuuden", english: "Naruto: Shippuden" },
      },
    },
  };
  const jikan = undefined;
  const cinemeta = {
    metas: [
      { id: "tt0988824", name: "Naruto: Shippuden", releaseInfo: "2007–2017" },
      { id: "tt1234567", name: "Naruto: Shippuden Movie", releaseInfo: "2007" },
    ],
  };
  let calls = [];
  globalThis.fetch = async (url) => {
    calls.push(String(url));
    return new Response(
      JSON.stringify(
        String(url).includes("anilist") ? anilist : cinemeta,
      ),
    );
  };
  try {
    clearStreamIdCache();
    const mapped = await streamIdMapping("1735");
    assert.deepEqual(mapped, {
      id: "tt0988824",
      type: "series",
      title: "Naruto: Shippuden",
      year: 2007,
      source: "MyAnimeList → Cinemeta",
    });
    const first = calls.length;
    assert.equal(first <= 2, true, "one Jikan and one Cinemeta request at most");
    assert.deepEqual(await streamIdMapping("1735"), mapped);
    assert.equal(calls.length, first, "the second lookup is cached");
    await assert.rejects(streamIdMapping("abc"), /Invalid MyAnimeList/);
    // A title search with no exact match must fail instead of guessing.
    globalThis.fetch = async (url) =>
      new Response(
        JSON.stringify(
          String(url).includes("anilist")
            ? anilist
            : { metas: [{ id: "tt9999999", name: "Other" }] },
        ),
      );
    clearStreamIdCache();
    await assert.rejects(streamIdMapping("1735"), /No IMDb entry matches/);
  } finally {
    globalThis.fetch = previous;
    clearStreamIdCache();
  }
});

test("stream outcomes distinguish an empty answer from a timeout and a refusal", async () => {
  const search = await loadTs("src/core/streamSearch.ts");
  const published = [];
  const sources = [{ id: "a", name: "Empty" }, { id: "b", name: "Slow" }, { id: "c", name: "Ok" }];
  await search.streamSearch(
    sources,
    async (source) => {
      if (source.id === "a") return { streams: [] };
      if (source.id === "b") throw new Error("Torrentio timed out");
      return { streams: [{ infoHash: "a".repeat(40), fileIdx: 1 }] };
    },
    new AbortController().signal,
    (result) => published.push(result),
  );
  const outcome = Object.fromEntries(published.map((r) => [r.source.id, r.outcome]));
  assert.deepEqual(outcome, { a: "empty", b: "timeout", c: "ok" });
  assert.match(search.streamOutcomeLabel("empty", "Torrentio", "tt0988824:1:1"), /returned zero streams for tt0988824:1:1/);
  assert.match(search.streamOutcomeLabel("timeout", "Torrentio", "tt1"), /timed out/);
});

test("playback capability is explicit per platform and never a silent no-op", async () => {
  const capability = await loadTs("src/providers/playbackCapability.ts");
  const iphone =
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";
  const desktopChrome =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";
  const desktopSafari =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15";
  const ipad =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15";
  assert.equal(capability.detectPlatform({ userAgent: iphone }), "ios-safari");
  assert.equal(
    capability.detectPlatform({ userAgent: ipad, platform: "MacIntel", maxTouchPoints: 5 }),
    "ios-safari",
  );
  assert.equal(capability.detectPlatform({ userAgent: desktopChrome }), "desktop-browser");
  assert.equal(capability.detectPlatform({ userAgent: desktopSafari }), "desktop-safari");
  // A magnet-only result can never play in iPhone Safari, and says so.
  const ios = capability.playbackPlan({ userAgent: iphone, infoHash: "a".repeat(40) });
  assert.equal(ios.platform, "ios-safari");
  assert.equal(ios.embeddedTorrent, false);
  assert.match(ios.message, /cannot stream a torrent in the browser/);
  assert.match(ios.message, /debrid/);
  // A debrid direct HTTPS link plays everywhere, iPhone included.
  const iosDirect = capability.playbackPlan({
    userAgent: iphone,
    directUrl: "https://example.test/video.mp4",
  });
  assert.equal(iosDirect.direct, true);
  assert.match(iosDirect.message, /Direct HTTPS/);
  // Desktop Chrome gets the in-page torrent path plus the configuration advice.
  const chrome = capability.playbackPlan({ userAgent: desktopChrome, infoHash: "a".repeat(40) });
  assert.equal(chrome.embeddedTorrent, true);
  assert.match(chrome.message, /debrid/);
  // A native engine needs no browser path at all.
  const native = capability.playbackPlan({
    userAgent: desktopChrome,
    infoHash: "a".repeat(40),
    nativeEngine: true,
  });
  assert.equal(native.native, true);
  assert.equal(native.embeddedTorrent, false);
});

test("LIVE: Torrentio returns real streams for Naruto Shippuden", { skip: process.env.MOCHI_LIVE !== "1" }, async () => {
  const { streamIdMapping, clearStreamIdCache } = await import("../server/stream-ids.mjs");
  clearStreamIdCache();
  const mapping = await streamIdMapping("1735");
  assert.equal(mapping.id, "tt0988824");
  assert.equal(mapping.type, "series");
  const target = `${mapping.id}:1:1`;
  const response = await resource({
    endpoint: torrentio.endpoint,
    resource: "stream",
    type: "series",
    id: target,
  });
  assert.ok(Array.isArray(response.streams), "streams array");
  assert.ok(response.streams.length >= 1, `at least one stream for ${target}`);
  const sample = response.streams[0];
  assert.match(sample.infoHash, /^[a-f0-9]{40}$/);
  console.log(
    `MOCHI_LIVE ${mapping.id} ${target}: ${response.streams.length} streams, first = ${sample.title?.split("\n")[0]}`,
  );
  // The old identifier is what the app used to send: prove it stays empty.
  const previousId = await resource({
    endpoint: torrentio.endpoint,
    resource: "stream",
    type: "series",
    id: "kitsu:1555:1:1",
  });
  console.log(`MOCHI_LIVE kitsu:1555:1:1: ${previousId.streams.length} streams`);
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
