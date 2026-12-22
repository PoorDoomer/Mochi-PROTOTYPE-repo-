import { test } from "node:test";
import assert from "node:assert/strict";
import { safeUrl, identity } from "../server/security.mjs";
test("source URLs reject private addresses, insecure protocols, credentials, and non-HTTPS ports", () => {
  for (const url of [
    "http://example.com",
    "https://localhost/test",
    "https://127.0.0.1/test",
    "https://[::1]/test",
    "https://foo.internal",
    "https://foo.localhost",
    "https://printer",
    "https://user:pass@example.com",
    "https://example.com:8080/test",
  ])
    assert.throws(() => safeUrl(url));
  assert.equal(
    safeUrl("stremio://v3-cinemeta.strem.io/manifest.json").protocol,
    "https:",
  );
  assert.equal(
    safeUrl("https://3asq.online/manga/test").hostname,
    "3asq.online",
  );
});
test("untrusted chunked bodies are bounded and addon path parameters cannot traverse", async () => {
  const { readLimited, body } = await import("../server/security.mjs");
  const stream = new ReadableStream({
    start(c) {
      for (let i = 0; i < 10; i++) c.enqueue(new Uint8Array(10000));
      c.close();
    },
  });
  await assert.rejects(() => readLimited(new Response(stream), 50000), /large/);
  await assert.rejects(
    () =>
      body(new Request("https://example.com", { method: "POST", body: "[]" })),
    /Invalid/,
  );
  await assert.rejects(
    () =>
      resource({
        endpoint: "https://example.com/manifest.json",
        resource: "catalog",
        type: "movie",
        id: "..",
      }),
    /identifier/,
  );
  await assert.rejects(
    () =>
      resource({
        endpoint: "https://example.com/manifest.json",
        resource: "catalog",
        type: "movie",
        id: "x",
        extra: "../stream",
      }),
    /parameters/,
  );
});
test("local mock authentication never applies on deployed origins", () => {
  const req = new Request("https://media.example.com/api/session", {
    headers: { cookie: "mochi-dev-user=1" },
  });
  assert.equal(identity(req, { DEV_AUTH: "true" }), null);
  const local = new Request("http://127.0.0.1/api/session", {
    headers: { cookie: "mochi-dev-user=1" },
  });
  assert.equal(
    identity(local, { DEV_AUTH: "true", ADMIN_EMAIL: "owner@mochi.test" })
      .admin,
    true,
  );
});
import { manifest, resource } from "../server/providers.mjs";
test("Stremio manifest and resource adapter preserves config paths and validates resources", async () => {
  const original = globalThis.fetch;
  const seen = [];
  globalThis.fetch = async (url) => {
    seen.push(String(url));
    return new Response(
      JSON.stringify({
        id: "example.addon",
        name: "Addon",
        types: ["movie"],
        resources: ["catalog", "stream"],
        catalogs: [],
        version: "1.0.0",
      }),
      { status: 200 },
    );
  };
  try {
    const d = await manifest(
      "stremio://addons.example.com/my-config/manifest.json",
    );
    assert.equal(
      d.endpoint,
      "https://addons.example.com/my-config/manifest.json",
    );
    await resource({
      endpoint: d.endpoint,
      resource: "stream",
      type: "movie",
      id: "tt123",
    });
    assert.equal(
      seen[1],
      "https://addons.example.com/my-config/stream/movie/tt123.json",
    );
    await assert.rejects(() =>
      resource({
        endpoint: d.endpoint,
        resource: "execute",
        type: "movie",
        id: "x",
      }),
    );
  } finally {
    globalThis.fetch = original;
  }
});
test("source fetch rejects redirects and oversized responses", async () => {
  const { remote } = await import("../server/security.mjs");
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async () =>
      new Response(null, {
        status: 302,
        headers: { location: "https://localhost" },
      });
    await assert.rejects(() => remote("https://example.com"));
    globalThis.fetch = async (url) =>
      String(url) === "https://example.com/start"
        ? new Response(null, {
            status: 302,
            headers: { location: "https://example.com/final" },
          })
        : new Response("same-origin");
    assert.equal(
      await remote("https://example.com/start", 12000, "text/plain", {
        followSameOrigin: true,
      }),
      "same-origin",
    );
    globalThis.fetch = async () =>
      new Response(null, {
        status: 302,
        headers: { location: "https://evil.example/final" },
      });
    await assert.rejects(() =>
      remote("https://example.com/start", 12000, "text/plain", {
        followSameOrigin: true,
      }),
    );
    globalThis.fetch = async () =>
      new Response("x", { headers: { "content-length": "9000000" } });
    await assert.rejects(() => remote("https://example.com"));
  } finally {
    globalThis.fetch = original;
  }
});
import { search } from "../server/providers.mjs";
test("anime source fallback uses JSON:API negotiation and retains canonical MAL identity", async () => {
  const original = globalThis.fetch;
  let accept;
  globalThis.fetch = async (url, options) => {
    if (String(url).includes("api.jikan.moe"))
      throw new Error("Upstream unavailable");
    accept = options.headers.Accept;
    return new Response(
      JSON.stringify({
        data: [
          {
            id: "123",
            attributes: {
              canonicalTitle: "Frieren",
              titles: { en: "Frieren" },
              episodeCount: 28,
              averageRating: "91",
              posterImage: { large: "https://example.com/poster.jpg" },
              startDate: "2023-10-01",
            },
            relationships: { mappings: { data: [{ id: "1" }] } },
          },
        ],
        included: [
          {
            id: "1",
            type: "mappings",
            attributes: {
              externalSite: "myanimelist/anime",
              externalId: "52991",
            },
          },
        ],
      }),
    );
  };
  try {
    const results = await search("anime", "Frieren");
    assert.equal(accept, "application/vnd.api+json");
    assert.equal(results[0].id, "mal:anime:52991");
    assert.equal(results[0].source, "Kitsu");
  } finally {
    globalThis.fetch = original;
  }
});
