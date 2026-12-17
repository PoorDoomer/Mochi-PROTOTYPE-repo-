import test from "node:test";
import assert from "node:assert/strict";
import worker from "../server/index.mjs";

function request(path, origin, method = "GET", env = {}) {
  return worker.fetch(
    new Request("https://mochi.example/api/" + path, {
      method,
      headers: {
        origin,
        "Content-Type": "application/json",
        "oai-authenticated-user-id": "alice",
      },
      ...(method === "POST" ? { body: "{}" } : {}),
    }),
    env,
  );
}
test("only native WebViews get anonymous mobile catalog access, including failures", async () => {
  for (const origin of ["https://localhost", "capacitor://localhost"]) {
    for (const path of [
      "books/public",
      "books/file",
      "catalogs",
      "papers/fulltext",
      "papers/doi",
      "papers/zotero",
      "opds/file",
      "opds/v2",
      "manga/custom",
      "manga/addon",
      "source-health",
      "anilist",
    ]) {
      const pre = await request(path, origin, "OPTIONS");
      assert.equal(pre.status, 204, path);
      assert.equal(pre.headers.get("Access-Control-Allow-Origin"), origin);
      assert.doesNotMatch(
        pre.headers.get("Access-Control-Allow-Headers"),
        /authorization/i,
      );
      assert.equal(pre.headers.has("Access-Control-Allow-Credentials"), false);
      assert.match(pre.headers.get("Vary"), /Origin/i);
    }
    const bad = await request("papers/fulltext?id=no", origin);
    assert.equal(bad.status, 400);
    assert.equal(bad.headers.get("Access-Control-Allow-Origin"), origin);
    assert.notEqual((await request("manga/addon", origin, "POST")).status, 403);
    for (const privatePath of ["sync", "admin", "session", "integrations"]) {
      assert.equal(
        (await request(privatePath, origin, "OPTIONS")).headers.has(
          "Access-Control-Allow-Origin",
        ),
        false,
      );
    }
  }
  for (const origin of [
    "null",
    "http://localhost",
    "https://localhost.attacker.invalid",
    "https://localhost:444",
  ]) {
    assert.equal(
      (await request("opds/file", origin, "OPTIONS")).headers.has(
        "Access-Control-Allow-Origin",
      ),
      false,
    );
    assert.equal((await request("opds/v2", origin, "POST")).status, 403);
  }
});
test("cross-origin OPDS requests never consult a signed-in user's vault", async () => {
  const previous = globalThis.fetch;
  let queries = 0;
  const env = {
    DB: {
      prepare() {
        queries++;
        throw Error("private database");
      },
    },
    INTEGRATION_KEY: "x".repeat(40),
  };
  globalThis.fetch = async (_, options) => {
    assert.equal(new Headers(options.headers).has("Authorization"), false);
    return new Response("sample", {
      headers: { "content-type": "text/plain" },
    });
  };
  try {
    const response = await request(
      "opds/file?url=https%3A%2F%2Fexample.org%2Ftitle",
      "https://localhost",
      "GET",
      env,
    );
    assert.equal(await response.text(), "sample");
    assert.equal(
      response.headers.get("Access-Control-Allow-Origin"),
      "https://localhost",
    );
    assert.equal(queries, 0);
  } finally {
    globalThis.fetch = previous;
  }
});
