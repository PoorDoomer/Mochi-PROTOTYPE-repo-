import type { Page } from "@playwright/test";

/** Advertise the native capability for renderer-only playback fixtures. */
export async function mockDesktopCapability(page: Page) {
  await page.addInitScript(() => {
    window.mochiDesktop ??= {
      platform: "win32",
      async streamTorrent() {
        throw Error("This fixture has no torrent source.");
      },
      async stopTorrent() {},
      async openTorrent() {},
      async playExternal() {
        return { ok: false };
      },
    };
  });
}
