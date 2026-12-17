import { defineConfig } from "@playwright/test";
import base from "./playwright.player.config";
export default defineConfig({
  ...base,
  testMatch: ["media-service.spec.ts"],
  outputDir: "media-results",
  webServer: {
    ...base.webServer,
    command: "node scripts/dev-media-worker.mjs",
    url: "http://127.0.0.1:8795",
    env: {
      MOCHI_QA_PORT: "8795",
      MOCHI_QA_STORE: ".wrangler/media-d1",
      MOCHI_QA_OFFLINE: "1",
    },
  },
  use: { ...base.use, baseURL: "http://127.0.0.1:8795" },
  projects: [
    { name: "desktop", use: { viewport: { width: 1440, height: 1000 } } },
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
