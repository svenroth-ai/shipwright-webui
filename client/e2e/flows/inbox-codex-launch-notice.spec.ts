import { expect, test } from "@playwright/test";

// @covers FR-01.74
test("Inbox shows a Codex launch warning and removes it on refresh", async ({ page }) => {
  const detail = "Codex never produced output after launch — the terminal may not have started correctly.";
  let awaiting = true;
  await page.route("**/api/external/inbox", (route) => route.fulfill({
    json: { items: awaiting ? [{
      kind: "codex_watcher",
      taskId: "codex-launch",
      sessionUuid: "42e42592-b6d2-4a82-9b14-9d9f044965f1",
      taskTitle: "Review a draft",
      noticeKind: "launch_confirmation_failed",
      detail,
      bestEffort: true,
    }] : [] },
  }));
  await page.goto("/inbox");
  const card = page.getByTestId("inbox-card-cw-codex-launch");
  await expect(card).toContainText(detail);
  await page.getByTestId("inbox-row-title-cw-codex-launch").click();
  await expect(page.getByRole("dialog").getByText("Launch may have failed", { exact: true })).toBeVisible();
  await expect(page.getByTestId("inbox-question-text-cw-codex-launch")).toContainText(detail);
  awaiting = false;
  await expect(card).toHaveCount(0, { timeout: 15_000 });
});
