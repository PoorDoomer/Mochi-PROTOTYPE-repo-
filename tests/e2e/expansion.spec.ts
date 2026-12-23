import { test, expect } from "@playwright/test";
import { zipSync, strToU8 } from "fflate";
test("bundled sources, developer tools, guides and Swagger are usable", async ({
  page,
  request,
}) => {
  await page.goto("/sources");
  for (const name of [
    "Mochi Open Cinema",
    "Cinemeta",
    "Torrentio",
    "OpenSubtitles v3",
    "WatchHub",
  ])
    await expect(
      page.getByRole("switch", { name: "Enable " + name, exact: true }),
    ).toHaveAttribute("aria-checked", "true");
  await page
    .getByRole("button", { name: "Uninstall WatchHub", exact: true })
    .click();
  await page.reload();
  await expect(
    page.getByRole("switch", { name: "Enable WatchHub", exact: true }),
  ).toHaveCount(0);
  await page.goto("/guide");
  await page.getByLabel("Search user guide").fill("offline");
  await expect(page.locator("details").first()).toHaveAttribute("open", "");
  await page.goto("/developers");
  await page.getByLabel("Addon name", { exact: true }).fill("A test world");
  await expect(page.getByLabel("Generated addon manifest")).toContainText(
    '"name": "A test world"',
  );
  const spec = await request.get("/api/openapi.json");
  expect((await spec.json()).openapi).toBe("3.1.0");
  await page.goto("/api-docs");
  await expect(page.locator(".swagger-ui .info .title")).toContainText(
    "Mochi API",
  );
  for (const path of [
    "/guide",
    "/developers",
    "/local-auth",
    "/uncharted-path",
  ]) {
    await page.goto(path);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 2,
      ),
      path,
    ).toBe(true);
  }
});
test("Mochi player controls, preferences, seeking and keyboard playback work", async ({
  page,
}) => {
  await page.goto("/library");
  await page
    .getByLabel("Import media files")
    .setInputFiles("tests/fixtures/little-video.mp4");
  await page
    .getByRole("button", { name: "Open little-video", exact: true })
    .click();
  await page.getByRole("button", { name: "Watch / find streams" }).click();
  await expect(page.getByLabel("Video position")).toBeVisible();
  await page
    .getByRole("button", { name: "Player settings", exact: true })
    .click();
  await page.getByLabel("Playback speed").selectOption("1.5");
  expect(
    await page
      .locator("video")
      .evaluate((v: HTMLVideoElement) => v.playbackRate),
  ).toBe(1.5);
  await page.getByRole("button", { name: "Mute video", exact: true }).click();
  expect(
    await page.locator("video").evaluate((v: HTMLVideoElement) => v.muted),
  ).toBe(true);
  await page.getByLabel("Mochi video player", { exact: true }).focus();
  await page.keyboard.press("k");
  await expect(
    page.getByRole("button", { name: "Pause video", exact: true }),
  ).toBeVisible();
  await page.keyboard.press("k");
  await page
    .getByRole("button", { name: "Player settings", exact: true })
    .click();
  await page.getByLabel("Video player", { exact: true }).selectOption("native");
  await expect(page.locator("video")).toHaveAttribute("controls", "");
  await page.getByLabel("Video player", { exact: true }).selectOption("vlc");
  await page.getByRole("button", { name: "Open vlc", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Mochi Desktop");
});
test("EPUB scripts and remote images cannot execute or leak to the host", async ({
  page,
}) => {
  const attack = `<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>Safe chapter</title></head><body><h1>Safe chapter</h1><script>parent.localStorage.setItem('mochi.pwned','1')</script><img src="https://attacker.example/leak" onerror="parent.localStorage.setItem('mochi.pwned','1')"/><iframe src="javascript:alert(1)"/><a href="javascript:alert(1)">Suspicious link</a></body></html>`;
  const zip = zipSync({
    mimetype: strToU8("application/epub+zip"),
    "META-INF/container.xml": strToU8(
      '<container><rootfiles><rootfile full-path="book.opf"/></rootfiles></container>',
    ),
    "book.opf": strToU8(
      '<package><manifest><item id="chapter" href="chapter.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="chapter"/></spine></package>',
    ),
    "chapter.xhtml": strToU8(attack),
  });
  let leaked = false;
  await page.route("https://attacker.example/**", (route) => {
    leaked = true;
    return route.abort();
  });
  await page.goto("/library");
  await page.getByLabel("Import media files").setInputFiles({
    name: "untrusted.epub",
    mimeType: "application/epub+zip",
    buffer: Buffer.from(zip),
  });
  await page
    .getByRole("button", { name: "Open untrusted", exact: true })
    .click();
  await page.getByRole("button", { name: "Read now", exact: true }).click();
  await expect(
    page
      .frameLocator(".epub-reader iframe")
      .getByRole("heading", { name: "Safe chapter" }),
  ).toBeVisible();
  expect(
    await page.evaluate(() => localStorage.getItem("mochi.pwned")),
  ).toBeNull();
  expect(leaked).toBe(false);
  await expect(
    page.frameLocator(".epub-reader iframe").locator("html"),
  ).toHaveAttribute("lang", "en");
  await expect(
    page.frameLocator(".epub-reader iframe").locator("main"),
  ).toBeVisible();
  await expect(
    page.frameLocator(".epub-reader iframe").locator("title"),
  ).toHaveJSProperty("textContent", "Safe chapter");
  await expect(page.locator(".epub-reader iframe")).toHaveAttribute(
    "sandbox",
    "allow-same-origin",
  );
});
