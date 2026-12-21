import { test } from "node:test";
import assert from "node:assert/strict";
import { strToU8, zipSync } from "fflate";
import {
  openZipBlob,
  StreamingZipArchive,
} from "../src/core/reader/streaming-zip.ts";
import { opfsAvailable, opfsSave } from "../src/core/reader/opfs-store.ts";

test("streaming ZIP opens from the central directory and decompresses entries on demand", async () => {
  const big = new Uint8Array(256 * 1024);
  for (let i = 0; i < big.length; i++) big[i] = (i * 31) & 255;
  const archive = zipSync({
    "pages/01.png": [strToU8("png-one"), { level: 6 }],
    "pages/02.jpg": [big, { level: 6 }],
    "stored.txt": [strToU8("plain stored text"), { level: 0 }],
    "meta/info.txt": strToU8("hello streaming zip"),
  });
  const blob = new Blob([archive], { type: "application/zip" });
  // Prove opening and reading never request an entire-archive ArrayBuffer.
  blob.arrayBuffer = () => {
    throw new Error("full archive must not be read");
  };
  const zip = await openZipBlob(blob);
  assert.ok(zip instanceof StreamingZipArchive);
  assert.equal(zip.size, archive.byteLength);
  assert.deepEqual(zip.names(), [
    "pages/01.png",
    "pages/02.jpg",
    "stored.txt",
    "meta/info.txt",
  ]);
  assert.equal(zip.has("pages/01.png"), true);
  assert.equal(zip.has("missing.png"), false);
  assert.equal(zip.info("stored.txt").compression, 0);
  assert.equal(zip.info("meta/info.txt").compression, 8);
  assert.equal(await zip.text("meta/info.txt"), "hello streaming zip");
  assert.equal(await zip.text("stored.txt"), "plain stored text");
  const bytes = await zip.read("pages/02.jpg");
  assert.equal(bytes.byteLength, big.byteLength);
  assert.deepEqual(bytes, big);
  const png = await zip.blobFor("pages/01.png");
  assert.equal(png.type, "image/png");
  assert.equal(await png.text(), "png-one");
  // Repeated reads are single-flight/cached and return the same data.
  assert.deepEqual(await zip.read("pages/01.png"), strToU8("png-one"));
  await assert.rejects(() => zip.read("missing.png"), /Missing archive entry/);
});

test("streaming ZIP rejects traversal, corrupt tails and oversized limits", async () => {
  const evil = zipSync({ "../outside.txt": strToU8("no") });
  await assert.rejects(
    () => openZipBlob(new Blob([evil])),
    /unsafe file path/,
  );
  await assert.rejects(
    () => openZipBlob(new Blob([strToU8("tiny")])),
    /empty or corrupt/,
  );
  const valid = zipSync({ "ok.txt": strToU8("ok") });
  const truncated = new Blob([valid.slice(0, Math.floor(valid.length / 2))]);
  await assert.rejects(() => openZipBlob(truncated));
  // Only 42 bytes of EOCD noise: central directory signature must fail.
  const corrupt = new Blob([
    new Uint8Array(64).fill(0x41),
  ]);
  await assert.rejects(() => openZipBlob(corrupt), /missing its central directory/);
  // A single entry declaring >64 MB is rejected before allocation.
  const oversized = zipSync({ "huge.bin": new Uint8Array(65 * 1024 * 1024) });
  await assert.rejects(() => openZipBlob(new Blob([oversized])), /64 MB/);
});

test("OPFS store degrades cleanly when unavailable (Node tests)", async () => {
  assert.equal(opfsAvailable(), false);
  assert.equal(
    await opfsSave([{ id: "a", blob: new Blob(["x"]) }]),
    false,
  );
});
