import test from "node:test";
import assert from "node:assert/strict";
import { portableSnapshot, restoreAddons } from "../shared/portable.ts";
import { paginate, pageForOffset } from "../src/core/textPages.ts";
import {
  streamSearch,
  rankStreams,
  streamCodecSupported,
} from "../src/core/streamSearch.ts";

test("device configuration survives remote defaults and cannot leak through snapshots", () => {
  const endpoint = "https://torrentio.strem.fun/manifest.json";
  const pub = { id: "t", endpoint },
    priv = {
      ...pub,
      endpoint: endpoint.replace("manifest", "token=private/manifest"),
    };
  const s = {
    addons: [
      pub,
      { id: "custom", endpoint: "https://private.test/manifest.json" },
    ],
    workspace: { mangaAddons: [priv] },
  };
  const result = portableSnapshot(s);
  assert.deepEqual(result.addons, [pub]);
  assert.equal(JSON.stringify(result).includes("private"), false);
  assert.deepEqual(restoreAddons(result.addons, [priv]), [priv]);
  assert.equal(s.workspace.mangaAddons.length, 1);
  assert.deepEqual(portableSnapshot({ ...s, addons: [priv] }).addons, []);
});
test("old character offsets survive chapter-aware pagination, unicode and final page", () => {
  const text =
    "Preface\nCHAPTER I\n" +
    "📖 a ".repeat(1700) +
    "\nCHAPTER II\n" +
    "end ".repeat(2500);
  const { starts, chapters } = paginate(text);
  assert.equal(chapters.length, 2);
  assert.equal(pageForOffset(starts, 0), 0);
  for (let i = 0; i < text.length; i++) {
    const page = pageForOffset(starts, i);
    assert.ok(starts[page] <= i && (starts[page + 1] ?? Infinity) > i);
    assert.ok(!/[\uDC00-\uDFFF]/.test(text[starts[page]]));
  }
  assert.equal(pageForOffset(starts, text.length), starts.length - 1);
});
test("stream fanout bounds concurrency, rejects malformed items and stops obsolete requests", async () => {
  const sources = Array.from({ length: 23 }, (_, i) => ({
    id: String(i),
    name: "Provider " + i,
  }));
  let active = 0,
    peak = 0,
    called = 0;
  const c = new AbortController(),
    results = [];
  await streamSearch(
    sources,
    async () => {
      peak = Math.max(peak, ++active);
      called++;
      await new Promise((resolve) => setImmediate(resolve));
      active--;
      return {
        streams: [
          null,
          { url: {} },
          { url: "javascript:bad" },
          { url: "https://example.com/video", title: 123 },
        ],
      };
    },
    c.signal,
    (r) => {
      results.push(r);
      c.abort();
    },
  );
  assert.equal(results.length, 1);
  assert.ok(peak <= 6 && peak > 1 && called < sources.length);
  assert.equal(results[0].streams.length, 1);
  assert.equal(results[0].streams[0].title, undefined);
});
test("rank puts direct playback first, data saver favors lower resolutions, no input mutation", () => {
  const a = { name: "1080p", url: "https://x.test/a" },
    b = { name: "720p", url: "https://x.test/b" },
    c = { name: "4K", infoHash: "1".repeat(40) };
  const input = [c, a, b];
  assert.deepEqual(rankStreams(input, "data-saver"), [b, a, c]);
  assert.deepEqual(rankStreams(input, "1080p"), [a, b, c]);
  assert.deepEqual(input, [c, a, b]);
});

test("rank puts streams whose labelled codec this device cannot decode after playable ones", () => {
  const original = globalThis.MediaSource;
  globalThis.MediaSource = {
    isTypeSupported: (mime) => !/hvc1\.2\.4/.test(mime),
  };
  try {
    const hevc10 = {
      name: "Torrentio 4k HDR",
      title: "Movie 2160p BluRay x265 10bit HDR",
      infoHash: "1".repeat(40),
    };
    const h264 = {
      name: "Torrentio 1080p",
      title: "Movie 1080p BluRay x264",
      infoHash: "2".repeat(40),
    };
    assert.equal(streamCodecSupported(hevc10), false);
    assert.equal(
      streamCodecSupported({ title: "Movie 1080p BluRay x265" }),
      true,
    );
    assert.equal(
      streamCodecSupported({ title: "Movie 2160p AV1" }),
      true,
    );
    assert.deepEqual(rankStreams([hevc10, h264], "auto"), [h264, hevc10]);
    assert.deepEqual(rankStreams([hevc10, h264], "1080p"), [h264, hevc10]);
  } finally {
    if (original === undefined) delete globalThis.MediaSource;
    else globalThis.MediaSource = original;
  }
});

test("anime playback maps exact MAL relationships, refusing unrelated or ambiguous editions", async (t) => {
  const { animeMapping } = await import("../server/providers.mjs");
  const match = {
    attributes: { externalSite: "myanimelist/anime", externalId: "52991" },
    relationships: { item: { data: { type: "anime", id: "46474" } } },
  };
  const data = [match];
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      data,
      included: [
        { type: "anime", id: "46474", attributes: { episodeCount: 28 } },
      ],
    }),
  );
  assert.deepEqual(await animeMapping("52991"), {
    sourceId: "kitsu:46474",
    episodes: 28,
  });
  await assert.rejects(animeMapping("52992"), /no unique/);
  data.push(match);
  await assert.rejects(animeMapping("52991"), /no unique/);
});

import { subtitleChoices } from "../src/core/streamSearch.ts";
test("subtitle results are safe, deduplicated across addons and keep their language", () => {
  const seen = new Set();
  const url = "https://video.test/captions.vtt";
  const tracks = subtitleChoices(
    [
      null,
      { url: "http://a/" },
      { url: "https://name:pass@a/" },
      { url: 4 },
      { url, lang: "jpn", label: "Full" },
      { url },
    ],
    "Sub A",
    seen,
  );
  assert.deepEqual(tracks, [{ url, lang: "jpn", label: "Full · Sub A" }]);
  assert.deepEqual(subtitleChoices([{ url }], "Sub B", seen), []);
  assert.throws(() => subtitleChoices({}, "B", seen), /Invalid subtitle/);
});

import { deliveryChapters, deliveryPages } from "../src/core/originals.ts";
import { readFileSync } from "node:fs";

test("bundled story has two distinct, ordered, self-contained chapter sequences", () => {
  const urls = deliveryChapters.flatMap((c) => {
    const pages = deliveryPages(c.id);
    assert.equal(pages.length, c.pages);
    return pages.map(({ url, index }, i) => {
      assert.equal(index, i);
      const svg = readFileSync("public" + url, "utf8");
      assert.match(svg, /viewBox="0 0 560 796"/);
      assert.doesNotMatch(svg, /<script|href="https?:/i);
      return url;
    });
  });
  assert.deepEqual(
    urls,
    Array.from({ length: 6 }, (_, i) => "/assets/delivery-" + (i + 1) + ".svg"),
  );
  assert.throws(() => deliveryPages("missing"), /chapter/);
});
test("included novels keep their complete chapter indexes without indexing contents twice", () => {
  for (const [book, count] of [
    ["alice", 12],
    ["pride", 61],
  ]) {
    const text = readFileSync("public/assets/" + book + ".txt", "utf8");
    const { starts, chapters } = paginate(text);
    assert.equal(chapters.length, count);
    for (const chapter of chapters)
      assert.ok(text.slice(starts[chapter.page]).startsWith(chapter.title));
  }
});

import { assetBytes } from "../server/assets.mjs";
test("binary assets survive embedded decoding, cache hits and uncached large transfers", () => {
  for (const size of [0, 1, 255, 4096, 1048577]) {
    const bytes = Buffer.alloc(size);
    for (let i = 0; i < size; i++) bytes[i] = i % 256;
    for (let j = 0; j < 2; j++) {
      const result = assetBytes("asset-" + size, bytes.toString("base64"));
      assert.equal(Buffer.compare(bytes, result), 0);
    }
  }
});
