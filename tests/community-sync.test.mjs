import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import worker from "../server/index.mjs";
import { openDatabase } from "../server/local/sqlite.mjs";
import { mergeSnapshots, reviewSnapshots } from "../shared/merge.ts";
import { deviceRoute, forumRoute } from "../server/pairing.mjs";

const preferences = {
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
};

const entry = (id, progress = 0, updatedAt = "2026-02-01T00:00:00.000Z") => ({
  media: {
    id,
    title: "Title " + id,
    kind: "book",
    creator: "Author",
    cover: "",
    year: 2026,
    description: "",
    tags: [],
    source: "Local",
    total: 100,
    unit: "%",
  },
  progress,
  favorite: false,
  shelf: "In progress",
  addedAt: "2026-01-01T00:00:00.000Z",
  updatedAt,
});

const annotation = (id, updatedAt = "2026-02-01T00:00:00.000Z") => ({
  id,
  mediaId: "a",
  page: 1,
  quote: "A remembered line.",
  note: "A private note.",
  color: "#ffe4ef",
  kind: "highlight",
  createdAt: updatedAt,
  updatedAt,
});

const readingSession = (id, seconds, startedAt) => ({
  id,
  mediaId: "a",
  title: "Title a",
  kind: "book",
  seconds,
  startedAt,
});

const snapshot = (entries = [], workspace = {}) => ({
  schemaVersion: 2,
  entries,
  addons: [],
  exportedAt: "2026-01-01T00:00:00.000Z",
  preferences: { ...preferences },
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
    ...workspace,
  },
});

async function withWorker(run) {
  const dir = await mkdtemp(path.join(os.tmpdir(), "mochi-community-"));
  const DB = openDatabase(path.join(dir, "db.sqlite"), "drizzle");
  const env = { DB, ADMIN_EMAIL: "owner@example.org" };
  // `id` is the device's signed-in identity; a device session uses a bearer
  // token instead (see the pairing test) and never an identity header.
  const call = (route, { method = "GET", data, id, origin, token } = {}) =>
    worker.fetch(
      new Request("https://mochi.example" + route, {
        method: data === undefined ? method : "POST",
        headers: {
          ...(data === undefined && method === "GET"
            ? {}
            : { "Content-Type": "application/json" }),
          ...(origin ? { Origin: origin } : {}),
          ...(id
            ? {
                "oai-authenticated-user-id": id,
                ...(id === "owner"
                  ? { "oai-authenticated-user-email": "owner@example.org" }
                  : {}),
              }
            : {}),
          ...(token ? { Authorization: "Bearer " + token } : {}),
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

test("two-device sync returns 409 for a concurrent edit, then merges without losing positions, annotations or collections", () =>
  withWorker(async ({ call }) => {
    const deviceA = snapshot(
      [
        entry("a", 10, "2026-02-01T10:00:00.000Z"),
        entry("c", 5, "2026-02-01T10:00:00.000Z"),
      ],
      {
        collections: ["Cozy"],
        annotations: [annotation("n1", "2026-02-01T10:00:00.000Z")],
        history: [readingSession("h1", 60, "2026-02-01T09:00:00.000Z")],
      },
    );
    const first = await call("/api/sync", {
      method: "POST",
      data: { version: 0, snapshot: deviceA },
      id: "alice",
    });
    assert.equal(first.status, 200);
    assert.equal((await first.json()).version, 1);
    const shared = await (
      await call("/api/sync", { id: "alice" })
    ).json();
    assert.equal(shared.version, 1);
    assert.equal(shared.snapshot.entries.length, 2);

    // Device B edits the shared revision: new position, title, note and collection.
    const deviceB = {
      ...shared.snapshot,
      entries: [
        entry("a", 30, "2026-02-02T10:00:00.000Z"),
        entry("c", 5, "2026-02-01T10:00:00.000Z"),
        entry("d", 60, "2026-02-02T11:00:00.000Z"),
      ],
      workspace: {
        ...shared.snapshot.workspace,
        collections: ["Cozy", "Rainy"],
        annotations: [
          annotation("n1", "2026-02-01T10:00:00.000Z"),
          annotation("n2", "2026-02-02T10:00:00.000Z"),
        ],
        history: [
          readingSession("h1", 60, "2026-02-01T09:00:00.000Z"),
          readingSession("h2", 120, "2026-02-02T10:00:00.000Z"),
        ],
      },
    };
    const second = await call("/api/sync", {
      method: "POST",
      data: { version: 1, snapshot: deviceB },
      id: "alice",
    });
    assert.equal(second.status, 200);
    assert.equal((await second.json()).version, 2);

    // Device A is still on revision 1 and edited its own position and note.
    const localA = {
      ...shared.snapshot,
      entries: [
        entry("a", 40, "2026-02-03T10:00:00.000Z"),
        entry("c", 5, "2026-02-01T10:00:00.000Z"),
      ],
      workspace: {
        ...shared.snapshot.workspace,
        annotations: [
          annotation("n1", "2026-02-01T10:00:00.000Z"),
          annotation("n3", "2026-02-03T10:00:00.000Z"),
        ],
        history: [readingSession("h1", 180, "2026-02-01T09:00:00.000Z")],
      },
    };
    const conflict = await call("/api/sync", {
      method: "POST",
      data: { version: 1, snapshot: localA },
      id: "alice",
    });
    assert.equal(conflict.status, 409);
    const conflictBody = await conflict.json();
    assert.equal(conflictBody.error, "Another device updated this workspace.");
    assert.equal(conflictBody.version, 2);
    assert.ok(
      conflictBody.snapshot.entries.some(
        (item) => item.media.id === "d" && item.progress === 60,
      ),
    );

    // The review names the conflicting title before anything is merged.
    const review = reviewSnapshots(localA, conflictBody.snapshot);
    assert.equal(review.positionConflicts, 1);
    assert.deepEqual(review.titles, ["Title a"]);
    assert.equal(review.added, 1);
    assert.equal(review.removed, 0);
    assert.equal(
      mergeSnapshots(localA, conflictBody.snapshot, "remote").entries.find(
        (item) => item.media.id === "a",
      ).progress,
      30,
    );

    const merged = mergeSnapshots(localA, conflictBody.snapshot, "local");
    const saved = await call("/api/sync", {
      method: "POST",
      data: { version: conflictBody.version, snapshot: merged },
      id: "alice",
    });
    assert.equal(saved.status, 200);
    assert.equal((await saved.json()).version, 3);

    const final = await (await call("/api/sync", { id: "alice" })).json();
    assert.equal(final.version, 3);
    const entries = new Map(
      final.snapshot.entries.map((item) => [item.media.id, item]),
    );
    assert.deepEqual([...entries.keys()].sort(), ["a", "c", "d"]);
    assert.equal(entries.get("a").progress, 40);
    assert.deepEqual(
      final.snapshot.workspace.annotations.map((item) => item.id).sort(),
      ["n1", "n2", "n3"],
    );
    assert.deepEqual(
      [...final.snapshot.workspace.collections].sort(),
      ["Cozy", "Rainy"],
    );
    const history = new Map(
      final.snapshot.workspace.history.map((item) => [item.id, item]),
    );
    assert.equal(history.get("h1").seconds, 180);
    assert.equal(history.get("h2").seconds, 120);
    assert.equal(final.snapshot.preferences.theme, "sakura");
  }));

test("removal and uninstall tombstones sync across devices and never resurrect removed entries or sources", () =>
  withWorker(async ({ call }) => {
    const installed = snapshot(
      [
        entry("a", 20, "2026-02-01T00:00:00.000Z"),
        entry("gone", 10, "2026-02-01T00:00:00.000Z"),
      ],
      { annotations: [annotation("n1", "2026-02-01T00:00:00.000Z")] },
    );
    const addon = {
      id: "watchhub",
      name: "WatchHub",
      version: "1.0.0",
      endpoint: "https://watchhub.example/manifest.json",
      enabled: true,
      types: ["movie"],
      resources: ["catalog"],
      catalogs: [],
    };
    const mangaAddon = {
      id: "org.mochi.addon",
      name: "Addon",
      version: "1.0.0",
      schemaVersion: 1,
      endpoint: "https://addon.example/manifest.json",
      enabled: true,
      language: "en",
      description: "",
      imageHosts: [{ host: "img.example", pathPrefix: "/images/" }],
      resources: ["search", "details", "chapters", "pages"],
    };
    installed.addons = [addon];
    installed.workspace.mangaAddons = [mangaAddon];
    assert.equal(
      (
        await call("/api/sync", {
          method: "POST",
          data: { version: 0, snapshot: installed },
          id: "alice",
        })
      ).status,
      200,
    );
    const remote = await (await call("/api/sync", { id: "alice" })).json();
    assert.equal(remote.version, 1);

    // This device removed an entry and a note and uninstalled both sources.
    const local = snapshot([entry("a", 20, "2026-02-01T00:00:00.000Z")], {
      deleted: {
        gone: "2026-02-05T00:00:00.000Z",
        "annotation:n1": "2026-02-05T00:00:00.000Z",
      },
    });
    const merged = mergeSnapshots(local, remote.snapshot);
    assert.deepEqual(
      merged.entries.map((item) => item.media.id),
      ["a"],
    );
    assert.equal(merged.workspace.annotations.length, 0);
    // Configuration entities have no tombstones, so a merge keeps local choices.
    assert.deepEqual(merged.addons, []);
    assert.deepEqual(merged.workspace.mangaAddons, []);
    assert.equal(merged.workspace.deleted.gone, "2026-02-05T00:00:00.000Z");
    assert.equal(
      merged.workspace.deleted["annotation:n1"],
      "2026-02-05T00:00:00.000Z",
    );

    // A title added again after the tombstone survives the next merge.
    const readded = mergeSnapshots(
      snapshot([
        entry("a", 20, "2026-02-01T00:00:00.000Z"),
        entry("gone", 30, "2026-02-06T00:00:00.000Z"),
      ]),
      merged,
    );
    assert.deepEqual(
      readded.entries.map((item) => item.media.id).sort(),
      ["a", "gone"],
    );

    const saved = await call("/api/sync", {
      method: "POST",
      data: { version: 1, snapshot: merged },
      id: "alice",
    });
    assert.equal(saved.status, 200);
    assert.equal((await saved.json()).version, 2);
    const other = await (await call("/api/sync", { id: "alice" })).json();
    assert.equal(other.version, 2);
    assert.deepEqual(
      other.snapshot.entries.map((item) => item.media.id),
      ["a"],
    );
    assert.equal(other.snapshot.workspace.annotations.length, 0);
    assert.deepEqual(other.snapshot.addons, []);
    assert.deepEqual(other.snapshot.workspace.mangaAddons, []);
    assert.equal(other.snapshot.workspace.deleted.gone, "2026-02-05T00:00:00.000Z");
  }));

test("report and moderation queue are owner-only and act across devices", () =>
  withWorker(async ({ call, DB }) => {
    const created = await call("/api/forum", {
      method: "POST",
      data: {
        title: "Shared reading room",
        body: "A discussion both devices can reach.",
        mediaId: "isbn:9781234567890",
      },
      id: "alice",
    });
    assert.equal(created.status, 201);
    const { id } = await created.json();
    assert.equal(
      (
        await call(`/api/forum/${id}/replies`, {
          method: "POST",
          data: { body: "A first reply from another device." },
          id: "bob",
        })
      ).status,
      201,
    );
    // Guests can read the room but cannot report or moderate.
    const guest = await call(`/api/forum/${id}`);
    assert.equal(guest.status, 200);
    const guestView = await guest.json();
    assert.equal(guestView.replies.length, 1);
    assert.ok(!JSON.stringify(guestView).includes("author_id"));
    assert.equal(
      (
        await call(`/api/forum/${id}/report`, {
          method: "POST",
          data: { reason: "Guest reports are refused." },
        })
      ).status,
      401,
    );
    assert.equal(
      (
        await call(`/api/forum/${id}/report`, {
          method: "POST",
          data: { reason: "tiny" },
          id: "bob",
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await call(`/api/forum/${id}/report`, {
          method: "POST",
          data: { reason: "Spoilers without any warning." },
          id: "bob",
        })
      ).status,
      200,
    );
    assert.equal((await call("/api/admin", { id: "bob" })).status, 403);
    assert.equal((await call("/api/admin")).status, 403);
    const dashboard = await (await call("/api/admin", { id: "owner" })).json();
    assert.equal(dashboard.reports, 1);
    assert.equal(dashboard.reportList[0].thread_id, id);
    assert.equal(dashboard.reportList[0].reason, "Spoilers without any warning.");
    assert.equal(dashboard.reportList[0].title, "Shared reading room");
    const reportId = dashboard.reportList[0].id;

    // Moderators cannot be impersonated by a signed-in reader.
    assert.equal(
      (
        await call("/api/admin/moderate", {
          method: "POST",
          data: { action: "resolve", id: reportId },
          id: "bob",
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await call("/api/admin/moderate", {
          method: "POST",
          data: { id: reportId, action: "resolve" },
          id: "owner",
        })
      ).status,
      200,
    );
    assert.equal(
      (await (await call("/api/admin", { id: "owner" })).json()).reports,
      0,
    );
    // Locking stops replies from every device and is visible to them.
    assert.equal(
      (
        await call("/api/admin/moderate", {
          method: "POST",
          data: { id, action: "lock", locked: true },
          id: "owner",
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await call(`/api/forum/${id}/replies`, {
          method: "POST",
          data: { body: "Should be refused while locked." },
          id: "bob",
        })
      ).status,
      403,
    );
    assert.equal((await (await call(`/api/forum/${id}`)).json()).thread.locked, 1);
    assert.equal(
      (
        await call("/api/admin/moderate", {
          method: "POST",
          data: { id, action: "lock", locked: false },
          id: "owner",
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await call(`/api/forum/${id}/replies`, {
          method: "POST",
          data: { body: "Reply after unlocking." },
          id: "bob",
        })
      ).status,
      201,
    );
    assert.equal(
      (
        await call("/api/admin/moderate", {
          method: "POST",
          data: { id, action: "publish" },
          id: "owner",
        })
      ).status,
      400,
    );
    // Removal deletes the room, its replies and any open report.
    assert.equal(
      (
        await call(`/api/forum/${id}/report`, {
          method: "POST",
          data: { reason: "Please remove this thread." },
          id: "bob",
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await call("/api/admin/moderate", {
          method: "POST",
          data: { id, action: "delete" },
          id: "owner",
        })
      ).status,
      200,
    );
    assert.equal((await call(`/api/forum/${id}`)).status, 404);
    assert.equal(
      DB.raw.prepare("SELECT count(*) AS n FROM replies WHERE thread_id=?").get(id)
        .n,
      0,
    );
    assert.equal(
      DB.raw.prepare("SELECT count(*) AS n FROM reports").get().n,
      0,
    );
  }));

test("pairing codes stay forum-only and expired, unknown or revoked sessions are refused", () =>
  withWorker(async ({ call, DB }) => {
    // The client allow-list mirrors the server boundary.
    for (const route of [
      "/api/discussions",
      "/api/discussions/change",
      "/api/forum",
      "/api/forum/room/replies",
      "/api/forum/room/report",
      "/api/forum/room/vote",
      "/api/community/settings",
    ])
      assert.equal(forumRoute(route), true, route);
    for (const route of ["/api/sync", "/api/admin", "/api/admin/moderate", "/api/session"])
      assert.equal(forumRoute(route), false, route);
    assert.equal(deviceRoute("/api/pair/redeem"), true);
    assert.equal(deviceRoute("/api/pair/code"), false);
    assert.equal(deviceRoute("/api/pair/logout"), true);
    assert.equal(deviceRoute("/api/sync"), false);

    const minted = await call("/api/pair/code", {
      method: "POST",
      data: {},
      id: "alice",
      origin: "https://mochi.example",
    });
    assert.equal(minted.status, 200);
    const { code } = await minted.json();
    const redeemed = await call("/api/pair/redeem", {
      method: "POST",
      data: { code },
      origin: "https://localhost",
    });
    assert.equal(redeemed.status, 200);
    const { token, user } = await redeemed.json();
    assert.match(token, /^[a-f0-9]{64}$/);
    assert.equal(user.email, undefined);
    assert.equal(user.admin, undefined);
    assert.equal(
      (
        await call("/api/pair/redeem", {
          method: "POST",
          data: { code },
          origin: "https://localhost",
        })
      ).status,
      401,
    );
    // A paired device reaches forum rooms only.
    assert.equal((await call("/api/session", { token })).status, 200);
    assert.equal(
      (await (await call("/api/session", { token })).json()).user,
      null,
    );
    assert.equal(
      (
        await call("/api/sync", {
          method: "POST",
          data: { version: 0, snapshot: snapshot() },
          token,
        })
      ).status,
      401,
    );
    assert.equal((await call("/api/admin", { token })).status, 403);
    const room = {
      work: "title:manga:delivery",
      scope: "chapter:1",
      title: "Cross-device room",
      body: "Posted from the paired device.",
    };
    const posted = await call("/api/discussions", {
      method: "POST",
      data: room,
      token,
    });
    assert.equal(posted.status, 201);
    const { id } = await posted.json();
    const readOnOtherDevice = await (
      await call(
        "/api/discussions?" +
          new URLSearchParams({ work: room.work, scope: room.scope }),
        { id: "bob" },
      )
    ).json();
    assert.equal(readOnOtherDevice.comments.length, 1);
    assert.equal(readOnOtherDevice.comments[0].mine, 0);
    assert.equal(readOnOtherDevice.comments[0].body, "Posted from the paired device.");
    assert.equal(
      (
        await call("/api/discussions/change", {
          method: "POST",
          data: { ...room, id, action: "edit", body: "Edited on the paired device." },
          token,
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await call("/api/discussions/change", {
          method: "POST",
          data: { ...room, scope: "chapter:2", id, action: "delete" },
          token,
        })
      ).status,
      403,
    );
    // An unknown token and an expired session are both refused.
    assert.equal(
      (
        await call("/api/discussions", {
          method: "POST",
          data: { ...room, body: "Unknown session." },
          token: "0".repeat(64),
        })
      ).status,
      401,
    );
    DB.raw
      .prepare(
        "UPDATE settings SET value=json_set(value,'$.expires',0) WHERE key GLOB 'forum-session:*'",
      )
      .run();
    const expired = await call("/api/discussions", {
      method: "POST",
      data: { ...room, body: "Expired session." },
      token,
    });
    assert.equal(expired.status, 401);
    assert.equal(
      (await expired.json()).error,
      "Your community session expired. Connect again.",
    );
  }));

test("owners can suspend members, enforce suspension and delete single replies", () =>
  withWorker(async ({ call }) => {
    const created = await call("/api/forum", {
      method: "POST",
      data: { title: "Moderation room", body: "A thread for member checks." },
      id: "owner",
    });
    assert.equal(created.status, 201);
    const { id } = await created.json();
    const first = await call(`/api/forum/${id}/replies`, {
      method: "POST",
      data: { body: "First reply to moderate." },
      id: "bob",
    });
    assert.equal(first.status, 201);
    const second = await call(`/api/forum/${id}/replies`, {
      method: "POST",
      data: { body: "Second reply to keep." },
      id: "bob",
    });
    assert.equal(second.status, 201);
    const dashboard = await (await call("/api/admin", { id: "owner" })).json();
    const bob = dashboard.members.find((m) => m.id === "bob");
    assert.ok(bob, "member list includes posters");
    assert.equal(bob.banned, 0);
    assert.equal(dashboard.replyList.length, 2);
    const replyId = dashboard.replyList[0].id;
    assert.equal(
      (
        await call("/api/admin/moderate", {
          method: "POST",
          data: { id: replyId, action: "delete-reply" },
          id: "owner",
        })
      ).status,
      200,
    );
    assert.equal(
      (await (await call(`/api/forum/${id}`)).json()).replies.length,
      1,
    );
    assert.equal(
      (
        await call("/api/admin/moderate", {
          method: "POST",
          data: { id: "owner", action: "ban" },
          id: "owner",
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await call("/api/admin/moderate", {
          method: "POST",
          data: { id: "bob", action: "ban", reason: "Spam" },
          id: "owner",
        })
      ).status,
      200,
    );
    const bannedSession = await call("/api/session", { id: "bob" });
    assert.equal((await bannedSession.json()).user.banned, true);
    const blocked = await call(`/api/forum/${id}/replies`, {
      method: "POST",
      data: { body: "This must be refused while suspended." },
      id: "bob",
    });
    assert.equal(blocked.status, 403);
    assert.match((await blocked.json()).error, /suspended/i);
    assert.equal((await call("/api/pair/code", { method: "POST", data: {}, id: "bob" })).status, 403);
    assert.equal((await call(`/api/forum/${id}`, { id: "bob" })).status, 200);
    const suspendedList = await (await call("/api/admin", { id: "owner" })).json();
    assert.equal(suspendedList.members.find((m) => m.id === "bob").banned, 1);
    assert.equal(
      (
        await call("/api/admin/moderate", {
          method: "POST",
          data: { id: "bob", action: "unban" },
          id: "owner",
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await call(`/api/forum/${id}/replies`, {
          method: "POST",
          data: { body: "Posting works again after restoration." },
          id: "bob",
        })
      ).status,
      201,
    );
  }));
