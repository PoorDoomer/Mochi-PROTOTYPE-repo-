import { test, expect } from "@playwright/test";

test("long forum threads load reply pages, deduplicate, recover from errors and post replies", async ({
  page,
}) => {
  const initialTotal = 55;
  const allReplies = Array.from({ length: initialTotal }, (_, index) => ({
    id: "reply-" + String(index).padStart(3, "0"),
    author: "Reader " + (index % 3),
    body: "Seeded reply " + String(index).padStart(3, "0"),
    spoiler: 0,
    created_at: new Date(Date.UTC(2026, 0, 1, 0, 0, index)).toISOString(),
  }));
  const thread = {
    id: "pagination-thread",
    title: "A long pagination discussion",
    body: "A conversation with many replies.",
    category: "General",
    author: "QA",
    created_at: "2026-01-01T00:00:00.000Z",
    media_id: "",
    media_title: "",
    votes: 0,
    replies: initialTotal,
    spoiler: 0,
    locked: 0,
    scope: "",
  };
  let currentTotal = initialTotal;
  let failFirstLoadMore = true;

  await page.route("**/api/forum", (route) =>
    route.fulfill({
      json: { threads: [{ ...thread, replies: currentTotal }] },
    }),
  );
  await page.route("**/api/forum/subscriptions", (route) =>
    route.fulfill({ json: { ids: [] } }),
  );
  await page.route("**/api/forum/pagination-thread**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (
      request.method() === "POST" &&
      url.pathname.endsWith("/pagination-thread/replies")
    ) {
      const data = request.postDataJSON();
      currentTotal++;
      const reply = {
        id: "new-reply",
        author: "owner",
        body: data.body,
        spoiler: data.spoiler ? 1 : 0,
        created_at: "2026-12-22T12:00:00.000Z",
      };
      return route.fulfill({
        status: 201,
        json: { ok: true, id: reply.id, reply, total: currentTotal },
      });
    }
    const cursor = url.searchParams.get("cursor");
    if (cursor === "page-2") {
      if (failFirstLoadMore) {
        failFirstLoadMore = false;
        return route.fulfill({
          status: 500,
          json: { error: "Try loading those replies again." },
        });
      }
      return route.fulfill({
        json: {
          thread: { ...thread, replies: currentTotal },
          // Include one reply from the first page to exercise deduplication.
          replies: [...allReplies.slice(50), allReplies[0]],
          total: currentTotal,
          limit: 50,
          hasMore: false,
          nextCursor: null,
        },
      });
    }
    return route.fulfill({
      json: {
        thread: { ...thread, replies: currentTotal },
        replies: allReplies.slice(0, 50),
        total: currentTotal,
        limit: 50,
        hasMore: currentTotal > 50,
        nextCursor: currentTotal > 50 ? "page-2" : null,
      },
    });
  });

  await page.goto("/auth/signin?return_to=/community");
  await page
    .getByRole("button", { name: "A long pagination discussion", exact: true })
    .click();
  const dialog = page.getByRole("dialog", {
    name: "A long pagination discussion",
  });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator(".reply")).toHaveCount(50);
  await expect(dialog.locator(".reply-list h3")).toHaveText("55 replies");
  await expect(
    dialog.locator(".reply-pagination").getByRole("status"),
  ).toHaveText("Showing 50 of 55 replies");
  const loadMore = dialog.getByRole("button", {
    name: "Load more replies",
    exact: true,
  });
  await expect(loadMore).toBeVisible();

  await loadMore.click();
  await expect(dialog.getByRole("alert")).toContainText(
    "Try loading those replies again.",
  );
  await expect(loadMore).toBeEnabled();

  await loadMore.click();
  await expect(dialog.locator(".reply")).toHaveCount(55);
  await expect(
    dialog.getByRole("button", { name: "Load more replies", exact: true }),
  ).toHaveCount(0);
  await expect(dialog.locator(".reply-list h3")).toHaveText("55 replies");
  await expect(
    dialog.locator(".reply").filter({ hasText: "Seeded reply 000" }),
  ).toHaveCount(1);
  await expect(
    dialog.locator(".reply").filter({ hasText: "Seeded reply 054" }),
  ).toHaveCount(1);

  await dialog
    .getByLabel("Add a little thought")
    .fill("A brand new paginated reply.");
  await dialog
    .getByRole("button", { name: "Post reply", exact: true })
    .click();
  await expect(
    dialog.getByText("A brand new paginated reply.", { exact: true }),
  ).toBeVisible();
  await expect(dialog.locator(".reply-list h3")).toHaveText("56 replies");
  await expect(dialog.locator(".reply")).toHaveCount(56);
});
