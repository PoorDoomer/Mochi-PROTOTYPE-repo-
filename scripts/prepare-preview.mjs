import { readFile, writeFile, mkdir } from "node:fs/promises";
const config = JSON.parse(await readFile("dist/server/wrangler.json", "utf8"));
config.main = process.cwd() + "/dist/server/index.js";
config.d1_databases[0].migrations_dir = process.cwd() + "/drizzle";
config.vars = {
  DEV_AUTH: "true",
  ADMIN_EMAIL: "owner@mochi.test",
  ADMIN_SETUP_TOKEN: "test-owner-token",
};
await mkdir(".sites-runtime", { recursive: true });
await writeFile(
  ".sites-runtime/wrangler.dev.json",
  JSON.stringify(config, null, 2),
);
