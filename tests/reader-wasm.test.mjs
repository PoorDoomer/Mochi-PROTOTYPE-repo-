import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { analyzePageLuma, detectContentBounds } from "../src/core/reader/panel-detection.ts";
import { decodeColorPreviewToken } from "../src/core/reader/preview-token.ts";

const bytes = await readFile("src/core/reader/reader-kernel.wasm");
const module = await WebAssembly.compile(bytes);
const instance = await WebAssembly.instantiate(module, {});
const wasm = instance.exports;

test("Rust WASM kernel matches JS content bounds and packs color previews", () => {
  assert.ok(bytes.byteLength < 16 * 1024, "kernel stays tiny");
  assert.ok(wasm.memory && wasm.content_bounds && wasm.pack_color_preview);
  wasm.memory.grow(64);
  const width = 20;
  const height = 20;
  const luma = new Uint8Array(width * height).fill(255);
  for (let y = 4; y < 16; y++)
    for (let x = 3; x < 17; x++) luma[y * width + x] = 100;
  const mem = new Uint8Array(wasm.memory.buffer);
  mem.set(luma, 2_000_000);
  const out = 3_000_000;
  wasm.content_bounds(2_000_000, width, height, out);
  const [left, top, right, bottom] = new Uint32Array(
    wasm.memory.buffer,
    out,
    4,
  );
  assert.deepEqual([left, top, right, bottom], [3, 4, 16, 15]);
  const normalized = {
    x: left / width,
    y: top / height,
    width: (right - left + 1) / width,
    height: (bottom - top + 1) / height,
  };
  const js = detectContentBounds(luma, width, height);
  assert.ok(Math.abs(js.x - normalized.x) < 0.05);
  assert.ok(Math.abs(js.width - normalized.width) < 0.06);
  const analysis = analyzePageLuma(luma, width, height, "rtl", normalized);
  assert.ok(analysis.panels.length >= 1);

  // Pack a 7x8 RGB gradient into the 42-byte full-color token layout and
  // verify the client decoder agrees on channel levels.
  const rgb = new Uint8Array(168);
  for (let i = 0; i < 56; i++) {
    rgb[i * 3] = i % 2 ? 255 : 0;
    rgb[i * 3 + 1] = 170;
    rgb[i * 3 + 2] = 85;
  }
  mem.set(rgb, 2_000_000);
  wasm.pack_color_preview(2_000_000, 3_000_000);
  const packed = new Uint8Array(wasm.memory.buffer, 3_000_000, 42);
  const token = Buffer.from(packed).toString("base64url");
  assert.equal(token.length, 56);
  const decoded = decodeColorPreviewToken(token);
  assert.ok(decoded);
  for (let i = 0; i < 56; i++) {
    assert.equal(decoded.values[i * 3], rgb[i * 3]);
    assert.ok(Math.abs(decoded.values[i * 3 + 1] - 170) <= 1);
    assert.ok(Math.abs(decoded.values[i * 3 + 2] - 85) <= 1);
  }
  // Gutter rows helper finds uniform rows.
  const stripWidth = 8;
  const stripHeight = 20;
  const strip = new Uint8Array(stripWidth * stripHeight).fill(255);
  for (let x = 0; x < stripWidth; x++) strip[10 * stripWidth + x] = 0;
  mem.set(strip, 2_200_000);
  const count = wasm.gutter_rows(2_200_000, stripWidth, stripHeight, 235, 3_200_000, 32);
  const rows = Array.from(
    new Uint32Array(wasm.memory.buffer, 3_200_000, count),
  );
  assert.ok(rows.includes(10) === false);
  assert.ok(rows.includes(0) && rows.includes(19));
});
