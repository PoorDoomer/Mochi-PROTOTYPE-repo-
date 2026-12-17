import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import worker from "../server/index.mjs";
import { openDatabase } from "../server/local/sqlite.mjs";

export function snapshot() {
  return {
    schemaVersion: 2,
    entries: [],
    addons: [],
    exportedAt: "2026-01-01T00:00:00.000Z",
    preferences: {
      theme: "sakura",
      density: "comfortable",
      layout: "grid",
      player: "mochi",
      cardSize: "medium",
      mascotStyle: "cat",
      readingFont: "serif",
      fontSize: 16,
      roundness: 22,
      readingSize: 19,
      readingLineHeight: 1.9,
      readingWidth: 780,
      videoVolume: 1,
      videoSpeed: 1,
      subtitleOffset: 0,
      reducedMotion: true,
      hero: true,
      mascot: true,
      accent: "",
      homeOrder: ["continue", "picks", "community", "sources"],
      hiddenHome: [],
    },
    workspace: {
      collections: [],
      savedSearches: [],
      annotations: [],
      history: [],
      mangaAddons: [],
      presets: [],
      goal: { enabled: false, minutes: 20 },
      deleted: {},
      editionLinks: {},
    },
  };
}
async function withWorker(run) {
  const dir = await mkdtemp(path.join(os.tmpdir(), "mochi-invariants-"));
  const DB = openDatabase(path.join(dir, "db.sqlite"), "drizzle");
  const env = { DB, ADMIN_EMAIL: "owner@example.org" };
  const post = (route, data, id = "alice") =>
    worker.fetch(
      new Request("https://mochi.example" + route, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://mochi.example",
          "oai-authenticated-user-id": id,
          "oai-authenticated-user-email":
            id === "owner" ? "owner@example.org" : "reader@example.org",
        },
        body: JSON.stringify(data),
      }),
      env,
    );
  try {
    await run({ DB, post, env });
  } finally {
    DB.close();
    await rm(dir, { recursive: true, force: true });
  }
}
test("public source reads skip owner lookup while session/admin ownership stays enforced", () =>
  withWorker(async ({ DB, env }) => {
    DB.raw
      .prepare("INSERT INTO settings(key,value) VALUES('ownerUserId','bob')")
      .run();
    const queries = [];
    const tracked = Object.create(DB);
    tracked.prepare = (sql) => {
      queries.push(sql);
      return DB.prepare(sql);
    };
    const get = (path) =>
      worker.fetch(
        new Request("https://mochi.example" + path, {
          headers: {
            "oai-authenticated-user-id": "bob",
            "oai-authenticated-user-email": "reader@example.org",
          },
        }),
        { ...env, DB: tracked },
      );
    assert.equal((await get("/api/manga")).status, 200);
    assert.equal(queries.length, 0);
    const session = await (await get("/api/session")).json();
    assert.equal(session.user.admin, true);
    assert.ok(queries.some((sql) => sql.includes("ownerUserId")));
    assert.equal((await get("/api/admin")).status, 200);
  }));
test("identical concurrent sync writes cannot both consume the same revision", () =>
  withWorker(async ({ post }) => {
    const responses = await Promise.all(
      Array.from({ length: 8 }, () =>
        post("/api/sync", { version: 0, snapshot: snapshot() }),
      ),
    );
    assert.equal(responses.filter((r) => r.status === 200).length, 1);
    assert.equal(responses.filter((r) => r.status === 409).length, 7);
  }));
test("sync rejects poisoned nested data and isolates account rows", () =>
  withWorker(async ({ post }) => {
    const broken = snapshot();
    broken.workspace.annotations = "poison";
    assert.equal(
      (await post("/api/sync", { version: 0, snapshot: broken })).status,
      400,
    );
    assert.equal(
      (await post("/api/sync", { version: 0, snapshot: snapshot() }, "bob"))
        .status,
      200,
    );
    assert.equal(
      (await post("/api/sync", { version: 0, snapshot: snapshot() }, "alice"))
        .status,
      200,
    );
  }));
test("concurrent forum writes enforce thread and request limits atomically", () =>
  withWorker(async ({ DB, post }) => {
    const responses = await Promise.all(
      Array.from({ length: 12 }, (_, i) =>
        post("/api/forum", {
          title: `Concurrent thread ${i}`,
          body: "Enough content for a valid discussion.",
        }),
      ),
    );
    assert.equal(responses.filter((r) => r.status === 201).length, 5);
    const { id } = await responses.find((r) => r.status === 201).json();
    DB.raw.prepare("DELETE FROM rate_limits").run();
    const replies = await Promise.all(
      Array.from({ length: 45 }, () =>
        post(`/api/forum/${id}/replies`, { body: "Concurrent reply" }),
      ),
    );
    assert.equal(replies.filter((r) => r.status === 201).length, 30);
    assert.equal(replies.filter((r) => r.status === 429).length, 15);
  }));
test("moderation deletes subscriptions along with a thread", () =>
  withWorker(async ({ DB, post }) => {
    const { id } = await (
      await post("/api/forum", {
        title: "Subscribed thread",
        body: "A discussion with a follower.",
      })
    ).json();
    assert.equal(
      (await post("/api/forum/subscriptions", { id, follow: true })).status,
      200,
    );
    assert.equal(
      (await post("/api/admin/moderate", { id, action: "delete" }, "owner"))
        .status,
      200,
    );
    assert.equal(
      DB.raw.prepare("SELECT count(*) AS n FROM subscriptions").get().n,
      0,
    );
  }));
test("native community codes are single-use, forum-only, expire and can be revoked", () =>
  withWorker(async ({ post, env, DB }) => {
    const res = await post("/api/pair/code", {}, "owner");
    assert.equal(res.status, 200);
    const { code } = await res.json();
    const device = (route, data, token) =>
      worker.fetch(
        new Request("https://mochi.example/api/" + route, {
          method: data ? "POST" : "GET",
          headers: {
            Origin: "https://localhost",
            "Content-Type": "application/json",
            ...(token ? { Authorization: "Bearer " + token } : {}),
          },
          body: data ? JSON.stringify(data) : undefined,
        }),
        env,
      );
    assert.equal((await device("pair/code", {})).status, 403);
    const responses = await Promise.all([
      device("pair/redeem", { code }),
      device("pair/redeem", { code }),
    ]);
    assert.deepEqual(responses.map((r) => r.status).sort(), [200, 401]);
    const { token, user } = await responses.find((r) => r.ok).json();
    assert.ok(token);
    assert.equal(user.admin, undefined);
    assert.equal(user.email, undefined);
    assert.equal((await device("admin", null, token)).ok, false);
    assert.equal((await device("sync", null, token)).ok, false);
    assert.equal(
      (
        await device(
          "discussions",
          {
            work: "series:one",
            scope: "work",
            body: "I loved the ending!",
            title: "One",
          },
          token,
        )
      ).status,
      201,
    );
    assert.equal((await device("pair/logout", {}, token)).status, 200);
    assert.equal(
      (await device("discussions", { work: "series:one", body: "Hi" }, token))
        .status,
      401,
    );
    const next = await (await post("/api/pair/code", {})).json();
    DB.raw
      .prepare(
        "UPDATE settings SET value=json_set(value,'$.expires',0) WHERE key LIKE 'pair:%'",
      )
      .run();
    assert.equal(
      (await device("pair/redeem", { code: next.code })).status,
      401,
    );
  }));

test("comment privacy, author changes, room isolation, moderator lock and removal", () =>
  withWorker(async ({ post, env, DB }) => {
    const item = {
      work: "title:manga:delivery",
      scope: "chapter:1",
      body: "The letter!",
      title: "Delivery",
      spoiler: true,
    };
    const { id, threadId } = await (
      await post("/api/discussions", item)
    ).json();
    const get = async (path, reader = "alice") =>
      (
        await worker.fetch(
          new Request("https://mochi.example/api/" + path, {
            headers: { "oai-authenticated-user-id": reader },
          }),
          env,
        )
      ).json();
    const route =
      "discussions?" +
      new URLSearchParams({ work: item.work, scope: item.scope });
    const owner = await get(route);
    assert.equal(owner.comments[0].mine, 1);
    assert.equal((await get(route, "bob")).comments[0].mine, 0);
    assert.ok(
      !JSON.stringify(await get("forum/" + threadId)).includes("author_id"),
    );
    const change = { ...item, id, action: "edit", body: "New text" };
    assert.equal(
      (await post("/api/discussions/change", change, "bob")).status,
      403,
    );
    assert.equal(
      (await post("/api/discussions/change", { ...change, scope: "chapter:2" }))
        .status,
      403,
    );
    assert.equal((await post("/api/discussions/change", change)).status, 200);
    assert.equal((await get(route)).comments[0].body, "New text");
    DB.raw.prepare("UPDATE threads SET locked=1 WHERE id=?").run(threadId);
    assert.equal((await post("/api/discussions/change", change)).status, 403);
    DB.raw.prepare("UPDATE threads SET locked=0 WHERE id=?").run(threadId);
    assert.equal(
      (await post("/api/discussions/change", { ...change, action: "delete" }))
        .status,
      200,
    );
    assert.equal((await get(route)).comments.length, 0);
  }));
