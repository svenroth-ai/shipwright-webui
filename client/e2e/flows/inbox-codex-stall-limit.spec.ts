import { expect, test } from "@playwright/test";

// @covers FR-01.74/AC11
test("Inbox shows the Codex reminder limit and clears it when the notice resolves", async ({ page }) => {
  const detail = "The task is still quiet after two automatic reminders. Check its terminal when you can.";
  let quiet = true;
  await page.route("**/api/external/inbox", (route) => route.fulfill({
    json: { items: quiet ? [{
      kind: "codex_watcher",
      taskId: "bounded-codex",
      sessionUuid: "42e42592-b6d2-4a82-9b14-9d9f044965f1",
      taskTitle: "Reconcile invoice totals",
      noticeKind: "nudge_limit_reached",
      detail,
      bestEffort: true,
    }] : [] },
  }));
  await page.goto("/inbox");
  const card = page.getByTestId("inbox-card-cw-bounded-codex");
  await expect(card).toContainText(detail);
  await page.getByTestId("inbox-row-title-cw-bounded-codex").click();
  await expect(page.getByRole("dialog").getByText("Needs a status check", { exact: true })).toBeVisible();
  await expect(page.getByTestId("inbox-question-text-cw-bounded-codex")).toContainText(detail);
  quiet = false;
  await expect(card).toHaveCount(0);
});
