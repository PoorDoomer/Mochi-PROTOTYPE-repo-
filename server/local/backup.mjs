// Local backup export / verify / restore for data that is genuinely local:
// the server/local SQLite community database plus the portable user workspace
// snapshot contract (shared/workspace.ts, schemaVersion 2).
//
// Guarantees:
// - A single self-contained archive with per-section and payload SHA-256
//   checksums, SQLite integrity_check and per-table row counts.
// - Credentials and vault secrets are removed before the archive is written:
//   local_accounts (password verifiers, emails), local_sessions (session token
//   hashes), connections (encrypted provider credentials), rate_limits,
//   settings.ownerUserId, and the integration-key / owner-setup.txt files.
// - Verification refuses truncated, corrupted, extra-data or credential-bearing
//   archives; restore is idempotent and verifies the restored database.
// - Archives are private files (mode 0600). An optional passphrase wraps the
//   complete legacy archive in an authenticated AES-256-GCM envelope using a
//   random salt/nonce and scrypt key derivation. Legacy unencrypted archives
//   remain readable; passphrases are never stored or logged.

import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  scrypt,
} from "node:crypto";
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  stat,
  unlink,
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { promisify } from "node:util";
import { validateSnapshot } from "../../shared/workspace.ts";
import { portableSnapshot } from "../../shared/portable.ts";

const derive = promisify(scrypt);
export const BACKUP_MAGIC = Buffer.from("MOCHIBK1\n", "utf8");
export const BACKUP_FORMAT = "mochi-local-backup";
export const BACKUP_VERSION = 1;
export const ENCRYPTED_BACKUP_MAGIC = Buffer.from("MOCHIBKE1\n", "utf8");
export const ENCRYPTED_BACKUP_FORMAT = "mochi-local-backup-encrypted";
export const ENCRYPTED_BACKUP_VERSION = 1;
export const ENCRYPTED_BACKUP_CIPHER = "aes-256-gcm";
export const ENCRYPTED_BACKUP_KDF = Object.freeze({
  name: "scrypt",
  N: 32768,
  r: 8,
  p: 1,
});
const KDF_KEY_BYTES = 32;
const SALT_BYTES = 16;
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const ENCRYPTED_HEADER_LIMIT = 16 * 1024;
const MIN_PASSPHRASE_LENGTH = 8;
const MAX_PASSPHRASE_LENGTH = 1024;
export const DATABASE_FILE = "mochi.sqlite";
export const WORKSPACE_FILE = "workspace.json";
// Never exported: rows of these tables are deleted from the snapshot.
export const EXCLUDED_TABLES = [
  "local_accounts",
  "local_sessions",
  "local_identities",
  "connections",
  "rate_limits",
];
export const EXCLUDED_SETTINGS = ["ownerUserId"];
export const EXCLUDED_SETTING_PATTERNS = ["pair:*", "forum-session:*"];
export const EXCLUDED_FILES = ["integration-key", "owner-setup.txt"];
const HEADER_LIMIT = 1024 * 1024;
const TABLE_NAME = /^[a-z0-9_]+$/i;

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const quote = (name) => '"' + String(name).replace(/"/g, '""') + '"';

function checkedPassphrase(passphrase) {
  if (
    typeof passphrase !== "string" ||
    passphrase.length < MIN_PASSPHRASE_LENGTH ||
    passphrase.length > MAX_PASSPHRASE_LENGTH ||
    !passphrase.trim()
  )
    throw Error("Use a backup passphrase of 8-1024 non-blank characters.");
  return passphrase;
}

function deriveBackupKey(passphrase, salt) {
  const { N, r, p } = ENCRYPTED_BACKUP_KDF;
  return derive(Buffer.from(passphrase, "utf8"), salt, KDF_KEY_BYTES, {
    N,
    r,
    p,
    maxmem: 128 * N * r * 2,
  });
}

function decodeBase64Exact(value, length) {
  if (typeof value !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(value))
    return null;
  const buffer = Buffer.from(value, "base64");
  return buffer.length === length && buffer.toString("base64") === value
    ? buffer
    : null;
}

async function encryptArchive(archive, passphrase) {
  const salt = randomBytes(SALT_BYTES);
  const nonce = randomBytes(NONCE_BYTES);
  const key = await deriveBackupKey(passphrase, salt);
  const header = {
    format: ENCRYPTED_BACKUP_FORMAT,
    version: ENCRYPTED_BACKUP_VERSION,
    cipher: ENCRYPTED_BACKUP_CIPHER,
    kdf: { ...ENCRYPTED_BACKUP_KDF },
    salt: salt.toString("base64"),
    nonce: nonce.toString("base64"),
  };
  const headerBytes = Buffer.from(JSON.stringify(header), "utf8");
  if (headerBytes.length > ENCRYPTED_HEADER_LIMIT)
    throw Error("The encrypted backup header is too large.");
  const frame = Buffer.alloc(ENCRYPTED_BACKUP_MAGIC.length + 4);
  ENCRYPTED_BACKUP_MAGIC.copy(frame, 0);
  frame.writeUInt32BE(headerBytes.length, ENCRYPTED_BACKUP_MAGIC.length);
  const aad = Buffer.concat([frame, headerBytes]);
  const cipher = createCipheriv(ENCRYPTED_BACKUP_CIPHER, key, nonce);
  cipher.setAAD(aad);
  const ciphertext = Buffer.concat([cipher.update(archive), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    bytes: Buffer.concat([aad, ciphertext, tag]),
    header,
  };
}

function parseEncryptedEnvelope(bytes) {
  const frameEnd = ENCRYPTED_BACKUP_MAGIC.length + 4;
  if (bytes.length < frameEnd)
    throw Error("This is not a Mochi encrypted backup archive.");
  const headerLength = bytes.readUInt32BE(ENCRYPTED_BACKUP_MAGIC.length);
  if (headerLength <= 0 || headerLength > ENCRYPTED_HEADER_LIMIT)
    throw Error("The encrypted backup header length is invalid.");
  const headerEnd = frameEnd + headerLength;
  if (bytes.length < headerEnd + TAG_BYTES)
    throw Error("The encrypted backup archive is truncated.");
  let header;
  try {
    header = JSON.parse(
      bytes.subarray(frameEnd, headerEnd).toString("utf8"),
    );
  } catch {
    throw Error("The encrypted backup header is corrupt.");
  }
  const allowed = ["format", "version", "cipher", "kdf", "salt", "nonce"];
  if (
    !header ||
    typeof header !== "object" ||
    Array.isArray(header) ||
    Object.keys(header).some((key) => !allowed.includes(key)) ||
    header.format !== ENCRYPTED_BACKUP_FORMAT ||
    header.version !== ENCRYPTED_BACKUP_VERSION ||
    header.cipher !== ENCRYPTED_BACKUP_CIPHER ||
    !header.kdf ||
    typeof header.kdf !== "object" ||
    Array.isArray(header.kdf) ||
    Object.keys(header.kdf).some(
      (key) => !["name", "N", "r", "p"].includes(key),
    ) ||
    header.kdf.name !== ENCRYPTED_BACKUP_KDF.name ||
    header.kdf.N !== ENCRYPTED_BACKUP_KDF.N ||
    header.kdf.r !== ENCRYPTED_BACKUP_KDF.r ||
    header.kdf.p !== ENCRYPTED_BACKUP_KDF.p
  )
    throw Error("Unsupported or malformed encrypted backup archive.");
  const salt = decodeBase64Exact(header.salt, SALT_BYTES);
  const nonce = decodeBase64Exact(header.nonce, NONCE_BYTES);
  if (!salt || !nonce)
    throw Error("The encrypted backup header is invalid.");
  const body = bytes.subarray(headerEnd);
  if (body.length <= TAG_BYTES)
    throw Error("The encrypted backup archive is truncated.");
  return {
    header,
    frame: bytes.subarray(0, headerEnd),
    salt,
    nonce,
    ciphertext: body.subarray(0, body.length - TAG_BYTES),
    tag: body.subarray(body.length - TAG_BYTES),
  };
}

async function decryptArchive(bytes, passphrase) {
  const envelope = parseEncryptedEnvelope(bytes);
  if (typeof passphrase !== "string" || !passphrase)
    throw Error("This backup is encrypted. Provide its passphrase.");
  if (passphrase.length > MAX_PASSPHRASE_LENGTH)
    throw Error(
      "The backup passphrase is incorrect or the archive was tampered with.",
    );
  const key = await deriveBackupKey(passphrase, envelope.salt);
  try {
    const decipher = createDecipheriv(
      ENCRYPTED_BACKUP_CIPHER,
      key,
      envelope.nonce,
    );
    decipher.setAAD(envelope.frame);
    decipher.setAuthTag(envelope.tag);
    return Buffer.concat([
      decipher.update(envelope.ciphertext),
      decipher.final(),
    ]);
  } catch {
    throw Error(
      "The backup passphrase is incorrect or the archive was tampered with.",
    );
  }
}

function tablesOf(db) {
  return new Set(
    db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'",
      )
      .all()
      .map((row) => String(row.name)),
  );
}

function countRows(db, tables) {
  const counts = {};
  for (const table of [...tables].filter((name) => TABLE_NAME.test(name)).sort())
    counts[table] = Number(
      db.prepare("SELECT COUNT(*) AS c FROM " + quote(table)).get().c,
    );
  return counts;
}

function integrityOf(db) {
  const rows = db.prepare("PRAGMA integrity_check").all();
  return rows.map((row) => Object.values(row)[0]).join("; ");
}

// Derive a scrubbed, consistent snapshot of the live database.
async function snapshotDatabase(dataDir) {
  const source = path.join(dataDir, DATABASE_FILE);
  const info = await stat(source).catch(() => null);
  if (!info?.isFile())
    throw Error("No local database found at " + DATABASE_FILE + ".");
  const work = await mkdtemp(path.join(os.tmpdir(), "mochi-backup-"));
  try {
    const file = path.join(work, "snapshot.sqlite");
    const live = new DatabaseSync(source);
    try {
      live.exec("VACUUM INTO '" + file.replace(/'/g, "''") + "'");
    } finally {
      live.close();
    }
    const snap = new DatabaseSync(file);
    try {
      const tables = tablesOf(snap);
      const excluded = {};
      snap.exec("BEGIN IMMEDIATE");
      try {
        for (const table of EXCLUDED_TABLES) {
          if (!tables.has(table)) continue;
          excluded[table] = Number(
            snap.prepare("SELECT COUNT(*) AS c FROM " + quote(table)).get().c,
          );
          snap.prepare("DELETE FROM " + quote(table)).run();
        }
        if (tables.has("settings")) {
          const placeholders = EXCLUDED_SETTINGS.map(() => "?").join(",");
          const patterns = EXCLUDED_SETTING_PATTERNS.map(
            () => "key GLOB ?",
          ).join(" OR ");
          const result = snap
            .prepare(
              "DELETE FROM settings WHERE key IN (" +
                placeholders +
                ")" +
                (patterns ? " OR " + patterns : ""),
            )
            .run(...EXCLUDED_SETTINGS, ...EXCLUDED_SETTING_PATTERNS);
          excluded.settings = Number(result.changes || 0);
        }
        snap.exec("COMMIT");
      } catch (e) {
        snap.exec("ROLLBACK");
        throw e;
      }
      snap.exec("VACUUM");
      const integrity = integrityOf(snap);
      if (integrity !== "ok")
        throw Error("The database snapshot failed its integrity check.");
      const kept = [...tablesOf(snap)].filter(
        (name) => !EXCLUDED_TABLES.includes(name) && TABLE_NAME.test(name),
      );
      const counts = countRows(snap, kept);
      return { bytes: await readFile(file), integrity, tables: counts, excluded };
    } finally {
      snap.close();
    }
  } finally {
    await rm(work, { recursive: true, force: true }).catch(() => {});
  }
}

export async function exportBackup({
  dataDir,
  workspace = null,
  now = () => new Date(),
  passphrase,
} = {}) {
  if (typeof dataDir !== "string" || !dataDir)
    throw Error("A local data directory is required.");
  const encrypt = passphrase !== undefined && passphrase !== null;
  if (encrypt) checkedPassphrase(passphrase);
  const { bytes: sqliteBytes, integrity, tables, excluded } =
    await snapshotDatabase(dataDir);
  let workspaceSection = null;
  let workspaceBytes = null;
  if (workspace !== null && workspace !== undefined) {
    // Validate the contract, then apply the app's own privacy filter so
    // private/configured addon endpoints never enter the archive.
    const portable = portableSnapshot(validateSnapshot(workspace));
    workspaceBytes = Buffer.from(JSON.stringify(portable), "utf8");
    workspaceSection = {
      file: WORKSPACE_FILE,
      offset: sqliteBytes.length,
      bytes: workspaceBytes.length,
      sha256: sha256(workspaceBytes),
      schemaVersion: 2,
      counts: {
        entries: portable.entries.length,
        addons: portable.addons.length,
        annotations: portable.workspace.annotations.length,
        history: portable.workspace.history.length,
      },
    };
  }
  const payload = workspaceBytes
    ? Buffer.concat([sqliteBytes, workspaceBytes])
    : sqliteBytes;
  const header = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    createdAt: now().toISOString(),
    payload: { bytes: payload.length, sha256: sha256(payload) },
    database: {
      file: DATABASE_FILE,
      offset: 0,
      bytes: sqliteBytes.length,
      sha256: sha256(sqliteBytes),
      integrity,
      tables,
      excluded: {
        tables: EXCLUDED_TABLES,
        rows: excluded,
        settings: EXCLUDED_SETTINGS,
        files: EXCLUDED_FILES,
      },
    },
    workspace: workspaceSection,
  };
  const headerBytes = Buffer.from(JSON.stringify(header), "utf8");
  if (headerBytes.length > HEADER_LIMIT)
    throw Error("The backup header is too large.");
  const frame = Buffer.alloc(BACKUP_MAGIC.length + 4);
  BACKUP_MAGIC.copy(frame, 0);
  frame.writeUInt32BE(headerBytes.length, BACKUP_MAGIC.length);
  const archive = Buffer.concat([frame, headerBytes, payload]);
  if (!encrypt)
    return {
      bytes: new Uint8Array(archive),
      manifest: header,
      encrypted: false,
    };
  const encrypted = await encryptArchive(archive, passphrase);
  return {
    bytes: new Uint8Array(encrypted.bytes),
    manifest: header,
    encrypted: true,
    encryption: {
      format: encrypted.header.format,
      version: encrypted.header.version,
      cipher: encrypted.header.cipher,
      kdf: encrypted.header.kdf,
    },
  };
}

function parseArchive(input) {
  const bytes = Buffer.isBuffer(input) ? input : Buffer.from(input);
  if (
    bytes.length < BACKUP_MAGIC.length + 4 ||
    !bytes.subarray(0, BACKUP_MAGIC.length).equals(BACKUP_MAGIC)
  )
    throw Error("This is not a Mochi local backup archive.");
  const headerLength = bytes.readUInt32BE(BACKUP_MAGIC.length);
  if (headerLength <= 0 || headerLength > HEADER_LIMIT)
    throw Error("The backup header length is invalid.");
  const headerEnd = BACKUP_MAGIC.length + 4 + headerLength;
  if (bytes.length < headerEnd)
    throw Error("The backup archive is truncated.");
  let header;
  try {
    header = JSON.parse(
      bytes.subarray(BACKUP_MAGIC.length + 4, headerEnd).toString("utf8"),
    );
  } catch {
    throw Error("The backup header is corrupt.");
  }
  const allowed = [
    "format",
    "version",
    "createdAt",
    "payload",
    "database",
    "workspace",
  ];
  if (
    !header ||
    typeof header !== "object" ||
    header.format !== BACKUP_FORMAT ||
    header.version !== BACKUP_VERSION ||
    typeof header.createdAt !== "string" ||
    !Number.isFinite(Date.parse(header.createdAt)) ||
    Object.keys(header).some((key) => !allowed.includes(key)) ||
    !header.payload ||
    !header.database
  )
    throw Error("Unsupported or malformed backup archive.");
  const payload = bytes.subarray(headerEnd);
  if (
    !Number.isSafeInteger(header.payload.bytes) ||
    payload.length !== header.payload.bytes
  )
    throw Error("The backup archive is truncated or has extra data.");
  if (sha256(payload) !== header.payload.sha256)
    throw Error(
      "The backup checksum does not match. The archive is corrupt or was modified.",
    );
  const db = header.database;
  if (
    !db ||
    db.file !== DATABASE_FILE ||
    db.offset !== 0 ||
    !Number.isSafeInteger(db.bytes) ||
    db.bytes <= 0 ||
    db.bytes > payload.length ||
    typeof db.sha256 !== "string" ||
    !db.tables ||
    typeof db.tables !== "object" ||
    Array.isArray(db.tables)
  )
    throw Error("The backup database section is invalid.");
  const sqliteBytes = payload.subarray(0, db.bytes);
  if (sha256(sqliteBytes) !== db.sha256)
    throw Error("The backup database checksum does not match.");
  let workspaceBytes = null;
  if (header.workspace !== null && header.workspace !== undefined) {
    const section = header.workspace;
    if (
      !section ||
      typeof section !== "object" ||
      section.file !== WORKSPACE_FILE ||
      section.offset !== db.bytes ||
      !Number.isSafeInteger(section.bytes) ||
      section.bytes <= 0 ||
      section.offset + section.bytes !== payload.length ||
      typeof section.sha256 !== "string"
    )
      throw Error("The backup workspace section is invalid or partial.");
    workspaceBytes = payload.subarray(section.offset, section.offset + section.bytes);
    if (sha256(workspaceBytes) !== section.sha256)
      throw Error("The backup workspace checksum does not match.");
  } else if (db.bytes !== payload.length) {
    throw Error("The backup archive is truncated or has extra data.");
  }
  return { header, sqliteBytes, workspaceBytes };
}

async function inspectDatabase(sqliteBytes, header) {
  const work = await mkdtemp(path.join(os.tmpdir(), "mochi-verify-"));
  try {
    const file = path.join(work, "check.sqlite");
    await writeFile(file, sqliteBytes, { mode: 0o600 });
    const db = new DatabaseSync(file, { readOnly: true });
    try {
      const integrity = integrityOf(db);
      if (integrity !== "ok")
        throw Error("The backup database failed its integrity check: " + integrity);
      const tables = tablesOf(db);
      for (const table of EXCLUDED_TABLES)
        if (
          tables.has(table) &&
          Number(db.prepare("SELECT COUNT(*) AS c FROM " + quote(table)).get().c) >
            0
        )
          throw Error(
            "The backup contains excluded credential rows in " + table + ".",
          );
      if (
        tables.has("settings") &&
        db
          .prepare(
            "SELECT COUNT(*) AS c FROM settings WHERE key IN ('ownerUserId') OR key GLOB 'pair:*' OR key GLOB 'forum-session:*'",
          )
          .get().c > 0
      )
        throw Error("The backup contains excluded owner or session settings.");
      const expected = header.database.tables;
      const kept = [...tables].filter(
        (name) => !EXCLUDED_TABLES.includes(name) && TABLE_NAME.test(name),
      );
      const declared = Object.keys(expected).filter((name) =>
        TABLE_NAME.test(name),
      );
      if (
        kept.length !== declared.length ||
        kept.some((name) => !Object.hasOwn(expected, name))
      )
        throw Error("The backup table list does not match its manifest.");
      const counts = countRows(db, kept);
      for (const name of declared)
        if (counts[name] !== expected[name])
          throw Error(
            "The backup row count for " + name + " does not match its manifest.",
          );
      return counts;
    } finally {
      db.close();
    }
  } finally {
    await rm(work, { recursive: true, force: true }).catch(() => {});
  }
}

export async function verifyBackup(input, options = {}) {
  const bytes = Buffer.isBuffer(input) ? input : Buffer.from(input);
  const encrypted =
    bytes.length >= ENCRYPTED_BACKUP_MAGIC.length &&
    bytes
      .subarray(0, ENCRYPTED_BACKUP_MAGIC.length)
      .equals(ENCRYPTED_BACKUP_MAGIC);
  const archive = encrypted
    ? parseArchive(await decryptArchive(bytes, options?.passphrase))
    : parseArchive(bytes);
  const { header, sqliteBytes, workspaceBytes } = archive;
  const tables = await inspectDatabase(sqliteBytes, header);
  let workspace = null;
  if (workspaceBytes) {
    let parsed;
    try {
      parsed = JSON.parse(workspaceBytes.toString("utf8"));
    } catch {
      throw Error("The backup workspace snapshot is not valid JSON.");
    }
    try {
      workspace = portableSnapshot(validateSnapshot(parsed));
    } catch (e) {
      throw Error("Invalid workspace snapshot in backup: " + e.message);
    }
    expectWorkspaceCounts(header.workspace, workspace);
  }
  return {
    header,
    sqliteBytes,
    workspaceBytes,
    workspace,
    tables,
    verified: true,
    encrypted,
  };
}

function expectWorkspaceCounts(section, workspace) {
  const counts = {
    entries: workspace.entries.length,
    addons: workspace.addons.length,
    annotations: workspace.workspace.annotations.length,
    history: workspace.workspace.history.length,
  };
  if (
    !section ||
    !section.counts ||
    JSON.stringify(section.counts) !== JSON.stringify(counts)
  )
    throw Error("The backup workspace counts do not match its manifest.");
}

export async function restoreBackup({
  dataDir,
  bytes,
  now = () => new Date(),
  passphrase,
} = {}) {
  if (typeof dataDir !== "string" || !dataDir)
    throw Error("A local data directory is required.");
  const verified = await verifyBackup(bytes, { passphrase });
  await mkdir(dataDir, { recursive: true, mode: 0o700 });
  const target = path.join(dataDir, DATABASE_FILE);
  const temp = path.join(
    dataDir,
    "." + DATABASE_FILE + ".restore-" + randomBytes(6).toString("hex"),
  );
  await writeFile(temp, verified.sqliteBytes, { mode: 0o600 });
  const existing = await stat(target).catch(() => null);
  if (existing?.isFile())
    await copyFile(target, path.join(dataDir, DATABASE_FILE + ".before-restore"));
  // A stale WAL/SHM pair from the previous database must not be applied to
  // the restored file. Stop the server before restoring.
  for (const suffix of ["-wal", "-shm"])
    await unlink(target + suffix).catch(() => {});
  try {
    await rename(temp, target);
  } catch {
    await copyFile(temp, target);
    await unlink(temp).catch(() => {});
  }
  let workspacePath = null;
  if (verified.workspaceBytes) {
    workspacePath = path.join(dataDir, WORKSPACE_FILE);
    await writeFile(workspacePath, verified.workspaceBytes, { mode: 0o600 });
  }
  // Re-open the restored file: integrity and row counts must match.
  const db = new DatabaseSync(target, { readOnly: true });
  try {
    if (integrityOf(db) !== "ok")
      throw Error("The restored database failed its integrity check.");
    const tables = countRows(
      db,
      [...tablesOf(db)].filter(
        (name) => !EXCLUDED_TABLES.includes(name) && TABLE_NAME.test(name),
      ),
    );
    for (const [name, count] of Object.entries(verified.tables))
      if (tables[name] !== count)
        throw Error("The restored database does not match the backup manifest.");
  } finally {
    db.close();
  }
  return {
    restored: {
      database: target,
      workspace: workspacePath,
      tables: verified.tables,
      manifest: verified.header,
      encrypted: verified.encrypted,
      restoredAt: now().toISOString(),
      previousDatabase: existing?.isFile()
        ? path.join(dataDir, DATABASE_FILE + ".before-restore")
        : null,
    },
  };
}

// Convenience file helpers used by the CLI.
export async function writeBackupFile(filename, exported) {
  await writeFile(filename, exported.bytes, { mode: 0o600 });
  return { file: filename, bytes: exported.bytes.length, manifest: exported.manifest };
}

export async function readBackupFile(filename) {
  return readFile(filename);
}
