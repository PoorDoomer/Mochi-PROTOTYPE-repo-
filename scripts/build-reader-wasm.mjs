import { spawnSync } from "node:child_process";
import { statSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const source = path.join(root, "native/reader-kernel/src/lib.rs");
const output = path.join(root, "src/core/reader/reader-kernel.wasm");
const result = spawnSync(
  "rustc",
  [
    "--target",
    "wasm32-unknown-unknown",
    "-C",
    "opt-level=z",
    "-C",
    "lto=true",
    "-C",
    "panic=abort",
    "-C",
    "strip=symbols",
    "-C",
    "target-feature=+simd128",
    "-C",
    "link-arg=--no-entry",
    "-C",
    "link-arg=--export-memory",
    "--crate-type=cdylib",
    "-o",
    output,
    source,
  ],
  { cwd: root, stdio: "inherit" },
);
if (result.status !== 0) process.exit(result.status || 1);
console.log("Reader WASM kernel:", statSync(output).size, "bytes");
