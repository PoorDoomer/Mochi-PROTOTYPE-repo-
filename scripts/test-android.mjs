import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
const adb =
  process.env.MOCHI_ANDROID_ADB ||
  path.join(process.env.ANDROID_HOME || "", "platform-tools/adb");
const serial = process.env.MOCHI_ANDROID_SERIAL || "emulator-5554";
const run = (...args) =>
  execFileSync(adb, ["-s", serial, ...args], {
    encoding: "utf8",
    timeout: 30000,
  });
run("shell", "am", "start", "-n", "org.mochi.mobile/.MainActivity");
let pid = "";
for (let attempt = 0; attempt < 30 && !pid; attempt++) {
  try {
    pid = run("shell", "pidof", "org.mochi.mobile").trim().split(" ")[0];
  } catch {}
  if (!pid) await delay(1000);
}
assert.ok(
  pid,
  "Mochi must be installed and running on the selected test device.",
);
run("forward", "tcp:9223", "localabstract:webview_devtools_remote_" + pid);
for (let attempt = 0; attempt < 60; attempt++) {
  try {
    const r = await fetch("http://127.0.0.1:9223/json/list");
    if (r.ok && (await r.json()).length) break;
  } catch {}
  await delay(1000);
}
const browser = await chromium.connectOverCDP("http://127.0.0.1:9223", {
  timeout: 60000,
  noDefaults: true,
  isWebView: true,
});
try {
  const context = browser.contexts()[0],
    page = context.pages()[0];
  assert.ok(page, "Mochi WebView must be ready.");
  console.log("Android WebView connected.");
  // Only for managed QA proxies with a development CA, never enabled by the app.
  if (process.env.MOCHI_TEST_IGNORE_CERTS === "1") {
    const cdp = await context.newCDPSession(page);
    await cdp.send("Security.setIgnoreCertificateErrors", { ignore: true });
  }
  page.setDefaultTimeout(60000);
  await page.goto("https://localhost/library");
  console.log("Local app library opened.");
  const title = "Native reading check " + Date.now();
  await page.getByLabel("Import media files").evaluate((input, name) => {
    const data = new DataTransfer();
    data.items.add(
      new File(["A little cat finds a library. ".repeat(600)], name + ".txt", {
        type: "text/plain",
      }),
    );
    input.files = data.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }, title);
  await page
    .getByRole("button", { name: "Open " + title, exact: true })
    .click();
  await page.getByRole("button", { name: "Read now", exact: true }).click();
  await page.locator(".text-reader").waitFor();
  assert.match(await page.locator(".text-reader").innerText(), /A little cat/);
  assert.equal(await page.getByRole("dialog").count(), 0);
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page
    .getByRole("button", { name: "Back to library", exact: true })
    .click();
  await page.goto(
    "https://localhost/manga/title/mangadex/58be6aa6-06cb-4ca5-bd20-f1392ce451fb",
  );
  await page.locator(".chapter-row").first().click();
  for (const n of [1, 2]) {
    const img = page.getByAltText("Manga page " + n, { exact: true });
    await img.waitFor();
    await page.waitForFunction((n) => {
      const im = document.querySelector('img[alt="Manga page ' + n + '"]');
      return im && im.naturalWidth > 100;
    }, n);
    await img.evaluate((im) => im.decode());
    if (n === 1)
      await page
        .getByRole("button", { name: "Next page", exact: true })
        .click();
  }
  await page.reload();
  await page.getByAltText("Manga page 2", { exact: true }).waitFor();
  assert.equal(await page.getByRole("dialog").count(), 0);
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 2,
    ),
  );
  const pluginState = () =>
    page.evaluate(async () => {
      const plugins = window.Capacitor?.Plugins;
      const plugin = plugins?.MochiImmersive;
      if (!plugin?.getState) return null;
      try {
        return await plugin.getState();
      } catch {
        return null;
      }
    });
  const stateAtReader = await pluginState();
  if (stateAtReader) {
    assert.equal(stateAtReader.keepScreenOn, true);
    assert.equal(stateAtReader.immersive, false);
  }
  const pageSrc = (await page.getByAltText("Manga page 2", { exact: true }).getAttribute("src")) || "";
  const requestedWidth = Number(
    new URL(pageSrc, "https://localhost").searchParams.get("w") || 0,
  );
  if (requestedWidth) {
    const expectedWidth = Math.floor(
      await page.evaluate(() => innerWidth * Math.min(devicePixelRatio || 1, 4)),
    );
    assert.ok(
      requestedWidth >= expectedWidth - 32,
      `expected high-DPI image width near ${expectedWidth}, got ${requestedWidth}`,
    );
  }
  await page.getByRole("button", { name: "Fullscreen reader", exact: true }).click();
  await page.locator(".manga-reader.chrome-hidden").waitFor();
  const fullscreenState = await pluginState();
  if (fullscreenState) {
    assert.equal(fullscreenState.immersive, true);
    assert.equal(fullscreenState.barsVisible, false);
    assert.equal(fullscreenState.keepScreenOn, true);
  }
  await mkdir("test-results", { recursive: true });
  await page.screenshot({ path: "test-results/android-native-fullscreen.png" });
  // Hardware Back exits native fullscreen first and keeps the reader open.
  run("shell", "input", "keyevent", "KEYCODE_BACK");
  await page.waitForFunction(
    () => !document.querySelector(".manga-reader")?.classList.contains("chrome-hidden"),
  );
  await page.waitForFunction(() => location.pathname.startsWith("/read/manga/"));
  const afterBackState = await pluginState();
  if (afterBackState) {
    assert.equal(afterBackState.immersive, false);
    assert.equal(afterBackState.barsVisible, true);
  }
  // Hardware Back closes reader settings before leaving the reader.
  await page.getByRole("button", { name: "Reader settings", exact: true }).click();
  await page.getByRole("dialog", { name: "Reader settings panel" }).waitFor();
  run("shell", "input", "keyevent", "KEYCODE_BACK");
  await page.getByRole("dialog", { name: "Reader settings panel" }).waitFor({ state: "detached" });
  assert.match(new URL(page.url()).pathname, /^\/read\/manga\//);
  // Rotation keeps the reader layout bounded.
  run("shell", "settings", "put", "system", "accelerometer_rotation", "0");
  run("shell", "settings", "put", "system", "user_rotation", "1");
  await delay(1500);
  const landscape = await page.evaluate(() => ({
    width: innerWidth,
    height: innerHeight,
    overflow: document.documentElement.scrollWidth > innerWidth + 2,
  }));
  assert.ok(landscape.width > landscape.height, "reader rotates to landscape");
  assert.equal(landscape.overflow, false);
  await page.screenshot({ path: "test-results/android-native-reader-landscape.png" });
  run("shell", "settings", "put", "system", "user_rotation", "0");
  await delay(1200);
  // Back from the reader returns to the chapter origin and restores bars/wake state.
  run("shell", "input", "keyevent", "KEYCODE_BACK");
  await page.waitForFunction(() => location.pathname.startsWith("/manga/title/"));
  const leftReaderState = await pluginState();
  if (leftReaderState) {
    assert.equal(leftReaderState.immersive, false);
    assert.equal(leftReaderState.barsVisible, true);
    assert.equal(leftReaderState.keepScreenOn, false);
  }
  await mkdir("test-results", { recursive: true });
  await page.screenshot({ path: "test-results/android-native-reader.png" });
  // Hardware Back follows in-app history instead of closing the activity.
  await page.goto("https://localhost/");
  await page.getByRole("button", { name: "Open navigation" }).click();
  await page.getByRole("button", { name: "Sources & addons" }).click();
  await page.waitForFunction(() => location.pathname === "/sources");
  await page.getByRole("button", { name: "Open navigation" }).click();
  await page.getByRole("button", { name: "My library" }).click();
  await page.waitForFunction(() => location.pathname === "/library");
  run("shell", "input", "keyevent", "KEYCODE_BACK");
  await page.waitForFunction(() => location.pathname === "/sources");
  assert.match(
    run("shell", "dumpsys", "activity", "activities"),
    /topResumedActivity=.*org\.mochi\.mobile\/\.MainActivity/,
  );
  run("shell", "input", "keyevent", "KEYCODE_BACK");
  await page.waitForFunction(() => location.pathname === "/");
  assert.match(
    run("shell", "dumpsys", "activity", "activities"),
    /topResumedActivity=.*org\.mochi\.mobile\/\.MainActivity/,
  );
  console.log(
    "PASS: Android WebView startup, IndexedDB text import/read, full-page routes, real MangaDex chapter images, page turns, hardware Back history and reload/resume.",
  );
} finally {
  await browser.close();
  run("forward", "--remove", "tcp:9223");
}
