import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

// Use the same runner on Windows, macOS and Linux without a shell/env dependency.
const child = spawn(
  process.execPath,
  [
    fileURLToPath(
      new URL("../node_modules/@playwright/test/cli.js", import.meta.url),
    ),
    "test",
    "--grep-invert",
    "@live",
    ...process.argv.slice(2),
  ],
  { stdio: "inherit", env: { ...process.env, MOCHI_QA_OFFLINE: "1" } },
);
child.on("error", (error) => {
  console.error(error.message);
  process.exitCode = 1;
});
child.on("exit", (code) => {
  process.exitCode = code ?? 1;
});
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => child.kill(signal));
