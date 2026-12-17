import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { openDatabase } from "../server/local/sqlite.mjs";
import {
  vault,
  integrationApi,
  opdsAuthorization,
} from "../server/integrations.mjs";
import { validateMangaManifest } from "../server/manga-addons.mjs";
import { mangaManifest } from "../server/manga-addons.mjs";
import { fixtureOutbound } from "./provider-fixtures.mjs";
test("credential vault encrypts by user/provider and never crosses OPDS origins", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "mochi-vault-test-"));
  const DB = openDatabase(path.join(dir, "qa.sqlite"), "drizzle"),
    env = { DB, INTEGRATION_KEY: "b".repeat(64) },
    user = { id: "alice" },
    other = { id: "bob" };
  try {
    await vault(env, user, "opds", {
      endpoint: "https://books.example.org/opds",
      username: "alice",
      password: "private-password",
    });
    const row = await DB.prepare("SELECT payload FROM connections").first();
    assert.ok(!row.payload.includes("private-password"));
    assert.equal((await vault(env, user, "opds")).password, "private-password");
    await assert.rejects(vault(env, other, "opds"));
    assert.deepEqual(
      await opdsAuthorization(env, user, "https://cdn.example.org/book.epub"),
      {},
    );
    assert.match(
      (
        await opdsAuthorization(
          env,
          user,
          "https://books.example.org/file.epub",
        )
      ).Authorization,
      /^Basic /,
    );
    await assert.rejects(
      vault({ ...env, INTEGRATION_KEY: "c".repeat(64) }, user, "opds"),
    );
  } finally {
    DB.close();
    await rm(dir, { recursive: true, force: true });
  }
});
test("live tracker adapters use expected mutation methods and preserve completed counts", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "mochi-tracker-test-"));
  const DB = openDatabase(path.join(dir, "qa.sqlite"), "drizzle"),
    env = { DB, INTEGRATION_KEY: "b".repeat(64) },
    user = { id: "alice" };
  const original = globalThis.fetch;
  let seen;
  globalThis.fetch = async (url, opts) => {
    const r = new Request(url, opts);
    seen = {
      url: r.url,
      method: r.method,
      body: r.method === "GET" ? null : await r.clone().text(),
    };
    return (await fixtureOutbound(r)) || new Response("{}", { status: 401 });
  };
  const call = (p) =>
    integrationApi(
      new Request("https://mochi.example/api/trackers/write", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(p),
      }),
      env,
      user,
    );
  try {
    await vault(env, user, "mal", { token: "mochi-qa-mal" });
    const r = await call({
      provider: "mal",
      id: 104,
      progress: 12,
      status: "reading",
      kind: "manga",
    });
    assert.equal(r.status, 200);
    assert.equal(seen.method, "PATCH");
    assert.match(seen.url, /\/manga\/104\/my_list_status$/);
    assert.equal(new URLSearchParams(seen.body).get("num_chapters_read"), "12");
    await vault(env, user, "anilist", { token: "mochi-qa-anilist" });
    const a = await call({
      provider: "anilist",
      id: 104,
      progress: 12,
      status: "CURRENT",
    });
    assert.equal(a.status, 200);
    assert.equal(JSON.parse(seen.body).variables.progress, 12);
    await assert.rejects(
      call({ provider: "anilist", id: 104, progress: 1.5, status: "CURRENT" }),
    );
  } finally {
    globalThis.fetch = original;
    DB.close();
    await rm(dir, { recursive: true, force: true });
  }
});
test("manga SDK rejects unsupported schemas, wildcard hosts and private endpoints", async () => {
  const base = {
    schemaVersion: 1,
    id: "org.mochi.test",
    name: "Test",
    version: "1.0.0",
    resources: ["search", "details", "chapters", "pages"],
    imageHosts: [{ host: "images.example.org", pathPrefix: "/pages/" }],
  };
  assert.equal(
    validateMangaManifest(base, "https://addon.example.org/manifest.json").id,
    base.id,
  );
  assert.throws(() =>
    validateMangaManifest(
      { ...base, schemaVersion: 2 },
      "https://addon.example.org/manifest.json",
    ),
  );
  assert.throws(() =>
    validateMangaManifest(
      { ...base, imageHosts: [{ host: "localhost", pathPrefix: "/pages/" }] },
      "https://addon.example.org/manifest.json",
    ),
  );
  assert.throws(() =>
    validateMangaManifest(
      {
        ...base,
        imageHosts: [{ host: "images.example.org", pathPrefix: "/" }],
      },
      "https://addon.example.org/manifest.json",
    ),
  );
  assert.throws(() =>
    validateMangaManifest(base, "https://127.0.0.1/manifest.json"),
  );
});

test(
  "replacement IP decoder supports tracker formats without vulnerable classification",
  { timeout: 1000 },
  async () => {
    const { default: ip } = await import("../vendor/ip-compat/index.mjs");
    assert.equal(ip.toString(0x7f000001), "127.0.0.1");
    assert.equal(ip.toString(new Uint8Array([192, 0, 2, 1])), "192.0.2.1");
    assert.throws(() => ip.toString(-1));
    assert.equal(ip.isPublic, undefined);
  },
);
test("concurrent manga manifest requests share one bounded upstream fetch", async () => {
  const original = globalThis.fetch;
  let requests = 0;
  globalThis.fetch = async () => {
    requests++;
    await new Promise((r) => setTimeout(r, 10));
    return new Response(
      JSON.stringify({
        schemaVersion: 1,
        id: "org.mochi.concurrent",
        name: "Concurrent",
        version: "1.0.0",
        resources: ["search", "details", "chapters", "pages"],
        imageHosts: [{ host: "images.example.org", pathPrefix: "/pages/" }],
      }),
    );
  };
  try {
    const results = await Promise.all(
      Array.from({ length: 8 }, () =>
        mangaManifest("https://concurrent.example.org/manifest.json", true),
      ),
    );
    assert.equal(requests, 1);
    assert.ok(results.every((r) => r.version === "1.0.0"));
    globalThis.fetch = async () => {
      throw Error("Provider unavailable");
    };
    await assert.rejects(
      mangaManifest("https://failed.example.org/manifest.json", true),
    );
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          schemaVersion: 1,
          id: "org.mochi.retry",
          name: "Recovered",
          version: "1.0.0",
          resources: ["search", "details", "chapters", "pages"],
          imageHosts: [{ host: "images.example.org", pathPrefix: "/pages/" }],
        }),
      );
    assert.equal(
      (await mangaManifest("https://failed.example.org/manifest.json", true))
        .name,
      "Recovered",
    );
    globalThis.fetch = original;
  } finally {
    globalThis.fetch = original;
  }
});
