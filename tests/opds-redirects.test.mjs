import { test } from "node:test";
import assert from "node:assert/strict";
import { enhancedApi } from "../server/enhanced.mjs";
import { vault } from "../server/integrations.mjs";
import { openDatabase } from "../server/local/sqlite.mjs";

test("OPDS file acquisitions follow redirects to the Gutenberg cache", async () => {
  const original = globalThis.fetch;
  const seen = [];
  const start = "https://www.gutenberg.org/ebooks/11.epub3.images";
  const final = "https://www.gutenberg.org/cache/epub/11/pg11-images.epub";
  globalThis.fetch = async (url, options) => {
    seen.push({ url: String(url), options });
    if (String(url) === start)
      return new Response(null, {
        status: 302,
        headers: { location: "/cache/epub/11/pg11-images.epub" },
      });
    if (String(url) === final)
      return new Response(new Uint8Array([80, 75, 3, 4, 7]), {
        headers: { "Content-Type": "application/epub+zip" },
      });
    return new Response("unexpected " + url, { status: 500 });
  };
  try {
    const response = await enhancedApi(
      new Request(
        "https://mochi.example/api/opds/file?url=" +
          encodeURIComponent(start),
      ),
      {},
      null,
    );
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), "application/epub+zip");
    assert.deepEqual([...new Uint8Array(await response.arrayBuffer())], [
      80, 75, 3, 4, 7,
    ]);
    assert.deepEqual(
      seen.map((item) => item.url),
      [start, final],
    );
    assert.equal(seen[0].options.redirect, "manual");
  } finally {
    globalThis.fetch = original;
  }
});

test("OPDS v2 catalogs follow same-origin redirects and report the final URL", async () => {
  const original = globalThis.fetch;
  const seen = [];
  globalThis.fetch = async (url) => {
    seen.push(String(url));
    if (String(url) === "https://library.example.test/start")
      return new Response(null, {
        status: 301,
        headers: { location: "/feed" },
      });
    if (String(url) === "https://library.example.test/feed")
      return new Response(JSON.stringify({ publications: [] }), {
        headers: { "Content-Type": "application/opds+json" },
      });
    return new Response("unexpected " + url, { status: 500 });
  };
  try {
    const response = await enhancedApi(
      new Request("https://mochi.example/api/opds/v2", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ endpoint: "https://library.example.test/start" }),
      }),
      {},
      null,
    );
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.equal(data.url, "https://library.example.test/feed");
    assert.match(data.content, /publications/);
    assert.deepEqual(seen, [
      "https://library.example.test/start",
      "https://library.example.test/feed",
    ]);
  } finally {
    globalThis.fetch = original;
  }
});

test("OPDS redirects never forward vault credentials to another origin", async () => {
  const original = globalThis.fetch;
  const db = openDatabase(":memory:", "drizzle");
  const env = { DB: db, INTEGRATION_KEY: "b".repeat(64) };
  const user = { id: "alice" };
  const seen = [];
  globalThis.fetch = async (url, options) => {
    seen.push({
      url: String(url),
      authorization: options?.headers?.Authorization,
    });
    if (String(url) === "https://library.example.test/catalog/book.epub")
      return new Response(null, {
        status: 302,
        headers: { location: "https://cdn.example.test/book.epub" },
      });
    if (String(url) === "https://cdn.example.test/book.epub")
      return new Response(new Uint8Array([80, 75, 3, 4]), {
        headers: { "Content-Type": "application/epub+zip" },
      });
    return new Response("unexpected " + url, { status: 500 });
  };
  try {
    await vault(env, user, "opds", {
      endpoint: "https://library.example.test/catalog",
      username: "reader",
      password: "secret",
    });
    const response = await enhancedApi(
      new Request(
        "https://mochi.example/api/opds/file?url=" +
          encodeURIComponent(
            "https://library.example.test/catalog/book.epub",
          ),
      ),
      env,
      user,
    );
    assert.equal(response.status, 200);
    assert.match(seen[0].authorization, /^Basic /);
    assert.equal(seen[1].authorization, undefined);
    assert.equal(await response.arrayBuffer().then((b) => b.byteLength), 4);

    // An unsafe redirect target is rejected before any request is made to it.
    let calls = 0;
    globalThis.fetch = async (url) => {
      calls++;
      if (String(url) === "https://library.example.test/catalog/book.epub")
        return new Response(null, {
          status: 302,
          headers: { location: "http://insecure.example/book.epub" },
        });
      throw new Error("unexpected " + url);
    };
    await assert.rejects(
      () =>
        enhancedApi(
          new Request(
            "https://mochi.example/api/opds/file?url=" +
              encodeURIComponent(
                "https://library.example.test/catalog/book.epub",
              ),
          ),
          env,
          user,
        ),
      /unsafe address/,
    );
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = original;
    db.close();
  }
});

test("OPDS redirect loops are bounded and final type/size checks still apply", async () => {
  const original = globalThis.fetch;
  try {
    let calls = 0;
    globalThis.fetch = async () => {
      calls++;
      return new Response(null, {
        status: 302,
        headers: { location: "https://loop.example/" + calls },
      });
    };
    await assert.rejects(
      () =>
        enhancedApi(
          new Request(
            "https://mochi.example/api/opds/file?url=" +
              encodeURIComponent("https://loop.example/start"),
          ),
          {},
          null,
        ),
      /redirects too many times/,
    );
    assert.equal(calls, 5);

    globalThis.fetch = async () =>
      new Response("<html>not a book</html>", {
        headers: { "Content-Type": "text/html" },
      });
    await assert.rejects(
      () =>
        enhancedApi(
          new Request(
            "https://mochi.example/api/opds/file?url=" +
              encodeURIComponent("https://files.example/book"),
          ),
          {},
          null,
        ),
      /Unsupported library download/,
    );

    globalThis.fetch = async () =>
      new Response(new Uint8Array([37, 80, 68, 70]), {
        headers: {
          "Content-Type": "application/pdf",
          "Content-Length": String(101 * 1024 * 1024),
        },
      });
    await assert.rejects(
      () =>
        enhancedApi(
          new Request(
            "https://mochi.example/api/opds/file?url=" +
              encodeURIComponent("https://files.example/huge.pdf"),
          ),
          {},
          null,
        ),
      /exceeds 100 MB/,
    );
  } finally {
    globalThis.fetch = original;
  }
});
