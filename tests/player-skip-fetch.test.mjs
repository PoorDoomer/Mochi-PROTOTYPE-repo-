import { test } from "node:test";
import assert from "node:assert/strict";
import { fetchAniSkipSegments } from "../src/core/player/skip-segments.ts";

test("AniSkip helper builds the canonical request and parses skip windows", async () => {
  const requests = [];
  const segments = await fetchAniSkipSegments(5114, "3", async (url, init) => {
    requests.push({ url: String(url), init });
    return new Response(
      JSON.stringify({
        found: true,
        results: [
          { interval: { startTime: 12, endTime: 102 }, skipType: "op" },
          { interval: { startTime: 1320, endTime: 1410 }, skipType: "ed" },
          { interval: { startTime: 600, endTime: 610 }, skipType: "recap" },
        ],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  });
  assert.equal(requests.length, 1);
  assert.match(
    requests[0].url,
    /^https:\/\/api\.aniskip\.com\/v2\/skip-times\/5114\/3\?/,
  );
  assert.match(requests[0].url, /types\[\]=op/);
  assert.equal(requests[0].init.credentials, "omit");
  assert.deepEqual(
    segments.map((segment) => [segment.kind, segment.start, segment.end]),
    [
      ["intro", 12, 102],
      ["recap", 600, 610],
      ["outro", 1320, 1410],
    ],
  );
});

test("AniSkip helper degrades quietly for bad ids, offline calls and HTTP errors", async () => {
  assert.deepEqual(await fetchAniSkipSegments("", 1), []);
  assert.deepEqual(await fetchAniSkipSegments(1, 0), []);
  assert.deepEqual(await fetchAniSkipSegments(1, 1, async () => new Response("", { status: 503 })), []);
  assert.deepEqual(
    await fetchAniSkipSegments(1, 1, async () => {
      throw new Error("offline");
    }),
    [],
  );
});
