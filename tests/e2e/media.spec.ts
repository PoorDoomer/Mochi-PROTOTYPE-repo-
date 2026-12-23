import { test, expect } from "@playwright/test";
import { mockDesktopCapability } from "./native-fixture";
async function nav(page: any, label: string) {
  const mobile = await page
    .getByRole("button", { name: "Open navigation", exact: true })
    .isVisible();
  if (mobile)
    await page
      .getByRole("button", { name: "Open navigation", exact: true })
      .click();
  const menu = page.getByRole("dialog", { name: "Primary navigation" });
  await menu.getByRole("button", { name: label, exact: true }).click();
}
test("guest browses, saves a title, tracks progress, favorites, and keeps data after reload", async ({
  page,
}) => {
  await mockDesktopCapability(page);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Home sweet home" }),
  ).toBeVisible();
  await page
    .getByRole("button", {
      name: "Save Frieren: Beyond Journey’s End",
      exact: true,
    })
    .first()
    .click();
  await expect(page.getByRole("status")).toContainText("Added to your library");
  await nav(page, "My library");
  await page
    .getByRole("button", {
      name: "Open Frieren: Beyond Journey’s End",
      exact: true,
    })
    .click();
  await page
    .getByRole("spinbutton", { name: "Progress", exact: true })
    .fill("7");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.getByRole("button", { name: "Toggle favorite" }).click();
  await page.locator(".title-return").click();
  await page.reload();
  await expect(page.getByText("7 / 28 episodes")).toBeVisible();
  await nav(page, "Make it yours");
  await page.getByRole("button", { name: /Matcha morning/ }).click();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "matcha");
  expect(errors).toEqual([]);
});
test("local text import opens reader and is available offline after reload", async ({
  page,
  context,
}) => {
  await page.goto("/library");
  await page.getByLabel("Import media files").setInputFiles({
    name: "My cozy book.txt",
    mimeType: "text/plain",
    buffer: Buffer.from(
      "A story about a small cat finding a library in the rain. ".repeat(300),
    ),
  });
  await expect(page.getByRole("status")).toContainText("Ready for offline");
  await page
    .getByRole("button", { name: "Open My cozy book", exact: true })
    .click();
  await page.getByRole("button", { name: "Read now", exact: true }).click();
  await expect(page.locator(".text-reader")).toContainText(
    "A story about a small cat",
  );
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("button", { name: "Back to library" }).click();
  await nav(page, "Offline downloads");
  await expect(
    page.getByRole("button", { name: "Open My cozy book", exact: true }),
  ).toBeVisible();
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText("You’re offline.")).toBeVisible();
  await page
    .getByRole("button", { name: "Open My cozy book", exact: true })
    .click();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.locator(".text-reader")).toContainText(
    "A story about a small cat",
  );
  await context.setOffline(false);
});
test("public-domain book download persists as an offline file", async ({
  page,
}) => {
  await page.goto("/explore");
  await page.getByRole("tab", { name: "Books", exact: true }).click();
  await page
    .getByRole("button", { name: "Open Alice in Wonderland", exact: true })
    .click();
  await page.getByRole("button", { name: "Save for offline" }).click();
  await expect(
    page.getByText("Available offline", { exact: true }),
  ).toBeVisible();
  await page.locator(".title-return").click();
  await nav(page, "Offline downloads");
  await expect(
    page.getByRole("button", { name: "Open Alice in Wonderland", exact: true }),
  ).toBeVisible();
});
test("forum refuses guest writes; owner can post, reply, report, lock, and delete", async ({
  page,
  request,
}) => {
  const guest = await request.post("/api/forum", {
    data: { title: "Guest test", body: "This must be rejected." },
  });
  expect(guest.status()).toBe(401);
  const adminGuest = await request.get("/api/admin");
  expect(adminGuest.status()).toBe(403);
  await page.goto("/community");
  await page
    .getByRole("button", { name: "Start a discussion", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toContainText("Sign in");
  await page.getByRole("button", { name: "Close dialog" }).click();
  await page.goto("/auth/signin?return_to=/community");
  await expect(
    page.getByRole("button", { name: "Start a discussion", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Start a discussion", exact: true })
    .click();
  const title = "A cozy test discussion " + Date.now();
  await page.getByLabel("Discussion title").fill(title);
  await page
    .getByLabel("Your message")
    .fill("A thoughtful conversation about our favorite stories.");
  await page
    .getByRole("button", { name: "Post discussion", exact: true })
    .click();
  await expect(page.getByRole("status")).toContainText("blooming");
  await page.getByRole("button", { name: title, exact: true }).click();
  await page
    .getByLabel("Add a little thought")
    .fill("This story has a beautiful ending.");
  await page.getByRole("button", { name: "Post reply", exact: true }).click();
  await expect(
    page.getByText("This story has a beautiful ending.", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Report a concern" }).click();
  await page
    .getByLabel("What happened?")
    .fill("Testing the moderation report flow.");
  await page.getByRole("button", { name: "Send report" }).click();
  await expect(page.getByRole("status")).toContainText("Report sent");
  await page.getByRole("button", { name: "Close dialog" }).click();
  await nav(page, "Admin dashboard");
  await expect(
    page.getByText("Testing the moderation report flow.", { exact: true }),
  ).toBeVisible();
  const row = page.locator(".moderation-row").filter({ hasText: title });
  await row.getByRole("button", { name: "Lock", exact: true }).click();
  await expect(
    row.getByRole("button", { name: "Unlock", exact: true }),
  ).toBeVisible();
  await row
    .getByRole("button", { name: "Delete " + title, exact: true })
    .click();
  await page
    .getByRole("button", { name: "Delete discussion", exact: true })
    .click();
  await expect(page.getByText(title, { exact: true })).toHaveCount(0);
});
test("addon manifest validation and install/disable/uninstall flow", async ({
  page,
}) => {
  await page.route("**/api/addons/manifest", async (route) => {
    const data = route.request().postDataJSON();
    if (data.endpoint === "bad")
      await route.fulfill({
        status: 400,
        json: { error: "Enter a valid HTTPS URL." },
      });
    else
      await route.fulfill({
        json: {
          id: "test.catalog",
          name: "Test Catalog",
          types: ["movie"],
          resources: ["catalog", "meta"],
          catalogs: [{ id: "test", type: "movie" }],
          endpoint: "https://example.com/manifest.json",
          enabled: true,
          version: "1.0.0",
        },
      });
  });
  await page.goto("/sources");
  await page
    .getByRole("button", { name: "Install addon", exact: true })
    .click();
  await page.getByLabel("Manifest URL").fill("bad");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Install addon", exact: true })
    .click();
  await expect(page.getByRole("alert")).toContainText("valid HTTPS URL");
  await page
    .getByLabel("Manifest URL")
    .fill("https://example.com/manifest.json");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Install addon", exact: true })
    .click();
  await expect(
    page.getByRole("switch", { name: "Enable Test Catalog" }),
  ).toBeVisible();
  await page.getByRole("switch", { name: "Enable Test Catalog" }).click();
  await expect(
    page.getByRole("switch", { name: "Enable Test Catalog" }),
  ).toHaveAttribute("aria-checked", "false");
  await page.reload();
  await expect(
    page.getByRole("switch", { name: "Enable Test Catalog" }),
  ).toHaveAttribute("aria-checked", "false");
  await page.getByRole("button", { name: "Uninstall Test Catalog" }).click();
  await expect(
    page.getByRole("switch", { name: "Enable Test Catalog" }),
  ).toHaveCount(0);
});
test("metadata search renders results and errors accessibly", async ({
  page,
}) => {
  await mockDesktopCapability(page);
  await page.route("**/api/search**", (route) =>
    route.fulfill({
      json: {
        items: [
          {
            id: "mal:anime:999",
            title: "A test anime",
            kind: "anime",
            creator: "Test studio",
            cover: "",
            year: 2026,
            description: "A cozy test.",
            tags: ["Fantasy"],
            source: "Test",
            total: 12,
            unit: "episodes",
          },
        ],
      },
    }),
  );
  await page.goto("/explore");
  await page.getByRole("tab", { name: "Anime", exact: true }).click();
  await page.getByLabel("Search discovery catalog").fill("test");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Open A test anime", exact: true }),
  ).toBeVisible();
  await page.unroute("**/api/search**");
  await page.route("**/api/search**", (route) =>
    route.fulfill({ status: 400, json: { error: "Source unavailable" } }),
  );
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Source unavailable");
});
test("MAL XML, Goodreads quoted CSV, and library backup imports", async ({
  page,
}) => {
  await mockDesktopCapability(page);
  await page.goto("/accounts");
  await page.getByLabel("Import MAL XML").setInputFiles({
    name: "mal.xml",
    mimeType: "application/xml",
    buffer: Buffer.from(
      "<myanimelist><anime><series_animedb_id>123</series_animedb_id><series_title>Imported Anime</series_title><series_episodes>12</series_episodes><my_watched_episodes>4</my_watched_episodes><my_status>Watching</my_status></anime></myanimelist>",
    ),
  });
  await expect(page.getByRole("status")).toContainText("MAL entries imported");
  await page.getByLabel("Import Goodreads CSV").setInputFiles({
    name: "books.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      'Book Id,Title,Author,ISBN13,Exclusive Shelf,Number of Pages\n123,"A book, with commas",Author,9781234567890,read,200',
    ),
  });
  await expect(page.getByRole("status")).toContainText("books imported");
  await page.goto("/library");
  await expect(
    page.getByRole("button", { name: "Open Imported Anime", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Open A book, with commas", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Open Imported Anime", exact: true })
    .click();
  await expect(page.getByLabel("Progress", { exact: true })).toHaveValue("4");
});
test("screens are responsive and no horizontal overflow", async ({ page }) => {
  for (const path of [
    "/",
    "/library",
    "/explore",
    "/sources",
    "/community",
    "/appearance",
    "/accounts",
    "/admin",
  ]) {
    await page.goto(path);
    await expect(page.locator("main")).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth + 2,
    );
    expect(overflow, path).toBe(false);
  }
  await page.goto("/");
  await page.screenshot({
    path: "test-results/home-" + test.info().project.name + ".png",
    fullPage: true,
  });
});
test("EPUB and CBZ import use working format-specific readers", async ({
  page,
}) => {
  await page.goto("/library");
  await page
    .getByLabel("Import media files")
    .setInputFiles("tests/fixtures/little-book.epub");
  await expect(page.getByRole("status")).toContainText("Ready for offline");
  await page
    .getByRole("button", { name: "Open little-book", exact: true })
    .click();
  await page.getByRole("button", { name: "Read now", exact: true }).click();
  await expect(page.locator(".epub-reader iframe")).toBeVisible();
  await expect(
    page.frameLocator(".epub-reader iframe").getByText("A tiny EPUB adventure"),
  ).toBeVisible();
  await page.getByRole("button", { name: "Back to library" }).click();
  await page
    .getByLabel("Import media files")
    .setInputFiles("tests/fixtures/little-comic.cbz");
  await expect(page.getByRole("status")).toContainText("Ready for offline");
  await page
    .getByRole("button", { name: "Open little-comic", exact: true })
    .click();
  await page.getByRole("button", { name: "Read now", exact: true }).click();
  await expect(page.getByAltText("Comic page 1")).toBeVisible();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByAltText("Comic page 2")).toBeVisible();
});
test("owner setup requires sign-in, correct token, and cannot be reclaimed by another account", async ({
  request,
}) => {
  const guest = await request.post("/api/admin/claim", {
    data: { token: "test-owner-token" },
  });
  expect(guest.status()).toBe(401);
  const headers = {
    "oai-authenticated-user-id": "bootstrap-test-owner",
    "oai-authenticated-user-email": "bootstrap@example.com",
  };
  const invalid = await request.post("/api/admin/claim", {
    headers: {
      "oai-authenticated-user-id": "invalid-owner",
      "oai-authenticated-user-email": "invalid@example.com",
    },
    data: { token: "wrong-token" },
  });
  expect(invalid.status()).toBe(403);
  const claimed = await request.post("/api/admin/claim", {
    headers,
    data: { token: "test-owner-token" },
  });
  expect(claimed.status()).toBe(200);
  const session = await request.get("/api/session", { headers });
  expect((await session.json()).user.admin).toBe(true);
  const other = await request.post("/api/admin/claim", {
    headers: {
      "oai-authenticated-user-id": "different-owner",
      "oai-authenticated-user-email": "different@example.com",
    },
    data: { token: "test-owner-token" },
  });
  expect(other.status()).toBe(403);
});
test("imported MP4 plays in the local video reader", async ({ page }) => {
  await page.goto("/library");
  await page
    .getByLabel("Import media files")
    .setInputFiles("tests/fixtures/little-video.mp4");
  await expect(page.getByRole("status")).toContainText("Ready for offline");
  await page
    .getByRole("button", { name: "Open little-video", exact: true })
    .click();
  await page.getByRole("button", { name: "Watch / find streams" }).click();
  const video = page.locator("video");
  await expect(video).toBeVisible();
  await video.evaluate(async (v: HTMLVideoElement) => {
    await v.play();
  });
  await page.waitForFunction(() => {
    const video = document.querySelector("video");
    return !!video && video.currentTime > 0.2;
  });
  // Progress is marked complete only when playback reaches the end, so wait
  // for it instead of racing the navigation against the clip's duration.
  await page.waitForFunction(
    () => {
      const video = document.querySelector("video");
      return !!video && (video.ended || video.currentTime >= video.duration);
    },
    undefined,
    { timeout: 15000 },
  );
  await page.getByRole("button", { name: "Back to library" }).click();
  await page
    .getByRole("button", { name: "Open little-video", exact: true })
    .click();
  await expect(page.getByLabel("Progress", { exact: true })).not.toHaveValue(
    "0",
  );
});

test("guest profile menu, account tabs and about page read clearly", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open profile menu" }).click();
  const menu = page.locator(".profile-menu");
  await expect(menu).toContainText("Sign in or create account");
  await expect(menu).toContainText("Account & sync");
  await expect(menu).not.toContainText("Connected accounts");
  await expect(menu).not.toContainText("Reading history");
  await page.keyboard.press("Escape");

  await page.goto("/accounts");
  await expect(
    page.getByRole("tab", { name: "Account", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(
    page.getByRole("link", { name: /Sign in or create account/ }),
  ).toBeVisible();
  await expect(page.getByLabel("Connection provider")).toBeHidden();
  await page
    .getByRole("tab", { name: "Trackers & imports", exact: true })
    .click();
  await expect(page.getByLabel("Connection provider")).toBeVisible();
  await expect(page).toHaveURL(/tab=imports/);

  await page.goto("/appearance");
  await expect(page.getByLabel("Mochi backend URL")).toHaveCount(0);

  await page.route("**/api/site-info", (route) =>
    route.fulfill({
      json: {
        name: "Mochi",
        operator: "Cozy Garden",
        contactEmail: "hello@example.org",
        abuseEmail: "abuse@example.org",
        privacyUrl: "https://example.org/privacy",
        termsUrl: "https://example.org/terms",
      },
    }),
  );
  await page.goto("/about");
  await expect(
    page.getByRole("heading", { name: "Mochi, hosted by Cozy Garden." }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "hello@example.org" }),
  ).toHaveAttribute("href", "mailto:hello@example.org");
  await expect(
    page.getByRole("link", { name: "abuse@example.org" }),
  ).toHaveAttribute("href", "mailto:abuse@example.org");
  await expect(
    page.getByRole("link", { name: /Privacy policy/ }),
  ).toHaveAttribute("href", "https://example.org/privacy");
  await expect(page.getByRole("link", { name: "Terms of use" })).toHaveAttribute(
    "href",
    "https://example.org/terms",
  );
});
