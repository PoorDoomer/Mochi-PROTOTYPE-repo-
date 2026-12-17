import test from "node:test";
import assert from "node:assert/strict";
import worker from "../server/index.mjs";
import {
  browserTorrent,
  browserTorrentUrl,
} from "../server/browser-torrents.mjs";

const hash = "0123456789abcdef0123456789abcdef01234567";

test("browser preparation API is available to guests and validates malformed input", async () => {
  const request = (payload) =>
    new Request("https://mochi.test/api/torrent/browser", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "capacitor://localhost",
      },
      body: JSON.stringify(payload),
    });
  const response = await worker.fetch(
    request({ infoHash: hash, fileIdx: 3 }),
    {},
    {},
  );
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("access-control-allow-origin"), "*");
  assert.deepEqual(await response.json(), {
    url: `https://webtor.io/${hash}`,
    requiresSelection: true,
    embedAvailable: false,
  });
  const invalid = await worker.fetch(
    request({ infoHash: "https://127.0.0.1" }),
    {},
    {},
  );
  assert.equal(invalid.status, 400);
  assert.match((await invalid.json()).error, /invalid torrent hash/);
});

test("browser torrent destinations are pinned HTTPS URLs with validated hashes and paths", () => {
  assert.equal(
    browserTorrentUrl(hash.toUpperCase()),
    `https://webtor.io/${hash}`,
  );
  const url = new URL(browserTorrentUrl(hash, "/Season 1/Episode & 2.mkv"));
  assert.equal(url.searchParams.get("file"), "/Season 1/Episode & 2.mkv");
  assert.equal(url.searchParams.get("pwd"), "/Season 1");
  for (const bad of [
    null,
    {},
    "https://evil.test",
    "../private",
    "a".repeat(39),
    hash + "?url=x",
  ])
    assert.throws(() => browserTorrentUrl(bad));
  for (const path of [
    "/../secret",
    "/a/./secret",
    "/a\\secret",
    "/a\u0000secret",
    "x".repeat(2049),
  ])
    assert.throws(() => browserTorrentUrl(hash, path));
});

test("numeric torrent file indices are never reinterpreted as Webtor list positions", async () => {
  const previous = globalThis.fetch;
  globalThis.fetch = async () => {
    throw Error("No metadata request expected");
  };
  try {
    assert.deepEqual(await browserTorrent({ infoHash: hash, fileIdx: 3 }), {
      url: `https://webtor.io/${hash}`,
      requiresSelection: true,
    });
    for (const fileIdx of [-1, 1.5, "3", Number.MAX_SAFE_INTEGER + 1])
      await assert.rejects(
        browserTorrent({ infoHash: hash, fileIdx }),
        /invalid torrent file index/i,
      );
    await assert.rejects(
      browserTorrent({ infoHash: hash, filename: {} }),
      /Invalid torrent filename/,
    );
  } finally {
    globalThis.fetch = previous;
  }
});

test("exact filename resolution includes Webtor's active file and preserves episode identity", async () => {
  const previous = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    assert.equal(url, `https://webtor.io/${hash}`);
    assert.equal(init.redirect, "manual");
    assert.equal(init.headers.Cookie, undefined);
    return new Response(
      '<input data-path="/Season 1/sample.mp4"><div data-status-file="/Season 1/episode.mkv"></div><input data-path="/Season 2/episode.mkv">',
    );
  };
  try {
    const selected = await browserTorrent({
      infoHash: hash,
      fileIdx: 3,
      filename: "Season 1/episode.mkv",
    });
    assert.equal(selected.requiresSelection, false);
    assert.equal(selected.selectedPath, "/Season 1/episode.mkv");
    assert.equal(
      new URL(selected.url).searchParams.get("file"),
      selected.selectedPath,
    );
    const ambiguous = await browserTorrent({
      infoHash: hash,
      filename: "episode.mkv",
    });
    assert.equal(ambiguous.requiresSelection, true);
    assert.equal(ambiguous.url, `https://webtor.io/${hash}`);
    const sample = await browserTorrent({
      infoHash: hash,
      filename: "sample.mp4",
    });
    assert.equal(sample.selectedPath, "/Season 1/sample.mp4");
  } finally {
    globalThis.fetch = previous;
  }
});

test("missing metadata, service failures and unsafe metadata require explicit selection", async () => {
  const previous = globalThis.fetch;
  try {
    for (const response of [
      new Response("Unavailable", { status: 503 }),
      new Response('<input data-path="/other.mkv">'),
      new Response('<input data-path="/../episode.mkv">'),
      new Response("x".repeat(512 * 1024 + 1)),
      new Response(null, {
        status: 302,
        headers: { Location: "http://127.0.0.1/private" },
      }),
    ]) {
      globalThis.fetch = async () => response;
      assert.deepEqual(
        await browserTorrent({ infoHash: hash, filename: "episode.mkv" }),
        {
          url: `https://webtor.io/${hash}`,
          requiresSelection: true,
        },
      );
    }
  } finally {
    globalThis.fetch = previous;
  }
});
