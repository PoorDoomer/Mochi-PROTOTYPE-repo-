import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import worker from "../server/index.mjs";
import { openDatabase } from "../server/local/sqlite.mjs";

async function withWorker(run) {
  const dir = await mkdtemp(path.join(os.tmpdir(), "mochi-forum-pages-"));
  const DB = openDatabase(path.join(dir, "db.sqlite"), "drizzle");
  const env = { DB, ADMIN_EMAIL: "owner@example.org" };
  const call = (route, { method = "GET", data, id } = {}) =>
    worker.fetch(
      new Request("https://mochi.example" + route, {
        method: data === undefined ? method : "POST",
        headers: {
          ...(data === undefined && method === "GET"
            ? {}
            : { "Content-Type": "application/json" }),
          ...(id ? { "oai-authenticated-user-id": id } : {}),
        },
        body: data === undefined ? undefined : JSON.stringify(data),
      }),
      env,
    );
  try {
    await run({ DB, env, call });
  } finally {
    DB.close();
    await rm(dir, { recursive: true, force: true });
  }
}

async function createThread(call, id = "alice") {
  const created = await call("/api/forum", {
    method: "POST",
    data: {
      title: "Pagination reading room",
      body: "A discussion with enough replies to paginate.",
    },
    id,
  });
  assert.equal(created.status, 201);
  return (await created.json()).id;
}

test("forum replies paginate in stable order with bounded limits and total counts", () =>
  withWorker(async ({ call, DB }) => {
    const id = await createThread(call);
    const base = Date.parse("2026-01-01T00:00:00.000Z");
    const expected = Array.from({ length: 125 }, (_, i) => {
      const createdAt = new Date(base + Math.floor(i / 3) * 1000).toISOString();
      return {
        id: "r-" + String(i).padStart(3, "0"),
        author: "Seed reader",
        body: "Seeded reply " + i,
        spoiler: 0,
        created_at: createdAt,
      };
    });
    const insert = DB.raw.prepare(
      "INSERT INTO replies(id,thread_id,author_id,author,body,spoiler,created_at) VALUES(?,?,?,?,?,?,?)",
    );
    // Insert in reverse so row order cannot accidentally decide equal-timestamp ties.
    for (const item of [...expected].reverse())
      insert.run(
        item.id,
        id,
        "seed-user",
        item.author,
        item.body,
        item.spoiler,
        item.created_at,
      );

    const firstResponse = await call(`/api/forum/${id}`);
    assert.equal(firstResponse.status, 200);
    const first = await firstResponse.json();
    assert.equal(first.thread.id, id);
    assert.equal(first.thread.title, "Pagination reading room");
    assert.equal(first.replies.length, 50);
    assert.equal(first.limit, 50);
    assert.equal(first.total, 125);
    assert.equal(first.hasMore, true);
    assert.equal(typeof first.nextCursor, "string");
    assert.deepEqual(
      Object.keys(first.replies[0]).sort(),
      ["author", "body", "created_at", "id", "spoiler"],
    );
    assert.ok(!JSON.stringify(first).includes("author_id"));
    assert.deepEqual(
      first.replies.map((reply) => reply.id),
      expected.slice(0, 50).map((reply) => reply.id),
    );

    let cursor = null,
      pages = 0,
      collected = [],
      lastPage = null;
    do {
      const query = new URLSearchParams({ limit: "40" });
      if (cursor) query.set("cursor", cursor);
      const response = await call(`/api/forum/${id}?${query}`);
      assert.equal(response.status, 200);
      const page = await response.json();
      assert.equal(page.total, 125);
      assert.equal(page.limit, 40);
      assert.equal(page.hasMore, page.nextCursor !== null);
      collected.push(...page.replies);
      cursor = page.nextCursor;
      lastPage = page;
      pages++;
      assert.ok(pages <= 5, "pagination should terminate");
    } while (cursor);
    assert.equal(pages, 4);
    assert.equal(collected.length, 125);
    assert.equal(new Set(collected.map((reply) => reply.id)).size, 125);
    assert.deepEqual(
      collected.map((reply) => reply.id),
      expected.map((reply) => reply.id),
    );
    assert.equal(lastPage.replies.length, 5);
    assert.equal(lastPage.hasMore, false);
    assert.equal(lastPage.nextCursor, null);

    for (const [query, expectedLimit, expectedLength] of [
      ["limit=1000", 100, 100],
      ["limit=100", 100, 100],
      ["limit=1", 1, 1],
      ["limit=-5", 50, 50],
      ["limit=0", 50, 50],
      ["limit=abc", 50, 50],
      ["limit=1.5", 50, 50],
      ["limit=", 50, 50],
    ]) {
      const response = await call(`/api/forum/${id}?${query}`);
      assert.equal(response.status, 200, query);
      const page = await response.json();
      assert.equal(page.limit, expectedLimit, query);
      assert.equal(page.replies.length, expectedLength, query);
      assert.equal(page.total, 125, query);
      assert.equal(page.hasMore, true, query);
    }

    const offsetPage = await (
      await call(`/api/forum/${id}?limit=30&offset=30`)
    ).json();
    assert.deepEqual(
      offsetPage.replies.map((reply) => reply.id),
      expected.slice(30, 60).map((reply) => reply.id),
    );
    assert.equal(offsetPage.hasMore, true);
    assert.equal(offsetPage.total, 125);
    assert.equal(
      offsetPage.nextCursor,
      expected[59].created_at + "|" + expected[59].id,
    );
    const lastOffsetPage = await (
      await call(`/api/forum/${id}?limit=30&offset=120`)
    ).json();
    assert.deepEqual(
      lastOffsetPage.replies.map((reply) => reply.id),
      expected.slice(120).map((reply) => reply.id),
    );
    assert.equal(lastOffsetPage.hasMore, false);
    assert.equal(lastOffsetPage.nextCursor, null);
    const beyond = await (
      await call(`/api/forum/${id}?limit=10&offset=999`)
    ).json();
    assert.deepEqual(beyond.replies, []);
    assert.equal(beyond.total, 125);
    assert.equal(beyond.hasMore, false);
    assert.equal(beyond.nextCursor, null);
    for (const query of ["limit=10&offset=-5", "limit=10&offset=abc"]) {
      const page = await (await call(`/api/forum/${id}?${query}`)).json();
      assert.deepEqual(
        page.replies.map((reply) => reply.id),
        expected.slice(0, 10).map((reply) => reply.id),
        query,
      );
    }

    for (const cursor of [
      "bad",
      "r-001",
      "2026-01-01T00:00:00.000Z|",
      "|r-001",
      "2026-01-01|r-001",
      "2026-01-01T00:00:00.000Z|r-001|extra",
      "2026-01-01T00:00:00.000Z|" + "a".repeat(151),
      "2026-01-01T00:00:00.000Z|bad\u0001id",
    ]) {
      const response = await call(
        `/api/forum/${id}?cursor=${encodeURIComponent(cursor)}`,
      );
      assert.equal(response.status, 400, cursor);
      assert.match((await response.json()).error, /Invalid replies cursor/i);
    }
  }));

test("posting a reply returns the created reply and keeps counts and pages consistent", () =>
  withWorker(async ({ call, DB }) => {
    const id = await createThread(call);
    const insert = DB.raw.prepare(
      "INSERT INTO replies(id,thread_id,author_id,author,body,spoiler,created_at) VALUES(?,?,?,?,?,?,?)",
    );
    for (let i = 0; i < 60; i++)
      insert.run(
        "old-" + String(i).padStart(3, "0"),
        id,
        "seed-user",
        "Seed reader",
        "Older reply " + i,
        0,
        new Date(Date.parse("2020-01-01T00:00:00.000Z") + i * 1000).toISOString(),
      );

    const first = await (await call(`/api/forum/${id}`)).json();
    assert.equal(first.replies.length, 50);
    assert.equal(first.total, 60);
    assert.equal(first.hasMore, true);

    const postedResponse = await call(`/api/forum/${id}/replies`, {
      method: "POST",
      data: { body: "A fresh reply from Bob.", spoiler: true },
      id: "bob",
    });
    assert.equal(postedResponse.status, 201);
    const posted = await postedResponse.json();
    assert.equal(posted.ok, true);
    assert.equal(posted.total, 61);
    assert.equal(posted.reply.id, posted.id);
    assert.equal(posted.reply.body, "A fresh reply from Bob.");
    assert.equal(posted.reply.spoiler, 1);
    assert.equal(typeof posted.reply.author, "string");
    assert.match(posted.reply.created_at, /^\d{4}-\d{2}-\d{2}T/);
    assert.ok(!JSON.stringify(posted).includes("author_id"));

    const detail = await (await call(`/api/forum/${id}?limit=100`)).json();
    assert.equal(detail.total, 61);
    assert.equal(detail.thread.replies, 61);
    assert.equal(detail.replies.length, 61);
    assert.equal(detail.replies.at(-1).id, posted.reply.id);
    assert.equal(detail.hasMore, false);
    assert.equal(detail.nextCursor, null);

    const defaultPage = await (await call(`/api/forum/${id}`)).json();
    assert.equal(defaultPage.total, 61);
    assert.equal(defaultPage.replies.length, 50);
    assert.equal(defaultPage.hasMore, true);

    assert.equal(
      (
        await call(`/api/forum/${id}/replies`, {
          method: "POST",
          data: { body: "Guests still cannot reply." },
        })
      ).status,
      401,
    );
  }));
