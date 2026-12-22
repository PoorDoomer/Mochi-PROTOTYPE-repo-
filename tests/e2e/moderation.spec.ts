import { test, expect } from "@playwright/test";

const bobHeaders = {
  "Content-Type": "application/json",
  "oai-authenticated-user-id": "bob-moderation",
  "oai-authenticated-user-full-name": "Bob%20Reader",
  "oai-authenticated-user-full-name-encoding": "percent-encoded-utf-8",
};

test("owner can delete a single reply and suspend or restore a member", async ({
  page,
  request,
}) => {
  await page.goto("/auth/signin?return_to=/community");
  await expect(
    page.getByRole("button", { name: "Start a discussion", exact: true }),
  ).toBeVisible();
  const created = await page.evaluate(async () => {
    const response = await fetch("/api/forum", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: location.origin,
      },
      body: JSON.stringify({
        title: "Moderation browser check",
        body: "A thread for the moderation interface.",
      }),
    });
    return { status: response.status, body: await response.json() };
  });
  expect(created.status).toBe(201);
  const id = created.body.id as string;
  const reply = await request.post(`/api/forum/${id}/replies`, {
    headers: bobHeaders,
    data: { body: "A reply from Bob that the owner can remove." },
  });
  expect(reply.status()).toBe(201);

  await page.goto("/admin");
  const replyRow = page
    .locator(".reply-moderation-row")
    .filter({ hasText: "Bob Reader" })
    .first();
  await expect(replyRow).toBeVisible();
  await replyRow
    .getByRole("button", { name: "Delete reply by Bob Reader" })
    .click();
  await page.getByRole("button", { name: "Delete reply", exact: true }).click();
  await expect(
    page.getByText("A reply from Bob that the owner can remove."),
  ).toHaveCount(0);

  const memberRow = page
    .locator(".member-row")
    .filter({ hasText: "Bob Reader" })
    .first();
  await memberRow
    .getByRole("button", { name: "Suspend Bob Reader", exact: true })
    .click();
  await page.getByLabel("Reason for suspension").fill("Repeated spam");
  await page.getByRole("button", { name: "Suspend member", exact: true }).click();
  await expect(
    page.locator(".member-row").filter({ hasText: "Bob Reader" }),
  ).toContainText("Suspended · Repeated spam");

  const blocked = await request.post(`/api/forum/${id}/replies`, {
    headers: bobHeaders,
    data: { body: "This reply should be refused." },
  });
  expect(blocked.status()).toBe(403);

  await page
    .locator(".member-row")
    .filter({ hasText: "Bob Reader" })
    .getByRole("button", { name: "Restore access for Bob Reader", exact: true })
    .click();
  await expect(
    page.locator(".member-row").filter({ hasText: "Bob Reader" }),
  ).toContainText("Active member");
});
