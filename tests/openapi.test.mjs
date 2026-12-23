import test from "node:test";
import assert from "node:assert/strict";
import { openapi } from "../server/openapi.mjs";

const expected = {
  "/api/discussions/change": ["post"],
  "/api/pair/code": ["post"],
  "/api/pair/redeem": ["post"],
  "/api/pair/logout": ["post"],
  "/api/anime-map": ["get"],
  "/api/stream-ids": ["get"],
  "/api/catalogs": ["get"],
  "/api/books/file": ["get"],
  "/api/papers/fulltext": ["get"],
  "/api/discussions": ["get", "post"],
  "/api/session": ["get"],
  "/api/manga": ["get"],
  "/api/manga/image": ["get"],
  "/api/image-hash": ["get"],
  "/api/image-meta": ["get"],
  "/api/search": ["get"],
  "/api/openapi.json": ["get"],
  "/api/addons/manifest": ["post"],
  "/api/addons/resource": ["post"],
  "/api/opds": ["post"],
  "/api/subtitle": ["post"],
  "/api/anilist": ["post"],
  "/api/forum": ["get", "post"],
  "/api/forum/{id}": ["get"],
  "/api/forum/{id}/replies": ["post"],
  "/api/forum/{id}/vote": ["post"],
  "/api/forum/{id}/report": ["post"],
  "/api/community/settings": ["get"],
  "/api/health": ["get"],
  "/api/health/ready": ["get"],
  "/api/admin/metrics": ["get"],
  "/api/admin": ["get"],
  "/api/admin/settings": ["post"],
  "/api/admin/moderate": ["post"],
  "/api/site-info": ["get"],
  "/api/admin/claim": ["post"],
  "/api/local-auth/status": ["get"],
  "/api/local-auth/setup": ["post"],
  "/api/local-auth/login": ["post"],
  "/api/local-auth/register": ["post"],
  "/api/local-auth/logout": ["post"],
  "/api/local-auth/password": ["post"],
  "/api/local-auth/sessions": ["get"],
  "/api/local-auth/sessions/revoke": ["post"],
  "/api/local-auth/sessions/revoke-others": ["post"],
  "/api/local-auth/account/export": ["get"],
  "/api/local-auth/account/delete": ["post"],
  "/api/auth/identity/login": ["get"],
  "/api/auth/identity/callback": ["get"],
  "/api/sync": ["get", "post"],
  "/api/connections": ["get", "post"],
  "/api/trackers/import": ["post"],
  "/api/trackers/write": ["post"],
  "/api/opds/v2": ["post"],
  "/api/opds/file": ["get"],
  "/api/manga/addon": ["post"],
  "/api/manga/custom": ["get"],
  "/api/source-health": ["post"],
  "/api/books/public": ["get"],
  "/api/papers/doi": ["get"],
  "/api/papers/zotero": ["get"],
  "/api/forum/subscriptions": ["get", "post"],
  "/api/native-torrent/stream": ["get"],
  "/api/native-torrent/stats": ["get"],
  "/api/native-media/play": ["get"],
  "/api/native-media/subtitle": ["get"],
};

const methods = new Set(["get", "post", "put", "patch", "delete", "head", "options"]);

function parametersFor(item, operation) {
  return [...(item.parameters || []), ...(operation.parameters || [])];
}

test("OpenAPI 3.1 spec covers every expected API route and method", () => {
  assert.equal(openapi.openapi, "3.1.0");
  assert.equal(openapi.info.version, "5.5.0");
  assert.equal(openapi.info.title, "Mochi API");
  assert.ok(openapi.info.description.includes("desktop shell"));
  assert.deepEqual(openapi.servers, [{ url: "/" }]);
  assert.deepEqual(
    Object.keys(openapi.paths).sort(),
    Object.keys(expected).sort(),
  );
  for (const [pathname, expectedMethods] of Object.entries(expected)) {
    const item = openapi.paths[pathname];
    assert.ok(item && typeof item === "object", pathname);
    const actualMethods = Object.keys(item)
      .filter((key) => methods.has(key))
      .sort();
    assert.deepEqual(
      actualMethods,
      [...expectedMethods].sort(),
      pathname + " methods",
    );
    for (const method of expectedMethods) {
      const operation = item[method];
      assert.ok(operation, pathname + " " + method);
      assert.ok(
        typeof operation.summary === "string" && operation.summary.length,
        pathname + " " + method + " summary",
      );
      assert.ok(
        operation.responses && Object.keys(operation.responses).length,
        pathname + " " + method + " responses",
      );
      const placeholders = [...pathname.matchAll(/\{([^}]+)\}/g)].map(
        (match) => match[1],
      );
      for (const name of placeholders) {
        const parameter = parametersFor(item, operation).find(
          (candidate) => candidate.in === "path" && candidate.name === name,
        );
        assert.ok(
          parameter && parameter.required === true,
          pathname + " " + method + " path parameter " + name,
        );
      }
      for (const parameter of parametersFor(item, operation)) {
        assert.ok(parameter.name && parameter.in, pathname + " parameter");
        assert.ok(parameter.schema, pathname + " " + parameter.name + " schema");
      }
      if (item.parameters) {
        for (const parameter of item.parameters)
          assert.equal(parameter.in, "path", pathname + " path-level parameter");
      }
    }
  }
});

test("OpenAPI documents native desktop, identity and public routes accurately", () => {
  const requiredQuery = (pathname, names) => {
    const params = openapi.paths[pathname].get.parameters || [];
    for (const name of names) {
      const parameter = params.find(
        (candidate) => candidate.in === "query" && candidate.name === name,
      );
      assert.ok(parameter, pathname + " " + name);
      assert.equal(parameter.required, true, pathname + " " + name);
    }
  };
  requiredQuery("/api/papers/doi", ["doi"]);
  requiredQuery("/api/papers/zotero", ["library"]);
  requiredQuery("/api/opds/file", ["url"]);
  requiredQuery("/api/manga/custom", ["endpoint", "action"]);
  requiredQuery("/api/native-media/play", ["ticket"]);
  requiredQuery("/api/native-media/subtitle", ["ticket", "index"]);
  requiredQuery("/api/native-torrent/stream", ["token", "index"]);
  requiredQuery("/api/native-torrent/stats", ["token"]);
  assert.equal(
    openapi.paths["/api/native-torrent/stream"].get.responses[206].description,
    "Partial byte range",
  );
  assert.equal(
    openapi.paths["/api/native-media/play"].get.responses[206].description,
    "Partial byte range",
  );
  assert.ok(
    openapi.paths["/api/native-media/subtitle"].get.responses[200].content[
      "text/vtt"
    ],
  );
  assert.ok(
    openapi.paths["/api/papers/fulltext"].get.responses[200].content[
      "text/plain"
    ],
  );
  assert.equal(
    openapi.paths["/api/auth/identity/login"].get.responses[302].description,
    "Redirect to the configured identity provider, or to /local-auth?error=identity on failure",
  );
  assert.equal(
    openapi.paths["/api/auth/identity/callback"].get.responses[302].description,
    "Redirect to return_to with an HttpOnly session cookie, or to /local-auth?error=identity on failure",
  );
});

test("OpenAPI marks signed-in and capability-scoped operations with security", () => {
  const session = [{ session: [] }];
  for (const [pathname, method] of [
    ["/api/sync", "get"],
    ["/api/sync", "post"],
    ["/api/connections", "get"],
    ["/api/connections", "post"],
    ["/api/trackers/import", "post"],
    ["/api/trackers/write", "post"],
    ["/api/forum/subscriptions", "get"],
    ["/api/forum/subscriptions", "post"],
    ["/api/admin", "get"],
    ["/api/admin/metrics", "get"],
    ["/api/admin/settings", "post"],
    ["/api/admin/moderate", "post"],
    ["/api/admin/claim", "post"],
    ["/api/discussions", "post"],
    ["/api/discussions/change", "post"],
    ["/api/forum", "post"],
    ["/api/forum/{id}/replies", "post"],
    ["/api/forum/{id}/vote", "post"],
    ["/api/forum/{id}/report", "post"],
    ["/api/pair/code", "post"],
    ["/api/local-auth/password", "post"],
    ["/api/local-auth/sessions", "get"],
    ["/api/local-auth/sessions/revoke", "post"],
    ["/api/local-auth/sessions/revoke-others", "post"],
    ["/api/local-auth/account/export", "get"],
    ["/api/local-auth/account/delete", "post"],
  ])
    assert.deepEqual(
      openapi.paths[pathname][method].security,
      session,
      pathname + " " + method,
    );
  assert.deepEqual(
    openapi.paths["/api/pair/logout"].post.security,
    [{ communityDevice: [] }],
  );
  for (const [pathname, method] of [
    ["/api/openapi.json", "get"],
    ["/api/health", "get"],
    ["/api/health/ready", "get"],
    ["/api/books/public", "get"],
    ["/api/papers/doi", "get"],
    ["/api/papers/zotero", "get"],
    ["/api/opds/file", "get"],
    ["/api/manga/custom", "get"],
    ["/api/auth/identity/login", "get"],
    ["/api/auth/identity/callback", "get"],
    ["/api/native-media/play", "get"],
    ["/api/native-media/subtitle", "get"],
    ["/api/native-torrent/stream", "get"],
    ["/api/native-torrent/stats", "get"],
    ["/api/local-auth/status", "get"],
    ["/api/forum", "get"],
    ["/api/discussions", "get"],
    ["/api/forum/{id}", "get"],
    ["/api/manga", "get"],
    ["/api/search", "get"],
    ["/api/catalogs", "get"],
  ])
    assert.equal(
      openapi.paths[pathname][method].security,
      undefined,
      pathname + " " + method,
    );
});
