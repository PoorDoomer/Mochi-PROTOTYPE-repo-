import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  BACKUP_MAGIC,
  ENCRYPTED_BACKUP_MAGIC,
  EXCLUDED_TABLES,
  exportBackup,
  restoreBackup,
  verifyBackup,
} from "../server/local/backup.mjs";
import { openDatabase } from "../server/local/sqlite.mjs";
import { startLocal } from "../server/local/index.mjs";

const migrations = path.resolve("drizzle");
const secretMarkers = [
  "HASH_MARKER_8f3a",
  "SALT_MARKER_91bc",
  "EMAIL_MARKER_owner@example.com",
  "IDENTITY_EMAIL_MARKER_identity@example.com",
  "SESSION_MARKER_d2e4",
  "PAIR_SESSION_MARKER_77ab",
  "FORUM_SESSION_MARKER_88cd",
  "VAULT_MARKER_ciphertext",
];
const workspaceMarker = "WORKSPACE_PAYLOAD_MARKER_77";

function snapshotFixture() {
  return {
    schemaVersion: 2,
    entries: [],
    preferences: {
      theme: "sakura",
      density: "comfortable",
      layout: "grid",
      reducedMotion: false,
      hero: true,
      mascot: true,
      fontSize: 16,
      accent: "",
      roundness: 22,
      player: "mochi",
      cardSize: "medium",
      comicSpreads: false,
      homeOrder: ["continue", "picks", "community", "sources"],
      hiddenHome: [],
      mascotStyle: "cat",
      readingFont: "serif",
      readingSize: 19,
      readingLineHeight: 1.9,
      readingWidth: 780,
      videoVolume: 1,
      videoSpeed: 1,
      subtitleOffset: 0,
      videoQuality: "auto",
    },
    addons: [
      {
        id: "cinemeta",
        name: "Cinemeta",
        version: "1",
        endpoint: "https://v3-cinemeta.strem.io/manifest.json",
        enabled: true,
        types: ["movie"],
        resources: ["catalog"],
        catalogs: [],
      },
      {
        id: "private",
        name: "Private addon",
        version: "1",
        endpoint:
          "https://private.example.com/secret-token-123/manifest.json",
        enabled: true,
        types: ["movie"],
        resources: ["catalog"],
        catalogs: [],
      },
    ],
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
    exportedAt: "2026-12-17T00:00:00.000Z",
  };
}

async function seed(dataDir) {
  const database = openDatabase(path.join(dataDir, "mochi.sqlite"), migrations);
  const raw = database.raw;
  raw.exec(
    "CREATE TABLE IF NOT EXISTS local_accounts(id TEXT PRIMARY KEY,name TEXT NOT NULL,email TEXT UNIQUE NOT NULL,salt TEXT NOT NULL,password TEXT NOT NULL,admin INTEGER NOT NULL DEFAULT 0);" +
      "CREATE TABLE IF NOT EXISTS local_sessions(token TEXT PRIMARY KEY,user_id TEXT NOT NULL,expires INTEGER NOT NULL);" +
      "CREATE TABLE IF NOT EXISTS local_identities(subject TEXT PRIMARY KEY,user_id TEXT NOT NULL,email TEXT NOT NULL,name TEXT NOT NULL,updated_at INTEGER NOT NULL);",
  );
  raw
    .prepare("INSERT INTO threads(id,media_id,media_title,title,body,author_id,author,category,spoiler,locked,created_at,channel,scope) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)")
    .run(
      "t1",
      "isbn:9781234567890",
      "A Shared Book",
      "First restored discussion",
      "Content that must survive a restore.",
      "u1",
      "Local owner",
      "General",
      0,
      0,
      "2026-12-17T10:00:00.000Z",
      "thread",
      "",
    );
  raw
    .prepare("INSERT INTO replies(id,thread_id,author_id,author,body,spoiler,created_at) VALUES(?,?,?,?,?,?,?)")
    .run("r1", "t1", "u1", "Local owner", "A reply", 0, "2026-12-17T10:01:00.000Z");
  raw
    .prepare("INSERT INTO profiles(id,name,created_at) VALUES(?,?,?)")
    .run("u1", "Local owner", "2026-12-17T09:00:00.000Z");
  raw
    .prepare("INSERT INTO settings(key,value) VALUES(?,?)")
    .run("forumEnabled", "false");
  raw
    .prepare("INSERT INTO settings(key,value) VALUES(?,?)")
    .run("ownerUserId", "u1");
  raw
    .prepare("INSERT INTO settings(key,value) VALUES(?,?)")
    .run("pair:test", "PAIR_SESSION_MARKER_77ab");
  raw
    .prepare("INSERT INTO settings(key,value) VALUES(?,?)")
    .run("forum-session:test", "FORUM_SESSION_MARKER_88cd");
  raw
    .prepare("INSERT INTO local_accounts VALUES(?,?,?,?,?,?)")
    .run("u1", "Local owner", "EMAIL_MARKER_owner@example.com", "SALT_MARKER_91bc", "HASH_MARKER_8f3a", 1);
  raw
    .prepare("INSERT INTO local_sessions VALUES(?,?,?)")
    .run("SESSION_MARKER_d2e4", "u1", Date.now() + 100000);
  raw
    .prepare("INSERT INTO local_identities VALUES(?,?,?,?,?)")
    .run(
      "subject-marker",
      "u1",
      "IDENTITY_EMAIL_MARKER_identity@example.com",
      "Linked identity",
      Date.now(),
    );
  raw
    .prepare("INSERT INTO connections(id,user_id,provider,payload) VALUES(?,?,?,?)")
    .run("u1:opds", "u1", "opds", "VAULT_MARKER_ciphertext");
  raw
    .prepare("INSERT INTO workspaces(user_id,version,payload,updated_at) VALUES(?,?,?,?)")
    .run(
      "u1",
      2,
      JSON.stringify({ note: workspaceMarker }),
      "2026-12-17T10:02:00.000Z",
    );
  raw.prepare("INSERT INTO rate_limits(id,key,created_at) VALUES(?,?,?)").run("rl1", "forum:u1", "2026-12-17T10:00:00.000Z");
  database.close();
}

function rewriteHeader(bytes, mutate) {
  const length = bytes.readUInt32BE(BACKUP_MAGIC.length);
  const header = JSON.parse(
    bytes
      .subarray(BACKUP_MAGIC.length + 4, BACKUP_MAGIC.length + 4 + length)
      .toString("utf8"),
  );
  mutate(header);
  const headerBytes = Buffer.from(JSON.stringify(header), "utf8");
  const frame = Buffer.alloc(BACKUP_MAGIC.length + 4);
  bytes.copy(frame, 0, 0, BACKUP_MAGIC.length);
  frame.writeUInt32BE(headerBytes.length, BACKUP_MAGIC.length);
  return Buffer.concat([
    frame,
    headerBytes,
    bytes.subarray(BACKUP_MAGIC.length + 4 + length),
  ]);
}

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

test("local backup exports scrubbed SQLite and workspace data, verifies and restores idempotently", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "mochi-backup-main-"));
  const sourceDir = path.join(root, "source");
  const restoredDir = path.join(root, "restored");
  await mkdir(sourceDir, { recursive: true });
  try {
    await seed(sourceDir);
    const exported = await exportBackup({
      dataDir: sourceDir,
      workspace: snapshotFixture(),
      now: () => new Date("2026-12-17T12:00:00.000Z"),
    });
    const manifest = exported.manifest;
    assert.equal(manifest.format, "mochi-local-backup");
    assert.equal(manifest.version, 1);
    assert.equal(manifest.database.tables.threads, 1);
    assert.equal(manifest.database.tables.replies, 1);
    assert.equal(manifest.database.tables.profiles, 1);
    assert.equal(manifest.database.tables.workspaces, 1);
    assert.equal(manifest.database.tables.settings, 1);
    for (const table of EXCLUDED_TABLES) {
      assert.equal(
        Object.hasOwn(manifest.database.tables, table),
        false,
        table + " must not be listed",
      );
      assert.equal(manifest.database.excluded.rows[table], 1, table);
    }
    assert.equal(manifest.database.excluded.rows.settings, 3);
    assert.equal(manifest.database.excluded.files.includes("integration-key"), true);
    assert.equal(manifest.database.integrity, "ok");
    assert.equal(manifest.workspace.counts.addons, 1);
    const text = Buffer.from(exported.bytes).toString("utf8");
    for (const marker of [...secretMarkers, "secret-token-123"])
      assert.ok(!text.includes(marker), "archive leaked " + marker);
    // Private workspace metadata survives (it is user content, not a secret).
    assert.ok(text.includes(workspaceMarker));

    const verified = await verifyBackup(exported.bytes);
    assert.equal(verified.verified, true);
    assert.equal(verified.tables.threads, 1);
    assert.equal(verified.workspace.addons.length, 1);
    assert.equal(
      verified.workspace.addons[0].endpoint,
      "https://v3-cinemeta.strem.io/manifest.json",
    );

    const first = await restoreBackup({ dataDir: restoredDir, bytes: exported.bytes });
    assert.deepEqual(first.restored.tables, verified.tables);
    assert.equal(first.restored.previousDatabase, null);
    const db = new DatabaseSync(path.join(restoredDir, "mochi.sqlite"), {
      readOnly: true,
    });
    try {
      assert.equal(db.prepare("SELECT COUNT(*) AS c FROM threads").get().c, 1);
      assert.equal(
        db.prepare("SELECT title FROM threads WHERE id='t1'").get().title,
        "First restored discussion",
      );
      for (const table of EXCLUDED_TABLES)
        assert.equal(
          db.prepare('SELECT COUNT(*) AS c FROM "' + table + '"').get().c,
          0,
          table + " rows must not be restored",
        );
      assert.equal(
        db.prepare("SELECT COUNT(*) AS c FROM settings WHERE key='ownerUserId'").get().c,
        0,
      );
      assert.equal(
        db
          .prepare(
            "SELECT COUNT(*) AS c FROM settings WHERE key GLOB 'pair:*' OR key GLOB 'forum-session:*'",
          )
          .get().c,
        0,
      );
      assert.equal(
        db.prepare("SELECT value FROM settings WHERE key='forumEnabled'").get().value,
        "false",
      );
      assert.equal(
        db.prepare("SELECT COUNT(*) AS c FROM workspaces").get().c,
        1,
      );
      assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
    } finally {
      db.close();
    }
    const restoredWorkspace = JSON.parse(
      await readFile(path.join(restoredDir, "workspace.json"), "utf8"),
    );
    assert.equal(restoredWorkspace.entries.length, 0);
    assert.equal(restoredWorkspace.addons.length, 1);
    assert.ok(
      !JSON.stringify(restoredWorkspace).includes("secret-token-123"),
    );

    // Restoring the same archive again is idempotent.
    const second = await restoreBackup({ dataDir: restoredDir, bytes: exported.bytes });
    assert.deepEqual(second.restored.tables, verified.tables);
    assert.ok(second.restored.previousDatabase);
    const again = new DatabaseSync(path.join(restoredDir, "mochi.sqlite"), {
      readOnly: true,
    });
    try {
      assert.equal(again.prepare("SELECT COUNT(*) AS c FROM threads").get().c, 1);
      assert.equal(again.prepare("SELECT COUNT(*) AS c FROM replies").get().c, 1);
    } finally {
      again.close();
    }

    // The restored local runtime starts and serves the restored community.
    let app;
    try {
      app = await startLocal({ dataDir: restoredDir, guardDns: false });
      assert.ok(app.setupCode, "accounts are excluded, so owner setup restarts");
      const forum = await (await fetch(app.url + "/api/forum")).json();
      assert.equal(forum.threads.length, 1);
      assert.equal(forum.threads[0].title, "First restored discussion");
    } finally {
      await app?.close();
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("encrypted backup round-trips, rejects wrong passphrase/tampering and keeps legacy archives readable", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "mochi-backup-enc-"));
  const sourceDir = path.join(root, "source");
  const restoredDir = path.join(root, "restored");
  const legacyDir = path.join(root, "legacy");
  await mkdir(sourceDir, { recursive: true });
  try {
    await seed(sourceDir);
    const passphrase = "mochi backup passphrase 2026";
    const now = () => new Date("2026-12-17T12:00:00.000Z");
    const legacy = await exportBackup({
      dataDir: sourceDir,
      workspace: snapshotFixture(),
      now,
    });
    const encrypted = await exportBackup({
      dataDir: sourceDir,
      workspace: snapshotFixture(),
      now,
      passphrase,
    });
    assert.equal(legacy.encrypted, false);
    assert.ok(
      Buffer.from(legacy.bytes)
        .subarray(0, BACKUP_MAGIC.length)
        .equals(BACKUP_MAGIC),
    );
    assert.equal(encrypted.encrypted, true);
    assert.equal(
      encrypted.encryption.format,
      "mochi-local-backup-encrypted",
    );
    assert.equal(encrypted.encryption.cipher, "aes-256-gcm");
    assert.equal(encrypted.encryption.kdf.name, "scrypt");
    assert.equal(encrypted.encryption.kdf.N, 32768);
    assert.equal(encrypted.encryption.kdf.r, 8);
    assert.equal(encrypted.encryption.kdf.p, 1);
    const encryptedBytes = Buffer.from(encrypted.bytes);
    assert.ok(
      encryptedBytes
        .subarray(0, ENCRYPTED_BACKUP_MAGIC.length)
        .equals(ENCRYPTED_BACKUP_MAGIC),
    );
    const encryptedText = encryptedBytes.toString("utf8");
    assert.ok(!encryptedText.includes(passphrase));
    assert.ok(!encryptedText.includes(workspaceMarker));
    assert.ok(!encryptedText.includes("MOCHIBK1"));
    for (const marker of secretMarkers)
      assert.ok(!encryptedText.includes(marker), "encrypted archive leaked " + marker);

    const plainVerified = await verifyBackup(legacy.bytes);
    assert.equal(plainVerified.encrypted, false);
    await assert.rejects(
      () => verifyBackup(encrypted.bytes),
      /encrypted|passphrase/i,
    );
    await assert.rejects(
      () =>
        verifyBackup(encrypted.bytes, {
          passphrase: "definitely wrong passphrase",
        }),
      /passphrase|tampered/i,
    );
    const encryptedVerified = await verifyBackup(encrypted.bytes, {
      passphrase,
    });
    assert.equal(encryptedVerified.encrypted, true);
    assert.deepEqual(encryptedVerified.tables, plainVerified.tables);
    assert.deepEqual(encryptedVerified.header, plainVerified.header);
    assert.equal(
      sha256(encryptedVerified.sqliteBytes),
      sha256(plainVerified.sqliteBytes),
    );
    assert.equal(
      sha256(encryptedVerified.workspaceBytes),
      sha256(plainVerified.workspaceBytes),
    );

    // Tampering with the ciphertext/tag or the KDF header must fail auth.
    const tamperedTag = Buffer.from(encryptedBytes);
    tamperedTag[tamperedTag.length - 1] ^= 0xff;
    await assert.rejects(
      () => verifyBackup(tamperedTag, { passphrase }),
      /passphrase|tampered/i,
    );
    const length = encryptedBytes.readUInt32BE(ENCRYPTED_BACKUP_MAGIC.length);
    const headerStart = ENCRYPTED_BACKUP_MAGIC.length + 4;
    const header = JSON.parse(
      encryptedBytes
        .subarray(headerStart, headerStart + length)
        .toString("utf8"),
    );
    const salt = Buffer.from(header.salt, "base64");
    salt[0] ^= 0xff;
    header.salt = salt.toString("base64");
    const headerBytes = Buffer.from(JSON.stringify(header), "utf8");
    const frame = Buffer.alloc(ENCRYPTED_BACKUP_MAGIC.length + 4);
    ENCRYPTED_BACKUP_MAGIC.copy(frame, 0);
    frame.writeUInt32BE(headerBytes.length, ENCRYPTED_BACKUP_MAGIC.length);
    const tamperedHeader = Buffer.concat([
      frame,
      headerBytes,
      encryptedBytes.subarray(headerStart + length),
    ]);
    await assert.rejects(
      () => verifyBackup(tamperedHeader, { passphrase }),
      /passphrase|tampered/i,
    );
    await assert.rejects(
      () =>
        verifyBackup(encryptedBytes.subarray(0, encryptedBytes.length - 10), {
          passphrase,
        }),
      /truncated|passphrase|tampered/i,
    );
    await assert.rejects(
      () =>
        verifyBackup(Buffer.concat([encryptedBytes, Buffer.from("extra")]), {
          passphrase,
        }),
      /truncated|extra|passphrase|tampered/i,
    );

    // Restoring the encrypted archive yields the same verified snapshot.
    const first = await restoreBackup({
      dataDir: restoredDir,
      bytes: encrypted.bytes,
      passphrase,
    });
    assert.equal(first.restored.encrypted, true);
    assert.deepEqual(first.restored.tables, plainVerified.tables);
    assert.equal(first.restored.previousDatabase, null);
    const restoredWorkspace = JSON.parse(
      await readFile(path.join(restoredDir, "workspace.json"), "utf8"),
    );
    assert.equal(restoredWorkspace.addons.length, 1);
    const db = new DatabaseSync(path.join(restoredDir, "mochi.sqlite"), {
      readOnly: true,
    });
    try {
      assert.equal(
        db.prepare("SELECT title FROM threads WHERE id='t1'").get().title,
        "First restored discussion",
      );
      assert.ok(
        db
          .prepare("SELECT payload FROM workspaces WHERE user_id='u1'")
          .get()
          .payload.includes(workspaceMarker),
      );
      assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
    } finally {
      db.close();
    }
    const before = await readFile(path.join(restoredDir, "mochi.sqlite"));
    await assert.rejects(
      () =>
        restoreBackup({
          dataDir: restoredDir,
          bytes: encrypted.bytes,
          passphrase: "definitely wrong passphrase",
        }),
      /passphrase|tampered/i,
    );
    const after = await readFile(path.join(restoredDir, "mochi.sqlite"));
    assert.equal(sha256(before), sha256(after));

    // Legacy unencrypted archives still restore without a passphrase.
    const legacyRestored = await restoreBackup({
      dataDir: legacyDir,
      bytes: legacy.bytes,
    });
    assert.equal(legacyRestored.restored.encrypted, false);
    assert.deepEqual(legacyRestored.restored.tables, plainVerified.tables);

    await assert.rejects(
      () => exportBackup({ dataDir: sourceDir, passphrase: "" }),
      /passphrase/i,
    );
    await assert.rejects(
      () => exportBackup({ dataDir: sourceDir, passphrase: "short" }),
      /passphrase/i,
    );
    await assert.rejects(
      () => exportBackup({ dataDir: sourceDir, passphrase: "        " }),
      /passphrase/i,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("verification refuses corrupt, truncated, tampered, credential-bearing or partial archives", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "mochi-backup-bad-"));
  const sourceDir = path.join(root, "source");
  const targetDir = path.join(root, "target");
  await mkdir(sourceDir, { recursive: true });
  try {
    await seed(sourceDir);
    const exported = await exportBackup({ dataDir: sourceDir });
    const bytes = Buffer.from(exported.bytes);
    await assert.rejects(() => verifyBackup(Buffer.from("not a backup")), /not a Mochi/);
    await assert.rejects(
      () => verifyBackup(bytes.subarray(0, bytes.length - 20)),
      /truncated|checksum/,
    );
    await assert.rejects(
      () => verifyBackup(Buffer.concat([bytes, Buffer.from("extra")])),
      /truncated|extra data/,
    );
    const flipped = Buffer.from(bytes);
    flipped[flipped.length - 100] ^= 0xff;
    await assert.rejects(() => verifyBackup(flipped), /checksum/);
    const badCount = rewriteHeader(Buffer.from(bytes), (header) => {
      header.database.tables.threads = 99;
    });
    await assert.rejects(() => verifyBackup(badCount), /row count/);
    const badTable = rewriteHeader(Buffer.from(bytes), (header) => {
      header.database.tables.secret_archive = 0;
    });
    await assert.rejects(() => verifyBackup(badTable), /table list/);
    const extraKey = rewriteHeader(Buffer.from(bytes), (header) => {
      header.extra = true;
    });
    await assert.rejects(() => verifyBackup(extraKey), /malformed|Unsupported/);

    // Smuggle a credential row into the SQLite payload and re-sign the archive:
    // verification must still refuse it.
    const length = bytes.readUInt32BE(BACKUP_MAGIC.length);
    const header = JSON.parse(
      bytes
        .subarray(BACKUP_MAGIC.length + 4, BACKUP_MAGIC.length + 4 + length)
        .toString("utf8"),
    );
    const payload = bytes.subarray(BACKUP_MAGIC.length + 4 + length);
    const sqlite = payload.subarray(0, header.database.bytes);
    const tempDb = path.join(root, "smuggled.sqlite");
    await writeFile(tempDb, sqlite);
    const db = new DatabaseSync(tempDb);
    db.prepare("INSERT INTO local_accounts VALUES(?,?,?,?,?,?)").run(
      "sneaky",
      "Sneaky",
      "sneaky@example.com",
      "salt",
      "hash",
      1,
    );
    db.close();
    const smuggled = await readFile(tempDb);
    header.database.bytes = smuggled.length;
    header.database.sha256 = sha256(smuggled);
    header.database.tables.local_accounts = 1;
    header.payload.bytes = smuggled.length;
    header.payload.sha256 = sha256(smuggled);
    const smuggledHeader = Buffer.from(JSON.stringify(header), "utf8");
    const frame = Buffer.alloc(BACKUP_MAGIC.length + 4);
    BACKUP_MAGIC.copy(frame, 0);
    frame.writeUInt32BE(smuggledHeader.length, BACKUP_MAGIC.length);
    const smuggleArchive = Buffer.concat([frame, smuggledHeader, smuggled]);
    await assert.rejects(() => verifyBackup(smuggleArchive), /credential/);

    // A refused restore leaves the live database untouched.
    await restoreBackup({ dataDir: targetDir, bytes });
    const before = await readFile(path.join(targetDir, "mochi.sqlite"));
    await assert.rejects(
      () => restoreBackup({ dataDir: targetDir, bytes: flipped }),
      /checksum/,
    );
    const after = await readFile(path.join(targetDir, "mochi.sqlite"));
    assert.equal(sha256(before), sha256(after));
    assert.ok((await stat(path.join(targetDir, "mochi.sqlite"))).isFile());
    // Archives are written with private permissions by the file helper.
    const { writeBackupFile } = await import("../server/local/backup.mjs");
    const out = path.join(root, "out.mochi-backup");
    await writeBackupFile(out, exported);
    const info = await stat(out);
    if (process.platform !== "win32") assert.equal(info.mode & 0o777, 0o600);
    assert.equal((await readFile(out)).length, bytes.length);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("export refuses a missing database and a malformed workspace snapshot", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "mochi-backup-err-"));
  try {
    await assert.rejects(
      () => exportBackup({ dataDir: path.join(root, "empty") }),
      /No local database/,
    );
    const sourceDir = path.join(root, "source");
    await mkdir(sourceDir, { recursive: true });
    await seed(sourceDir);
    await assert.rejects(
      () => exportBackup({ dataDir: sourceDir, workspace: { schemaVersion: 1 } }),
      /Unsupported or oversized|not a Mochi backup/,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
