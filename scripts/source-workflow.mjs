// Portable fallback for this environment, where Sites plugin filesystem helpers are unavailable.
// Credentials enter only through hidden stdin and Git's in-memory HTTP-header environment.
import { spawn, spawnSync } from "node:child_process";
import { mkdir, writeFile, rm } from "node:fs/promises";
import path from "node:path";
if (process.stdin.isTTY) spawnSync("stty", ["-echo"], { stdio: "inherit" });
console.log("Ready for Site workflow JSON on stdin (input is hidden).");
let input = "";
for await (const chunk of process.stdin) {
  input += chunk;
  if (input.includes("\n")) break;
}
const { credential, archivePath } = JSON.parse(input);
if (!credential?.token || !archivePath)
  throw new Error("Credential and archive path required.");
const env = { ...process.env, GIT_TERMINAL_PROMPT: "0" };
if (credential.auth_mode !== "http_extra_header")
  throw new Error("Unsupported source credential mode.");
const configCount = Number(env.GIT_CONFIG_COUNT || 0);
env.GIT_CONFIG_COUNT = String(configCount + 1);
env["GIT_CONFIG_KEY_" + configCount] = "http.extraHeader";
env["GIT_CONFIG_VALUE_" + configCount] =
  "Authorization: Bearer " + credential.token;
async function run(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    child.stdout.on("data", (d) => (output += d));
    child.stderr.on("data", (d) => (output += d));
    child.on("exit", (code) =>
      code === 0
        ? resolve(output)
        : reject(new Error(command + " failed: " + output)),
    );
  });
}
await run("git", ["init", "-b", credential.branch]);
await run("git", ["config", "user.name", "Mochi App Builder"]);
await run("git", ["config", "user.email", "builder@mochi.local"]);
await run("git", ["config", "core.autocrlf", "false"]);
try {
  await run("git", ["remote", "add", "origin", credential.remote_url]);
} catch {
  await run("git", ["remote", "set-url", "origin", credential.remote_url]);
}
await run("git", ["add", "."]);
try {
  await run("git", [
    "commit",
    "-m",
    "Preserve media journeys, harden reader recovery and unify interaction patterns",
  ]);
} catch (e) {
  if (!e.message.includes("nothing to commit")) throw e;
}
try {
  await run("git", ["fetch", "origin", credential.branch]);
  try {
    await run("git", ["merge-base", "--is-ancestor", "FETCH_HEAD", "HEAD"]);
  } catch {
    throw Error(
      "The source branch changed. Reopen the latest source and rebuild before publishing.",
    );
  }
} catch (e) {
  if (
    !e.message.includes("couldn't find remote ref") &&
    !e.message.includes("Remote branch")
  )
    throw e;
}
await run("git", ["push", "-u", "origin", credential.branch]);
const commit = (await run("git", ["rev-parse", "HEAD"])).trim();
await run("tar", [
  "-czf",
  archivePath,
  ".openai/hosting.json",
  "dist/server",
  "drizzle",
]);
console.log(
  JSON.stringify({
    project_id: JSON.parse(
      await (
        await import("node:fs/promises")
      ).readFile(".openai/hosting.json", "utf8"),
    ).project_id,
    commit_sha: commit,
    archive: archivePath,
  }),
);
