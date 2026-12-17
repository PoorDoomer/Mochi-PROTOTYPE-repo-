import { defineConfig } from "@playwright/test";
import base from "./playwright.config";
export default defineConfig({
  ...base,
  outputDir: "experience-results",
  webServer: {
    ...base.webServer,
    command: "node scripts/dev-worker.mjs",
    url: "http://127.0.0.1:8789",
    env: { MOCHI_QA_PORT: "8789", MOCHI_QA_STORE: ".wrangler/experience-d1" },
  },
  use: { ...base.use, baseURL: "http://127.0.0.1:8789" },
  testMatch: ["experience.spec.ts", "product.spec.ts"],
  reporter: [
    ["list"],
    ["json", { outputFile: "audit-reports/experience-tests.json" }],
  ],
  projects: [
    {
      name: "narrow-mobile",
      use: {
        browserName: "chromium",
        viewport: { width: 320, height: 780 },
        isMobile: true,
        hasTouch: true,
      },
    },
    {
      name: "mobile",
      use: {
        browserName: "chromium",
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
      },
    },
    {
      name: "tablet",
      use: {
        browserName: "chromium",
        viewport: { width: 768, height: 1024 },
        hasTouch: true,
      },
    },
    {
      name: "desktop",
      use: { browserName: "chromium", viewport: { width: 1440, height: 1000 } },
    },
    {
      name: "large-desktop",
      use: { browserName: "chromium", viewport: { width: 1920, height: 1080 } },
    },
    {
      name: "firefox",
      use: { browserName: "firefox", viewport: { width: 1440, height: 1000 } },
    },
    {
      name: "webkit",
      use: {
        browserName: "webkit",
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
      },
    },
  ],
});
