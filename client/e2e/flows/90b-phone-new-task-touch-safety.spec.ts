/*
 * Spec 90b — Phone new-task modal touch safety (<768px, touch).
 * iterate-2026-06-14-phone-responsive-view (FR-01.39), split out of
 * 90-phone-responsive.spec.ts by iterate-2026-08-15-phone-new-project-test-fix
 * to keep that file under the 300-line bloat budget (it was already at 307
 * lines before this run, with no baseline exception on record).
 *
 * Runs under the `mobile-chromium` Playwright project (Pixel 5: 393px wide,
 * hasTouch + isMobile) alongside 90-phone-responsive.spec.ts (see
 * playwright.config.ts testMatch).
 *
 * Verifies the New Task modal is touch-safe on a phone: inputs stay >=16px
 * (no iOS Safari focus-zoom) and footer buttons are equal-height >=44px
 * touch targets.
 */

import { test, expect } from "@playwright/test";
import { makeTaskCwd, cleanupCwd } from "../helpers/task-fixture";

test.describe("Phone new-task modal touch safety (<768px, touch)", () => {
  test("new-task modal is touch-safe — inputs ≥16px (no iOS focus-zoom) + equal-height ≥44px footer buttons (iterate-2026-06-27)", async ({ page, request }) => {
    // Seed a real project so the create-menu cascade resolves to an action.
    const projectCwd = await makeTaskCwd("phone-touch-e2e-");
    const created = await request.post("/api/projects", {
      data: { name: `phone-touch-${Date.now()}`, path: projectCwd, profile: "default", status: "active" },
    });
    const { data: p } = (await created.json()) as { data: { id: string } };
    try {
      await page.goto("/");
      await expect(page.getByTestId("task-board-page")).toBeVisible();
      await page.getByTestId("create-menu-cascade-trigger").click();
      await page.getByTestId(`create-menu-cascade-project-${p.id}`).press("Enter");
      await page.getByTestId(`create-menu-cascade-action-${p.id}-new-task`).press("Enter");
      await expect(page.getByTestId("new-issue-modal-new-task")).toBeVisible();

      // iOS Safari auto-zooms the page when a focused control computes to
      // <16px. Every text control in the modal must therefore be ≥16px on a
      // phone — otherwise the modal zooms in + clips on the right (the bug).
      // `new-issue-project-select` is deliberately excluded (trg-9435df9d):
      // this modal is scoped via the create-menu cascade, so the picker is
      // replaced by ProjectContextStrip (see #369) and that testid never
      // renders — getByTestId(...).evaluate() would auto-wait to the full
      // 30s timeout instead of failing fast. It carries no zoom risk anyway
      // since it is not a text field a user types into.
      for (const id of ["new-issue-title-input", "new-issue-description-input"]) {
        const fs = await page.getByTestId(id).evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
        expect(fs, `${id} font-size`).toBeGreaterThanOrEqual(16);
      }

      // Footer buttons are equal-height ≥44px touch targets — Launch must not
      // tower over Save to Backlog on a phone (only Launch had min-h before).
      const hSave = (await page.getByTestId("new-issue-save-btn").boundingBox())!.height;
      const hLaunch = (await page.getByTestId("new-issue-launch-btn").boundingBox())!.height;
      expect(hSave, "save height").toBeGreaterThanOrEqual(44);
      expect(hLaunch, "launch height").toBeGreaterThanOrEqual(44);
      expect(Math.abs(hSave - hLaunch), "buttons equal height").toBeLessThanOrEqual(2);
      await page.keyboard.press("Escape");
    } finally {
      await request.delete(`/api/projects/${p.id}`);
      await cleanupCwd(projectCwd);
    }
  });

  // iterate-2026-09-09-phone-touch-targets-plus-cta — Settings + Inbox
  // touch-target findings from the phone audit. Both surfaces build their
  // small action buttons from inline `style` (padding/font-size), not
  // Tailwind — `pointer-coarse:min-h-[44px]` in the className still wins
  // (min-height isn't overridden by a fixed padding), which is what these
  // assert against the real box, not the source.
  // @covers FR-01.38
  test("Settings' actions-config Upload control clears the 44px floor on a coarse pointer", async ({ page, request }) => {
    const projectCwd = await makeTaskCwd("phone-touch-settings-e2e-");
    const created = await request.post("/api/projects", {
      data: { name: `phone-touch-settings-${Date.now()}`, path: projectCwd, profile: "default", status: "active" },
    });
    const { data: p } = (await created.json()) as { data: { id: string } };
    try {
      // A phone shows one Settings card per page (FR-01.38); the Upload control is on the actions card.
      await page.goto("/settings/actions");
      await expect(page.getByTestId("settings-page")).toBeVisible();
      const uploadLabel = page.getByTestId(`actions-config-file-${p.id}`).locator("..");
      const uploadBox = (await uploadLabel.boundingBox())!;
      expect(uploadBox.height, "Upload .json control height").toBeGreaterThanOrEqual(44);
    } finally {
      await request.delete(`/api/projects/${p.id}`);
      await cleanupCwd(projectCwd);
    }
  });

  test("Inbox's empty-state CTA clears the 44px floor on a coarse pointer", async ({ page }) => {
    await page.goto("/inbox");
    const cta = page.getByTestId("inbox-empty-cta");
    // A live install may have real inbox items; the audit's assertion holds
    // regardless (same className on every render), but the box only exists
    // to measure when the empty state is showing.
    if (await cta.count()) {
      const box = (await cta.boundingBox())!;
      expect(box.height, "inbox-empty-cta height").toBeGreaterThanOrEqual(44);
    }
  });
});
