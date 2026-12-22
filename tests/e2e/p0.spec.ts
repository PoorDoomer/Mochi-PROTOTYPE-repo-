import { expect, test } from "@playwright/test";
import { mockDesktopCapability } from "./native-fixture";

test("history opens the last unsaved chapter at the saved page", async ({
  page,
}) => {
  await page.goto("/manga/title/mochi/delivery");
  await page
    .locator(".chapter-row")
    .filter({ hasText: "Chapter 2 ·" })
    .click();
  await page.getByRole("button", { name: "Next page", exact: true }).click();
  await expect(page.getByAltText("Manga page 2")).toBeVisible();
  await page
    .getByRole("button", { name: "Back to chapters", exact: true })
    .click();
  await page.goto("/history");
  await page
    .getByRole("button", { name: "Continue The Last Delivery" })
    .click();
  await expect(page).toHaveURL(/\/train$/);
  await expect(page.getByAltText("Manga page 2")).toBeVisible();
});

test("metadata retry preserves the selected release and filters", async ({
  page,
}) => {
  await mockDesktopCapability(page);
  await page.addInitScript(() => {
    sessionStorage.removeItem("p0.starts");
    const desktop = {
      platform: "win32",
      async stopTorrent() {},
      async openTorrent() {},
      async playExternal() {
        return { ok: false };
      },
      ...window.mochiDesktop,
    };
    desktop.platform = "win32";
    desktop.streamTorrent = async (hash) => {
      const calls = JSON.parse(sessionStorage.getItem("p0.starts") || "[]");
      sessionStorage.setItem("p0.starts", JSON.stringify([...calls, hash]));
      throw Error("Fixture deadline exceeded");
    };
    window.mochiDesktop = desktop;
  });
  await page.route("**/api/addons/resource", async (route) => {
    const { resource, endpoint } = route.request().postDataJSON();
    await route.fulfill({
      json: {
        streams:
          resource === "stream" && endpoint.includes("torrentio")
            ? [{ name: "Test release", infoHash: "a".repeat(40), fileIdx: 2 }]
            : [],
      },
    });
  });
  // The catalog title provides a stable, permissioned movie identity.
  await page.addInitScript(() => {
    if (localStorage.getItem("mochi.library")) return;
    localStorage.setItem(
      "mochi.library",
      JSON.stringify([
        {
          media: {
            id: "imdb:tt1254207",
            sourceId: "tt1254207",
            kind: "movie",
            title: "Big Buck Bunny",
            creator: "Blender Foundation",
            cover: "",
            year: 2008,
            description: "",
            tags: [],
            source: "Fixture",
            total: 1,
            unit: "film",
          },
          progress: 0,
          favorite: false,
          shelf: "Planned",
          addedAt: new Date().toISOString(),
        },
      ]),
    );
  });
  await page.goto("/title/imdb%3Att1254207");
  await page.getByRole("button", { name: "Watch / find streams" }).click();
  const filter = page.getByLabel("Filter streams");
  await filter.fill("Test release");
  await page
    .getByRole("button", { name: "Stream in Mochi", exact: true })
    .click();
  await expect(
    page.getByRole("alert").filter({ hasText: "could not get file details" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Stream in Mochi", exact: true }),
  ).toBeFocused();
  await page.getByRole("button", { name: "Retry this stream" }).click();
  await expect(filter).toHaveValue("Test release");
  await expect
    .poll(() =>
      page.evaluate(() =>
        JSON.parse(sessionStorage.getItem("p0.starts") || "[]"),
      ),
    )
    .toEqual(["a".repeat(40), "a".repeat(40)]);
});
