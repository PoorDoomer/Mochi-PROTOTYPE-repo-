import { defineConfig } from "@playwright/test";
import base from "./playwright.config";
export default defineConfig({
  ...base,
  testIgnore: [],
  testMatch: ["torrentio.spec.ts", "player.spec.ts"],
  outputDir: "player-results",
  webServer: {
    ...base.webServer,
    command: "node scripts/dev-worker.mjs",
    url: "http://127.0.0.1:8794",
    env: {
      MOCHI_QA_PORT: "8794",
      MOCHI_QA_STORE: ".wrangler/player-d1",
      MOCHI_QA_OFFLINE: "1",
    },
  },
  use: {
    ...base.use,
    baseURL: "http://127.0.0.1:8794",
    serviceWorkers: "block",
  },
  projects: [
    { name: "desktop", use: { viewport: { width: 1440, height: 1000 } } },
    {
      name: "mobile",
      use: {
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
      },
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
    {
      name: "firefox",
      use: { browserName: "firefox", viewport: { width: 1440, height: 1000 } },
    },
  ],
});
