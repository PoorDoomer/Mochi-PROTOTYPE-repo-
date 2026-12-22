#!/usr/bin/env node
// Local backup CLI: export, verify and restore the local Mochi data.
// Usage:
//   node scripts/backup-local.mjs export [--data-dir .mochi] --out <file> [--workspace <snapshot.json>]
//       [--passphrase-file <file> | --passphrase <text> | MOCHI_BACKUP_PASSPHRASE=...]
//   node scripts/backup-local.mjs verify <file> [--passphrase-file <file> | --passphrase <text> | MOCHI_BACKUP_PASSPHRASE=...]
//   node scripts/backup-local.mjs restore <file> [--data-dir .mochi] [--passphrase-file <file> | --passphrase <text> | MOCHI_BACKUP_PASSPHRASE=...]
// Archives are private files (mode 0600): they contain community posts and
// workspace metadata, never credentials or vault secrets. Pass --passphrase,
// --passphrase-file or set MOCHI_BACKUP_PASSPHRASE to wrap the archive in
// authenticated AES-256-GCM encryption; the passphrase is never logged or
// stored. Unencrypted archives remain readable. See docs/deployment.md for the
// restore drill.
import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  exportBackup,
  restoreBackup,
  verifyBackup,
  writeBackupFile,
} from "../server/local/backup.mjs";

function options(args) {
  const flags = {};
  const rest = [];
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (arg.startsWith("--")) {
      const value = args[index + 1];
      if (value === undefined || value.startsWith("--"))
        throw Error("Missing value for " + arg + ".");
      flags[arg.slice(2)] = value;
      index++;
    } else rest.push(arg);
  }
  return { flags, rest };
}

async function resolvePassphrase(flags) {
  if (flags["passphrase-file"] !== undefined) {
    const value = await readFile(path.resolve(flags["passphrase-file"]), "utf8");
    const passphrase = value.replace(/\r?\n$/, "");
    if (!passphrase) throw Error("The passphrase file is empty.");
    return passphrase;
  }
  if (flags.passphrase !== undefined) return flags.passphrase;
  const env = process.env.MOCHI_BACKUP_PASSPHRASE;
  return env && env.length ? env : undefined;
}

const [command, ...args] = process.argv.slice(2);
const { flags, rest } = options(args);
const dataDir = path.resolve(flags["data-dir"] || process.env.MOCHI_DATA_DIR || ".mochi");
try {
  if (command === "export") {
    const out = flags.out || flags.o;
    if (!out) throw Error("Pass --out <file> for the archive.");
    const workspace = flags.workspace
      ? JSON.parse(await readFile(path.resolve(flags.workspace), "utf8"))
      : null;
    const passphrase = await resolvePassphrase(flags);
    const exported = await exportBackup({ dataDir, workspace, passphrase });
    const written = await writeBackupFile(path.resolve(out), exported);
    console.log(
      JSON.stringify({
        status: "exported",
        file: written.file,
        bytes: written.bytes,
        encrypted: !!exported.encrypted,
        encryption: exported.encryption || null,
        tables: written.manifest.database.tables,
        excluded: written.manifest.database.excluded,
        workspace: written.manifest.workspace?.counts || null,
        private: exported.encrypted
          ? "Encrypted archive: keep the passphrase separate from the archive."
          : "Keep this archive private; it is unencrypted.",
      }),
    );
  } else if (command === "verify") {
    const file = rest[0];
    if (!file) throw Error("Pass the archive to verify.");
    const bytes = await readFile(path.resolve(file));
    const passphrase = await resolvePassphrase(flags);
    const verified = await verifyBackup(bytes, { passphrase });
    console.log(
      JSON.stringify({
        status: "verified",
        encrypted: verified.encrypted,
        tables: verified.tables,
        createdAt: verified.header.createdAt,
        workspace: verified.workspace ? verified.header.workspace.counts : null,
      }),
    );
  } else if (command === "restore") {
    const file = rest[0];
    if (!file) throw Error("Pass the archive to restore.");
    const bytes = await readFile(path.resolve(file));
    const passphrase = await resolvePassphrase(flags);
    const result = await restoreBackup({ dataDir, bytes, passphrase });
    console.log(
      JSON.stringify({
        status: "restored",
        encrypted: result.restored.encrypted,
        database: result.restored.database,
        workspace: result.restored.workspace,
        tables: result.restored.tables,
        previousDatabase: result.restored.previousDatabase,
      }),
    );
  } else {
    throw Error("Use: export | verify | restore");
  }
} catch (e) {
  console.error(JSON.stringify({ status: "failed", error: e.message }));
  process.exitCode = 1;
}
