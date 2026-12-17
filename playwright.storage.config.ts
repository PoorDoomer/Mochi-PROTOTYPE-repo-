import { defineConfig } from "@playwright/test";
import experience from "./playwright.experience.config";
export default defineConfig({
  ...experience,
  testMatch: ["workspace.spec.ts", "media.spec.ts"],
  outputDir: "storage-results",
  webServer: {
    ...experience.webServer,
    command: "node scripts/dev-worker.mjs",
    url: "http://127.0.0.1:8792",
    env: { MOCHI_QA_PORT: "8792", MOCHI_QA_STORE: ".wrangler/storage-d1" },
  },
  use: { ...experience.use, baseURL: "http://127.0.0.1:8792" },
  projects: experience.projects?.filter((p) =>
    ["desktop", "webkit"].includes(p.name || ""),
  ),
  reporter: [
    ["list"],
    ["json", { outputFile: "audit-reports/storage-tests.json" }],
  ],
});
