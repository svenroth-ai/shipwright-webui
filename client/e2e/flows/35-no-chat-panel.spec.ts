/*
 * Spec 35 — Regression guard: the architecture rejects any in-webui chat
 * panel. Scanning a fresh task detail must NOT produce any
 * `[data-testid^="chat-"]` or message-input textbox. If someone
 * re-introduces an inline chat UI inadvertently, this spec fails on PR.
 *
 * ADR-067 (2026-05-03) carve-out: the embedded terminal pane mounts an
 * xterm.js Terminal whose accessibility helper renders a hidden
 * `.xterm-helper-textarea` (used for IME composition and keyboard
 * forwarding into the pty). That element is NOT a chat composer — it
 * has no submit button, no message bubble, no react-state binding to
 * Claude. The selector below excludes it explicitly so the
 * no-chat-composer fence still fires on every OTHER textarea (which
 * would be a real composer regression). The carve-out is named, bounded,
 * and reviewed; do NOT broaden it.
 */

import { test, expect } from "@playwright/test";

import { cleanupTask } from "../helpers/task-fixture";

/** FR-01.86: the guard is only meaningful once the terminal pane is mounted (the page decides the pane after the settings load). */
async function assertNoChatSurface(page: import("@playwright/test").Page): Promise<void> {
  await expect(page.getByTestId("task-detail-page")).toBeVisible();
  await expect(page.getByTestId("task-detail-terminal")).toBeAttached();

  // No chat-*-prefixed testids anywhere.
  await expect(page.locator('[data-testid^="chat-"]')).toHaveCount(0);

  // No `<input role="textbox">` or `<textarea>` used for sending messages.
  // ADR-067 carve-out: xterm's accessibility helper textarea is excluded (see header comment).
  await expect(page.locator("textarea:not(.xterm-helper-textarea)")).toHaveCount(0);
}

test.describe("@smoke No chat panel (architecture guard)", () => {
  for (const setting of [undefined, "terminal"] as const) {
    // @covers FR-01.86
    test(`task detail has no chat-* testids and no message textbox (taskView ${setting ?? "absent"})`, async ({ page, request }) => {
      if (setting) expect((await request.put("/api/settings", { data: { taskView: setting } })).ok()).toBe(true);
      else {
        // The settings API cannot remove a key (PUT merges; null is rejected), so "absent" can only be PROVEN, not forced:
        // on a settings file another spec already wrote taskView into, this case would silently test "terminal" instead.
        const current = (await (await request.get("/api/settings")).json()) as { data: { taskView?: string } };
        test.skip(current.data.taskView !== undefined, `taskView is already stored as "${current.data.taskView}" (the settings API cannot unset it); the absent case needs a fresh settings file`);
        expect(current.data.taskView).toBeUndefined();
      }
      const create = await request.post("/api/external/tasks", {
        data: { title: "no-chat-guard", cwd: "C:/tmp/no-chat" },
      });
      const { task } = (await create.json()) as { task: { taskId: string } };

      try {
        await page.goto(`/tasks/${task.taskId}`);
        await assertNoChatSurface(page);
      } finally {
        await cleanupTask(request, task.taskId);
      }
    });
  }
});
