import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, access, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { createRequire } from "node:module";
import { createPackage, extractFile } from "@electron/asar";

test("Electron packs files and temp cleanup treats metacharacters literally", async () => {
  const root = await mkdtemp(join(tmpdir(), "mochi-test-"));
  try {
    const dir = join(root, "package"),
      dest = join(root, "app.asar");
    await mkdir(dir);
    await writeFile(join(dir, "index.js"), "hello");
    await createPackage(dir, dest);
    assert.equal(extractFile(dest, "index.js").toString(), "hello");
    const require = createRequire(import.meta.url);
    const cleanup = createRequire(require.resolve("temp"))("rimraf");
    const opts = { maxBusyTries: 2 };
    await promisify(cleanup)(join(root, "[p]ackage"), opts);
    await access(dir);
    cleanup.sync(dir, opts);
    await assert.rejects(access(dir), { code: "ENOENT" });
    assert.equal(typeof require("app-builder-lib").build, "function");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
