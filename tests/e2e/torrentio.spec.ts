import { test, expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
// These protocol fixtures must intercept requests before the app's PWA worker.
test.use({ serviceWorkers: "block" });

const torrentio = "https://torrentio.strem.fun/manifest.json";
const hash = "0123456789abcdef0123456789abcdef01234567";
const browserOrigin = "https://mochi-browser-player.poordoomer.chatgpt.site";

async function browserEmbedFixture(page: Page) {
  await page.route(browserOrigin + "/**", async (route) => {
    const file =
      new URL(route.request().url()).pathname.slice(1) || "index.html";
    if (!["index.html", "player.js", "player.css"].includes(file))
      return route.abort();
    await route.fulfill({
      body: await readFile("integrations/webtor-player/" + file),
      contentType: file.endsWith(".js")
        ? "application/javascript"
        : file.endsWith(".css")
          ? "text/css"
          : "text/html",
    });
  });
  await page.route(
    "https://cdn.jsdelivr.net/npm/@webtor/embed-sdk-js@0.2.19/dist/index.min.js",
    (route) =>
      route.fulfill({
        path: "tests/fixtures/webtor-sdk-0.2.19.js",
        contentType: "application/javascript",
        headers: { "access-control-allow-origin": "*" },
      }),
  );
  await page.route("https://webtor.io/show?**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><title>Deterministic Webtor protocol fixture</title><button>Play selected file</button><div id="stage"></div><script>
      const id=new URLSearchParams(location.search).get('id');
      addEventListener('message',e=>{if(e.data.id!==id||e.data.name!=='init')return;window.received=e.data.data;
        parent.postMessage({id,name:'inject',data:'window.__providerVerificationRan=true;'},'*');
        parent.postMessage({id,name:'inited'},'*');});
      parent.postMessage({id,name:'init'},'*');
      document.querySelector('button').onclick=()=>{parent.postMessage({id,name:'play_clicked'},'*');
        const v=document.createElement('video');v.controls=true;v.muted=true;v.autoplay=true;v.playsInline=true;
        v.src='https://media.mochi.test/open-film.mp4';document.getElementById('stage').append(v);
        v.ontimeupdate=()=>parent.postMessage({id,name:'current time',data:v.currentTime},'*');};
    </script>`,
    }),
  );
  await page.route("https://media.mochi.test/open-film.mp4", (route) =>
    route.fulfill({
      path: "tests/fixtures/little-video.mp4",
      contentType: "video/mp4",
    }),
  );
}

async function movie(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem(
      "mochi.library",
      JSON.stringify([
        {
          media: {
            id: "imdb:tt1254207",
            sourceId: "tt1254207",
            sourceType: "movie",
            title: "Big Buck Bunny",
            kind: "movie",
            creator: "Blender Foundation",
            cover: "",
            year: 2008,
            description: "Open film test fixture",
            tags: [],
            source: "Cinemeta",
            total: 1,
            unit: "episodes",
          },
          progress: 0,
          shelf: "Planned",
          favorite: false,
          addedAt: new Date().toISOString(),
        },
      ]),
    );
  });
  await page.goto("/library");
  await page
    .getByRole("button", { name: "Open Big Buck Bunny", exact: true })
    .click();
  await page.getByRole("button", { name: "Watch / find streams" }).click();
}

test("Torrentio is bundled; returning users keep settings and removals", async ({
  page,
}) => {
  await page.addInitScript(() => {
    if (localStorage.getItem("qa.returning")) return;
    localStorage.setItem("qa.returning", "1");
    localStorage.setItem("mochi.bundled.v2", "1");
    localStorage.setItem(
      "mochi.addons",
      JSON.stringify([
        {
          id: "org.stremio.watchhub",
          name: "WatchHub",
          resources: ["stream"],
          types: ["movie", "series"],
          catalogs: [],
          endpoint: "https://watchhub.strem.io/manifest.json",
          version: "1.15.0",
          enabled: false,
        },
      ]),
    );
  });
  await page.goto("/sources");
  const enabled = page.getByRole("switch", {
    name: "Enable Torrentio",
    exact: true,
  });
  await expect(enabled).toHaveAttribute("aria-checked", "true");
  await expect(
    page.getByRole("switch", { name: "Enable WatchHub", exact: true }),
  ).toHaveAttribute("aria-checked", "false");
  await expect(
    page.getByRole("switch", { name: "Enable Cinemeta", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Configure Torrentio", exact: true }),
  ).toBeVisible();
  await enabled.click();
  await page.reload();
  await expect(enabled).toHaveAttribute("aria-checked", "false");
  await page
    .getByRole("button", { name: "Uninstall Torrentio", exact: true })
    .click();
  await page.reload();
  await expect(enabled).toHaveCount(0);
});

test("native player handoff preserves the selected file and saves its returned checkpoint", async ({
  page,
}) => {
  await page.addInitScript(() => {
    (window as any).nativeCalls = [];
    (window as any).mochiDesktop = {
      platform: "native-fixture",
      streamTorrent: async () => ({
        base: "http://127.0.0.1:9999",
        token: "fixture-capability",
        files: [
          { index: 0, name: "sample.mp4", size: 100 },
          { index: 3, name: "episode.mkv", size: 200 },
        ],
      }),
      playTorrent: async (options: unknown) => {
        (window as any).nativeCalls.push(options);
        return { seconds: 12, duration: 30 };
      },
      stopTorrent: async () => {},
      openTorrent: async () => {},
    };
  });
  await page.route("**/api/addons/resource", (route) => {
    const p = route.request().postDataJSON();
    return route.fulfill({
      json: {
        streams:
          p.endpoint === torrentio && p.resource === "stream"
            ? [{ name: "Native handoff fixture", infoHash: hash, fileIdx: 3 }]
            : [],
      },
    });
  });
  await movie(page);
  await page
    .getByRole("button", { name: "Stream in Mochi", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Continue in native player" }),
  ).toBeVisible();
  expect(await page.evaluate(() => (window as any).nativeCalls[0].index)).toBe(
    3,
  );
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem("mochi.library")!)[0].position
            ?.seconds,
      ),
    )
    .toBe(12);
  await page.getByRole("button", { name: "Continue in native player" }).click();
  expect(await page.evaluate(() => (window as any).nativeCalls[1].resume)).toBe(
    12,
  );
  await page.getByRole("button", { name: "Stop torrent", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Continue in native player" }),
  ).toHaveCount(0);
});

test("Torrentio direct HTTPS streams play inside the browser", async ({
  page,
}) => {
  const requests: { endpoint: string; id: string; type: string }[] = [];
  await page.route("**/api/addons/resource", (route) => {
    const p = route.request().postDataJSON();
    if (p.resource === "stream") requests.push(p);
    return route.fulfill({
      json:
        p.resource === "stream"
          ? {
              streams:
                p.endpoint === torrentio
                  ? [
                      {
                        name: "Torrentio HTTPS fixture",
                        url: "https://media.mochi.test/open-film.mp4",
                      },
                    ]
                  : [],
            }
          : { subtitles: [] },
    });
  });
  await page.route("https://media.mochi.test/open-film.mp4", (route) =>
    route.fulfill({
      path: "tests/fixtures/little-video.mp4",
      contentType: "video/mp4",
    }),
  );
  await movie(page);
  await expect(page.locator(".stream")).toContainText(
    "Torrentio HTTPS fixture",
  );
  expect(requests.filter((r) => r.endpoint === torrentio)).toEqual([
    expect.objectContaining({ id: "tt1254207", type: "movie" }),
  ]);
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect
    .poll(() =>
      page.locator("video").evaluate((v: HTMLVideoElement) => v.readyState),
    )
    .toBeGreaterThanOrEqual(2);
});

test("Torrentio torrent choices explain browser playback and offer configuration", async ({
  page,
}) => {
  await page.route("**/api/addons/resource", (route) => {
    const p = route.request().postDataJSON();
    return route.fulfill({
      json: {
        streams:
          p.endpoint === torrentio
            ? [
                {
                  name: "Torrentio torrent fixture",
                  infoHash: hash,
                  fileIdx: 3,
                },
              ]
            : [],
      },
    });
  });
  await movie(page);
  await expect(page.locator(".stream-list")).toContainText("Watch in browser");
  await expect(
    page
      .locator(".stream-list")
      .getByRole("button", { name: "Configure Torrentio", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Stream in Mochi", exact: true }),
  ).toHaveCount(0);
});

async function optIntoSafariEmbed(page: Page) {
  if (test.info().project.name === "webkit") {
    const button = page.getByRole("button", {
      name: "Try embedded player",
      exact: true,
    });
    await button
      .or(page.getByTitle("Webtor browser video player"))
      .or(page.getByLabel("Torrent file path"))
      .or(page.getByRole("alert"))
      .first()
      .waitFor();
    if (await button.isVisible()) await button.click();
  }
}

test("a CSRF error document cannot masquerade as connected playback", async ({
  page,
}) => {
  await page.clock.install();
  await rawTorrentFixture(page);
  await page.route("**/api/torrent/browser", (route) =>
    route.fulfill({
      json: {
        url: `https://webtor.io/${hash}`,
        selectedPath: "/Season 1/episode.mkv",
        embedAvailable: true,
      },
    }),
  );
  await page.route("https://webtor.io/show?**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><button>Play selected file</button><script>
    const id=new URLSearchParams(location.search).get('id');
    addEventListener('message',e=>{if(e.data.id===id&&e.data.name==='init')parent.postMessage({id,name:'inited'},'*')});
    parent.postMessage({id,name:'init'},'*');
    document.querySelector('button').onclick=()=>parent.postMessage({id,name:'play_clicked'},'*');
  </script>`,
    }),
  );
  await page.route("https://webtor.io/csrf-error", (route) =>
    route.fulfill({
      status: 400,
      contentType: "text/html",
      body: "CSRF token mismatch",
    }),
  );
  await movie(page);
  await page
    .getByRole("button", { name: "Watch in browser", exact: true })
    .click();
  await optIntoSafariEmbed(page);
  await expect(page.getByRole("status")).toContainText("Press Play below");
  const provider = page
    .frameLocator('iframe[title="Webtor browser video player"]')
    .frameLocator("iframe");
  await provider.getByRole("button", { name: "Play selected file" }).click();
  await expect(page.getByRole("status")).toContainText("finding peers");
  await provider.locator("body").evaluate(() => {
    location.href = "/csrf-error";
  });
  await expect(provider.locator("body")).toContainText("CSRF token mismatch");
  await page.clock.fastForward(96000);
  await expect(page.getByRole("alert")).toContainText(
    "refused the embedded session",
  );
  expect(
    new URL(
      (await page
        .getByRole("link", { name: "Continue with Webtor in a tab" })
        .getAttribute("href"))!,
    ).searchParams.get("file"),
  ).toBe("/Season 1/episode.mkv");
  await expect(page.getByTitle("Webtor browser video player")).toHaveCount(0);
});

async function rawTorrentFixture(page: Page, hashes = [hash]) {
  await browserEmbedFixture(page);
  await page.route("**/api/addons/resource", (route) => {
    const p = route.request().postDataJSON();
    return route.fulfill({
      json: {
        streams:
          p.endpoint === torrentio && p.resource === "stream"
            ? hashes.map((infoHash, index) => ({
                name: `Torrentio browser fixture ${index + 1}`,
                infoHash,
                fileIdx: 3,
                behaviorHints: { filename: "episode.mkv" },
              }))
            : [],
        subtitles: [],
      },
    });
  });
}

test("raw Torrentio stream opens a sandboxed in-app browser player and decoded video; changing stream removes it", async ({
  page,
  context,
}) => {
  await rawTorrentFixture(page);
  await page.route("**/api/torrent/browser", (route) => {
    expect(route.request().postDataJSON()).toEqual({
      infoHash: hash,
      fileIdx: 3,
      filename: "episode.mkv",
    });
    return route.fulfill({
      json: {
        url: `https://webtor.io/${hash}?file=%2FSeason%201%2Fepisode.mkv&pwd=%2FSeason%201`,
        requiresSelection: false,
        embedAvailable: true,
        selectedPath: "/Season 1/episode.mkv",
      },
    });
  });
  await movie(page);
  const original = page.url();
  await page
    .getByRole("button", { name: "Watch in browser", exact: true })
    .click();
  await optIntoSafariEmbed(page);
  const iframe = page.getByTitle("Webtor browser video player");
  await expect(iframe).toHaveAttribute(
    "sandbox",
    "allow-scripts allow-same-origin allow-forms allow-presentation",
  );
  await expect(iframe).toHaveAttribute(
    "src",
    new RegExp("^" + browserOrigin.replaceAll(".", "\\.") + "/#[a-f0-9]{32}$"),
  );
  await expect(
    page.getByText("Native client required", { exact: true }),
  ).toHaveCount(0);
  const wrapper = page.frameLocator(
    'iframe[title="Webtor browser video player"]',
  );
  const provider = wrapper.frameLocator("iframe");
  await provider.getByRole("button", { name: "Play selected file" }).click();
  expect(
    await provider
      .locator("body")
      .evaluate(() => (window as any).received.path),
  ).toBe("/Season 1/episode.mkv");
  expect(
    await wrapper
      .locator("body")
      .evaluate(() => (window as any).__providerVerificationRan),
  ).toBe(true);
  expect(
    await page.evaluate(() => (window as any).__providerVerificationRan),
  ).toBeUndefined();
  const video = provider.locator("video");
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(0);
  expect(context.pages()).toHaveLength(1);
  expect(page.url()).toBe(original);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page
    .getByRole("button", { name: "Change stream", exact: true })
    .click();
  await expect(iframe).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Watch in browser", exact: true }),
  ).toBeVisible();
});

test("browser preparation errors retry locally and pass an explicit addon filename to the verified SDK", async ({
  page,
}) => {
  await rawTorrentFixture(page);
  let retry = false;
  await page.route("**/api/torrent/browser", (route) =>
    retry
      ? route.fulfill({
          json: {
            url: `https://webtor.io/${hash}`,
            requiresSelection: true,
            embedAvailable: true,
          },
        })
      : route.fulfill({ status: 503, json: { error: "Service unavailable" } }),
  );
  await movie(page);
  await page
    .getByRole("button", { name: "Watch in browser", exact: true })
    .click();
  await expect(page.getByRole("alert")).toContainText("could not be prepared");
  retry = true;
  await page
    .getByRole("button", { name: "Retry browser player", exact: true })
    .click();
  await optIntoSafariEmbed(page);
  await expect(page.getByRole("status")).toContainText("Press Play below");
  await expect(page.getByTitle("Webtor browser video player")).toHaveAttribute(
    "src",
    new RegExp("^" + browserOrigin.replaceAll(".", "\\.") + "/#"),
  );
});

test("rapid browser stream changes cannot install an obsolete iframe", async ({
  page,
}) => {
  const nextHash = "a".repeat(40);
  await rawTorrentFixture(page, [hash, nextHash]);
  let firstRequest: import("@playwright/test").Route | undefined;
  await page.route("**/api/torrent/browser", async (route) => {
    const p = route.request().postDataJSON();
    if (p.infoHash === hash) {
      firstRequest = route;
      return;
    }
    await route.fulfill({
      json: {
        url: `https://webtor.io/${p.infoHash}`,
        requiresSelection: true,
        embedAvailable: true,
      },
    });
  });
  await movie(page);
  await page
    .getByRole("button", { name: "Watch in browser", exact: true })
    .first()
    .click();
  await expect.poll(() => Boolean(firstRequest)).toBe(true);
  await page
    .getByRole("button", { name: "Change stream", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Watch in browser", exact: true })
    .nth(1)
    .click();
  await optIntoSafariEmbed(page);
  const iframe = page.getByTitle("Webtor browser video player");
  await expect(page.getByRole("status")).toContainText("Press Play below");
  const selectedFrame = await iframe.getAttribute("src");
  await firstRequest!
    .fulfill({
      json: {
        url: `https://webtor.io/${hash}`,
        requiresSelection: true,
        embedAvailable: true,
      },
    })
    .catch(() => {});
  await expect(iframe).toHaveAttribute("src", selectedFrame!);
  const provider = page
    .frameLocator('iframe[title="Webtor browser video player"]')
    .frameLocator("iframe");
  expect(
    await provider
      .locator("body")
      .evaluate(() => (window as any).received.magnet),
  ).toContain(nextHash);
  await expect(page.locator(".browser-torrent-heading")).toContainText(
    "fixture 2",
  );
});

test("blocked browser embeds show mascot feedback, reject forged readiness, and retry without refresh", async ({
  page,
}) => {
  await page.clock.install();
  await rawTorrentFixture(page);
  await page.route("**/api/torrent/browser", (route) =>
    route.fulfill({
      json: {
        url: `https://webtor.io/${hash}`,
        requiresSelection: true,
        embedAvailable: true,
      },
    }),
  );
  const blocked = (route: import("@playwright/test").Route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<!doctype html><body></body>",
    });
  await page.route(browserOrigin + "/**", blocked);
  await movie(page);
  const original = page.url();
  await page
    .getByRole("button", { name: "Watch in browser", exact: true })
    .click();
  await optIntoSafariEmbed(page);
  await expect(page.getByTitle("Webtor browser video player")).toBeVisible();
  await expect(
    page.locator(".browser-torrent-loading .cat-sticker"),
  ).toBeVisible();
  await page.evaluate((origin) => {
    const iframe = document.querySelector<HTMLIFrameElement>(
      'iframe[title="Webtor browser video player"]',
    )!;
    window.dispatchEvent(
      new MessageEvent("message", {
        origin,
        source: window,
        data: {
          type: "mochi.webtor.status",
          nonce: new URL(iframe.src).hash.slice(1),
          state: "ready",
        },
      }),
    );
  }, browserOrigin);
  await expect(page.locator(".browser-torrent-loading")).toBeVisible();
  await page.clock.fastForward(26000);
  await expect(page.getByRole("alert")).toContainText("did not respond");
  await expect(page.getByTitle("Webtor browser video player")).toHaveCount(0);
  await page.unroute(browserOrigin + "/**", blocked);
  await page
    .getByRole("button", { name: "Retry browser player", exact: true })
    .click();
  await expect(page.getByRole("status")).toContainText("Press Play below");
  expect(page.url()).toBe(original);
});

test("an inactive browser host shows a usable recovery panel and Safari explains HTTPS playback", async ({
  page,
}) => {
  await rawTorrentFixture(page);
  await page.route("**/api/torrent/browser", (route) =>
    route.fulfill({
      json: {
        url: `https://webtor.io/${hash}`,
        requiresSelection: true,
        embedAvailable: false,
      },
    }),
  );
  await movie(page);
  await page
    .getByRole("button", { name: "Watch in browser", exact: true })
    .click();
  await expect(page.getByRole("status")).toContainText(
    test.info().project.name === "webkit"
      ? "Safari: continue in Webtor’s own tab"
      : "Browser streaming is not connected yet",
  );
  await expect(page.getByTitle("Webtor browser video player")).toHaveCount(0);
  await page
    .getByRole("button", { name: "Configure HTTPS playback", exact: true })
    .click();
  await expect(page).toHaveURL(/\/sources\?configure=torrentio/);
  await expect(page.getByRole("dialog")).toBeVisible();
});

test("a torrent file index without a filename requires explicit selection and retains it on retry", async ({
  page,
}) => {
  await rawTorrentFixture(page);
  await page.route("**/api/addons/resource", (route) =>
    route.fulfill({
      json: {
        streams:
          route.request().postDataJSON().endpoint === torrentio
            ? [{ name: "Unknown filename", infoHash: hash, fileIdx: 3 }]
            : [],
        subtitles: [],
      },
    }),
  );
  await page.route("**/api/torrent/browser", (route) =>
    route.fulfill({
      json: {
        url: `https://webtor.io/${hash}`,
        requiresSelection: true,
        embedAvailable: true,
      },
    }),
  );
  await movie(page);
  await page
    .getByRole("button", { name: "Watch in browser", exact: true })
    .click();
  await optIntoSafariEmbed(page);
  await expect(page.getByRole("status")).toContainText(
    "exact filename or path",
  );
  await expect(page.getByTitle("Webtor browser video player")).toHaveCount(0);
  await page.getByLabel("Torrent file path").fill("../sample.mp4");
  await expect(
    page.getByRole("button", { name: "Use this file" }),
  ).toBeDisabled();
  await page.getByLabel("Torrent file path").fill("Season 1/");
  await expect(
    page.getByRole("button", { name: "Use this file" }),
  ).toBeDisabled();
  await page.getByLabel("Torrent file path").fill("Season 1/episode.mkv");
  await page.getByRole("button", { name: "Use this file" }).click();
  await expect(page.getByRole("status")).toContainText("Press Play below");
  await page
    .getByRole("button", { name: "Retry browser player", exact: true })
    .click();
  await expect(page.getByRole("status")).toContainText("Press Play below");
  const provider = page
    .frameLocator('iframe[title="Webtor browser video player"]')
    .frameLocator("iframe");
  expect(
    await provider
      .locator("body")
      .evaluate(() => (window as any).received.path),
  ).toBe("Season 1/episode.mkv");
});

test("direct Torrentio service setup requires a key and saves privately without an external install", async ({
  page,
  context,
}) => {
  await page.goto("/sources?configure=torrentio");
  const dialog = page.getByRole("dialog", {
    name: "Configure Torrentio in Mochi",
  });
  await expect(dialog).toBeVisible();
  await page.getByLabel("Torrentio playback service").selectOption("torbox");
  await dialog
    .getByRole("button", { name: "Save in Mochi", exact: true })
    .click();
  await expect(dialog.getByRole("alert")).toContainText(
    "Enter your streaming service key",
  );
  const key = page.getByLabel("Torrentio streaming service key");
  await expect(key).toHaveAttribute("type", "password");
  await key.fill("qa-placeholder-not-a-real-key");
  await dialog
    .getByRole("button", { name: "Save in Mochi", exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  await page.goto("/sources");
  await page
    .getByRole("button", { name: "Configure Torrentio", exact: true })
    .click();
  await expect(page.getByLabel("Torrentio playback service")).toHaveValue(
    "torbox",
  );
  await expect(key).toHaveValue("qa-placeholder-not-a-real-key");
  expect(context.pages()).toHaveLength(1);
  await page.getByLabel("Torrentio playback service").selectOption("");
  await dialog
    .getByRole("button", { name: "Save in Mochi", exact: true })
    .click();
  expect(
    await page.evaluate(
      () =>
        JSON.parse(localStorage.getItem("mochi.addons") || "[]").find(
          (a: { id: string }) => a.id === "com.stremio.torrentio.addon",
        ).endpoint,
    ),
  ).toBe(torrentio);
});

test("Torrentio desktop handoff selects the declared file, not the first video", async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.mochiDesktop = {
      platform: "test-fixture",
      playExternal: async () => ({ ok: true }),
      openTorrent: async () => {},
      stopTorrent: async () => {},
      streamTorrent: async () => ({
        base: location.origin,
        token: "test-fixture-token",
        files: [
          { index: 0, name: "sample.mp4", size: 10 },
          { index: 3, name: "selected-episode.mp4", size: 100 },
        ],
      }),
    };
  });
  await page.route("**/api/addons/resource", (route) => {
    const p = route.request().postDataJSON();
    return route.fulfill({
      json: {
        streams:
          p.endpoint === torrentio
            ? [
                {
                  name: "Torrentio torrent fixture",
                  infoHash: hash,
                  fileIdx: 3,
                },
              ]
            : [],
      },
    });
  });
  await page.route("**/api/native-torrent/stream?**", (route) =>
    route.fulfill({
      path: "tests/fixtures/little-video.mp4",
      contentType: "video/mp4",
    }),
  );
  await movie(page);
  await page
    .getByRole("button", { name: "Stream in Mochi", exact: true })
    .click();
  await expect(page.locator("video")).toHaveAttribute(
    "src",
    /[?&]index=3(?:&|$)/,
  );
  await expect(page.getByLabel("Torrent video file")).toHaveValue(
    /[?&]index=3(?:&|$)/,
  );
  await expect
    .poll(() =>
      page.locator("video").evaluate((v: HTMLVideoElement) => v.readyState),
    )
    .toBeGreaterThanOrEqual(2);
});

test("Torrentio configured install replaces its default and survives reload", async ({
  page,
}) => {
  const configured =
    "https://torrentio.strem.fun/providers=yts|sort=qualitysize/manifest.json";
  await page.route("**/api/addons/manifest", (route) => {
    expect(route.request().postDataJSON().endpoint).toBe(configured);
    return route.fulfill({
      json: {
        id: "com.stremio.torrentio.addon",
        name: "Torrentio",
        version: "0.0.15",
        types: ["movie", "series"],
        resources: ["stream"],
        catalogs: [],
        endpoint: configured,
        enabled: true,
      },
    });
  });
  await page.goto("/sources");
  await page
    .getByRole("button", { name: "Install addon", exact: true })
    .click();
  await page.getByLabel("Manifest URL", { exact: true }).fill(configured);
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Install addon", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(
    page.getByRole("switch", { name: "Enable Torrentio", exact: true }),
  ).toHaveCount(1);
  await page.reload();
  const saved = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("mochi.addons") || "[]"),
  );
  expect(
    saved.filter((a: { id: string }) => a.id === "com.stremio.torrentio.addon"),
  ).toEqual([expect.objectContaining({ endpoint: configured, enabled: true })]);
});

test("Torrentio failures stay visible beside working sources and can be retried", async ({
  page,
}) => {
  let unavailable = true;
  await page.route("**/api/addons/resource", (route) => {
    const p = route.request().postDataJSON();
    if (p.endpoint === torrentio && unavailable)
      return route.fulfill({
        status: 503,
        json: { error: "Source returned 403. Try again later." },
      });
    return route.fulfill({
      json: {
        streams:
          p.resource === "stream"
            ? [
                {
                  name:
                    p.endpoint === torrentio
                      ? "Torrentio recovered fixture"
                      : "Other working fixture",
                  url: "https://media.mochi.test/open-film.mp4",
                },
              ]
            : [],
      },
    });
  });
  await movie(page);
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: "Torrentio: Source returned 403" }),
  ).toBeVisible();
  await expect(page.locator(".stream-list")).toContainText(
    "Other working fixture",
  );
  unavailable = false;
  await page
    .getByRole("button", { name: "Retry sources", exact: true })
    .click();
  await expect(page.locator(".stream-list")).toContainText(
    "Torrentio recovered fixture",
  );
  await expect(
    page.getByRole("button", { name: "Retry sources", exact: true }),
  ).toHaveCount(0);
});

test("Torrentio never plays a different file when its selected episode is unsupported", async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.mochiDesktop = {
      platform: "test-fixture",
      playExternal: async () => ({ ok: true }),
      openTorrent: async () => {},
      stopTorrent: async () => {},
      streamTorrent: async () => ({
        base: location.origin,
        token: "fixture",
        files: [{ index: 0, name: "sample.mp4", size: 1 }],
      }),
    };
  });
  await page.route("**/api/addons/resource", (route) => {
    const p = route.request().postDataJSON();
    return route.fulfill({
      json: {
        streams:
          p.endpoint === torrentio
            ? [
                {
                  name: "Torrentio unavailable-file fixture",
                  infoHash: hash,
                  fileIdx: 3,
                },
              ]
            : [],
      },
    });
  });
  await movie(page);
  await page
    .getByRole("button", { name: "Stream in Mochi", exact: true })
    .click();
  await expect(page.getByRole("alert")).toContainText(
    "selected episode is not a browser-playable file",
  );
  await expect(page.locator("video")).toHaveCount(0);
});

test("Torrentio hosting 403 uses its public browser API without cookies or OS links", async ({
  page,
}) => {
  await page.route("**/api/addons/resource", (route) => {
    const p = route.request().postDataJSON();
    return p.endpoint === torrentio && p.resource === "stream"
      ? route.fulfill({
          status: 400,
          json: { error: "Source returned 403.", upstreamStatus: 403 },
        })
      : route.fulfill({ json: { streams: [], subtitles: [] } });
  });
  let browserRequests = 0;
  await page.route(
    "https://torrentio.strem.fun/stream/movie/tt1254207.json",
    (route) => {
      browserRequests++;
      expect(route.request().headers()["cookie"]).toBeUndefined();
      expect(route.request().headers()["referer"]).toBeUndefined();
      return route.fulfill({
        json: {
          streams: [
            {
              name: "Public browser stream fixture",
              url: "https://media.mochi.test/open-film.mp4",
            },
          ],
        },
        headers: { "Access-Control-Allow-Origin": "*" },
      });
    },
  );
  await page.route("https://media.mochi.test/open-film.mp4", (route) =>
    route.fulfill({
      path: "tests/fixtures/little-video.mp4",
      contentType: "video/mp4",
    }),
  );
  await movie(page);
  await expect(page.locator(".stream-list")).toContainText(
    "Public browser stream fixture",
  );
  expect(browserRequests).toBe(1);
  await expect(page.locator(".error-box")).toHaveCount(0);
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect
    .poll(() =>
      page.locator("video").evaluate((v: HTMLVideoElement) => v.readyState),
    )
    .toBeGreaterThanOrEqual(2);
});

test("Torrentio refuses both transports: one truthful recovery panel and internal configuration", async ({
  page,
}) => {
  await page.route("**/api/addons/resource", (route) => {
    const p = route.request().postDataJSON();
    return p.endpoint === torrentio && p.resource === "stream"
      ? route.fulfill({
          status: 400,
          json: { error: "Source returned 403.", upstreamStatus: 403 },
        })
      : route.fulfill({ json: { streams: [], subtitles: [] } });
  });
  await page.route("https://torrentio.strem.fun/stream/**", (route) =>
    route.fulfill({
      status: 403,
      body: "Access denied",
      headers: { "Access-Control-Allow-Origin": "*" },
    }),
  );
  await movie(page);
  await expect(
    page.getByRole("status").filter({ hasText: "Couldn’t load streams" }),
  ).toContainText("refused both");
  await expect(
    page.getByRole("button", { name: "Retry sources", exact: true }),
  ).toHaveCount(1);
  await expect(
    page.getByRole("button", { name: "Retry loading", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByText("Notes & bookmarks", { exact: false }),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: "Configure Torrentio", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toContainText(
    "Configure Torrentio in Mochi",
  );
});

test("Safari-safe Torrentio setup saves without leaving Mochi or requiring a protocol handler", async ({
  page,
  context,
}) => {
  let manifests = 0;
  await page.route("**/api/addons/manifest", (route) => {
    manifests++;
    return route.fulfill({
      status: 400,
      json: { error: "Source returned 403." },
    });
  });
  await page.goto("/sources");
  const original = page.url();
  await page
    .getByRole("button", { name: "Configure Torrentio", exact: true })
    .click();
  const dialog = page.getByRole("dialog", {
    name: "Configure Torrentio in Mochi",
  });
  await expect(dialog).toBeVisible();
  await page.getByLabel("Torrentio stream order").selectOption("qualitysize");
  await page.getByLabel("Torrentio result limit").fill("3");
  await page.getByLabel("Hide camera recordings and screeners").check();
  await dialog
    .getByRole("button", { name: "Save in Mochi", exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  expect(context.pages()).toHaveLength(1);
  expect(page.url()).toBe(original);
  expect(manifests).toBe(0);
  await page.reload();
  const saved = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("mochi.addons") || "[]"),
  );
  expect(
    saved.find((a: { id: string }) => a.id === "com.stremio.torrentio.addon")
      .endpoint,
  ).toBe(
    "https://torrentio.strem.fun/sort=qualitysize|limit=3|qualityfilter=cam,scr/manifest.json",
  );
  await page
    .getByRole("button", { name: "Configure Torrentio", exact: true })
    .click();
  await expect(page.getByLabel("Torrentio result limit")).toHaveValue("3");
  await dialog.locator("summary").click();
  await page
    .getByLabel("Copied Torrentio link")
    .fill(
      "stremio://torrentio.strem.fun/providers=yts|sort=seeders/manifest.json",
    );
  await dialog
    .getByRole("button", { name: "Save in Mochi", exact: true })
    .click();
  const endpoint = await page.evaluate(
    () =>
      JSON.parse(localStorage.getItem("mochi.addons") || "[]").find(
        (a: { id: string }) => a.id === "com.stremio.torrentio.addon",
      ).endpoint,
  );
  expect(endpoint).toBe(
    "https://torrentio.strem.fun/providers=yts|sort=seeders/manifest.json",
  );
  expect(context.pages()).toHaveLength(1);
});
