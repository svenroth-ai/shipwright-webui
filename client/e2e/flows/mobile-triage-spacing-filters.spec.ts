/*
 * Spec — mobile-triage-form-layout (iterate-2026-09-12-mobile-triage-form-layout),
 * AC2-AC4 half: the Triage detail panel, card/section spacing, and
 * filter/sort bar collapse, all on phone viewports.
 *
 * Bug report (translated): on phone viewports the task-creation form's
 * Launch button is pushed almost entirely off-screen (AC1, in
 * mobile-triage-form-layout.spec.ts — split out purely to stay under the
 * 300-line file limit, no behavioral change); the Triage detail panel's
 * action row overflows past the left edge ("Fix now" barely clickable,
 * AC2 below); the Triage card list needs excessive scrolling due to
 * accumulated section spacing (AC3 below); and the filter/sort bar cannot
 * be collapsed to save space (AC4 below).
 *
 * WHY THIS IS AN E2E AND NOT ONLY A UNIT TEST: jsdom has no layout engine,
 * so it cannot measure real bounding boxes, real flex-height allocation, or
 * a real `max-md:` media-query breakpoint taking effect. The unit-level
 * class-fence tests in TriageDetailModal.test.tsx / TriagePage.test.tsx /
 * TriageItemRow.test.tsx pin the
 * classes exist; this spec is what proves the actual rendered geometry.
 */

import { test, expect } from "@playwright/test";
import { writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";

import {
  cleanupProject,
  seedProject,
  setActiveProject,
  type SeededProject,
} from "../helpers/fixtures";

const PHONE_VIEWPORT = { width: 375, height: 667 };
const DESKTOP_VIEWPORT = { width: 1280, height: 800 };

function triageLine(fields: Record<string, unknown>): string {
  return JSON.stringify({
    ts: "2026-09-12T08:00:00Z",
    originalTs: "2026-09-12T08:00:00Z",
    source: "phaseQuality",
    severity: "high",
    kind: "bug",
    detail: "Detail body",
    evidencePath: null,
    runId: null,
    commit: null,
    dedupKey: null,
    status: "triage",
    suggestedPriority: "P1",
    suggestedDomain: "engineering",
    statusBy: null,
    statusReason: null,
    promotedTaskId: null,
    revisitAt: null,
    revisitDue: false,
    amendedBy: null,
    amendedAt: null,
    ...fields,
  });
}

function writeTriageItems(projectPath: string, items: Record<string, unknown>[]): void {
  const dir = path.join(projectPath, ".shipwright");
  mkdirSync(dir, { recursive: true });
  const header = JSON.stringify({ v: 1, schema: "triage", created: "2026-09-12T08:00:00Z" });
  writeFileSync(
    path.join(dir, "triage.jsonl"),
    [header, ...items.map((it) => triageLine({ event: "append", ...it }))].join("\n") + "\n",
    "utf-8",
  );
}

// @covers FR-01.30
test.describe("Mobile Triage / detail panel & spacing", () => {
  let project: SeededProject;

  test.beforeEach(async ({ page, request }) => {
    project = await seedProject(request, { name: `mobile-triage-layout-${Date.now()}` });
    await setActiveProject(page, project.projectId);
  });

  test.afterEach(async ({ request }) => {
    await cleanupProject(request, project);
  });

  // --- AC2 — Triage detail panel action row --------------------------------
  test.describe("AC2 — Triage detail action buttons", () => {
    test.beforeEach(async () => {
      writeTriageItems(project.path, [
        { id: "trg-mtfl0001", title: "Action row overflow repro", dedupKey: "e2e:mtfl:1" },
      ]);
    });

    // @covers FR-01.38
    test("the action buttons and the More list are fully within the details/viewport at 375px", async ({ page }) => {
      await page.setViewportSize(PHONE_VIEWPORT);
      await page.goto("/triage");
      const card = page.getByTestId("triage-item-trg-mtfl0001");
      await expect(card).toBeVisible({ timeout: 35_000 });
      await page.getByTestId("triage-item-trg-mtfl0001-title").click();

      const dialog = page.getByTestId("triage-detail-modal");
      await expect(dialog).toBeVisible();
      const dialogBox = await dialog.boundingBox();
      expect(dialogBox).not.toBeNull();

      // FR-01.38: a phone shows "More" and "Fix now"; More lists the rest.
      for (const testId of ["triage-fix-now", "triage-more"]) {
        const btn = dialog.getByTestId(testId);
        // The dialog body is independently vertically scrollable
        // (overflow-y-auto) and was never part of this bug report — only
        // horizontal clipping was. Scroll each button into view before
        // measuring, same as AC1's "More options expanded" reachability
        // check, rather than asserting all four sit on-screen at once.
        await btn.scrollIntoViewIfNeeded();
        await expect(btn).toBeVisible();
        const box = await btn.boundingBox();
        expect(box, `${testId} must have a bounding box`).not.toBeNull();
        // Fully inside the dialog's own box — the original bug clipped
        // "Fix now" past the dialog's LEFT edge (negative offset relative
        // to the dialog), not just the page viewport.
        expect(box!.x, `${testId} left edge must be inside the dialog`).toBeGreaterThanOrEqual(dialogBox!.x - 1);
        expect(
          box!.x + box!.width,
          `${testId} right edge must be inside the dialog`,
        ).toBeLessThanOrEqual(dialogBox!.x + dialogBox!.width + 1);
        // And inside the actual page viewport (both edges — external
        // code-review finding: the dialog-relative check alone would still
        // pass if the whole dialog were shifted past the right edge).
        expect(box!.x, `${testId} left edge must be within the page viewport`).toBeGreaterThanOrEqual(0);
        expect(
          box!.x + box!.width,
          `${testId} right edge must be within the page viewport`,
        ).toBeLessThanOrEqual(PHONE_VIEWPORT.width);
        await expect(btn).toBeInViewport();
        // AC2 says each button must be CLICKABLE, not merely visible —
        // `{ trial: true }` runs Playwright's actionability pipeline
        // (visible, stable, receives pointer events, not obscured) without
        // dispatching the click (PR-review preflight finding).
        await btn.click({ trial: true });
      }
      await dialog.getByTestId("triage-more").click();
      for (const testId of ["triage-promote", "triage-snooze", "triage-dismiss", "triage-edit-toggle"]) {
        const entry = page.getByTestId(testId);
        await expect(entry).toBeInViewport({ ratio: 1 });
        await entry.click({ trial: true });
      }
    });
  });

  // --- AC3 — Triage card/section spacing on phone --------------------------
  test.describe("AC3 — Triage section spacing", () => {
    test.beforeEach(async () => {
      writeTriageItems(project.path, [
        { id: "trg-mtfl0010", title: "Item one", dedupKey: "e2e:mtfl:10" },
        { id: "trg-mtfl0011", title: "Item two", dedupKey: "e2e:mtfl:11" },
        { id: "trg-mtfl0012", title: "Item three", dedupKey: "e2e:mtfl:12" },
      ]);
    });

    // @covers FR-01.38
    test("phone (<768px): lanes sit 24px apart and rows are separate bars 6px apart inside a lane", async ({ page }) => {
      await page.setViewportSize(PHONE_VIEWPORT);
      await page.goto("/triage");
      const section = page.getByTestId(`triage-group-project:${project.projectId}`);
      await expect(section).toBeVisible({ timeout: 35_000 });
      // gap-9 max-md:gap-6 on the lane list -> 24px at <768px.
      const gap = await page
        .getByTestId("triage-open-items")
        .evaluate((el) => parseFloat(getComputedStyle(el).rowGap));
      expect(gap).toBeCloseTo(24, 0);
      // Rows are separate bars inside the lane: 6px between them (gap-1.5).
      const rows = section.getByRole("listitem");
      const firstBox = await rows.nth(0).boundingBox();
      const secondBox = await rows.nth(1).boundingBox();
      expect(firstBox).not.toBeNull();
      expect(secondBox).not.toBeNull();
      expect(secondBox!.y - (firstBox!.y + firstBox!.height)).toBeCloseTo(6, 0);
    });

    // @covers FR-01.38
    test("desktop (>=768px): lanes sit 36px apart", async ({ page }) => {
      await page.setViewportSize(DESKTOP_VIEWPORT);
      await page.goto("/triage");
      await expect(page.getByTestId(`triage-group-project:${project.projectId}`)).toBeVisible({ timeout: 35_000 });
      const gap = await page
        .getByTestId("triage-open-items")
        .evaluate((el) => parseFloat(getComputedStyle(el).rowGap));
      expect(gap).toBeCloseTo(36, 0);
    });
  });

  // --- AC4 — Filter / group / sort menus on phone --------------------------
  test.describe("AC4 — Toolbar menus fit a phone", () => {
    test.beforeEach(async () => {
      writeTriageItems(project.path, [
        { id: "trg-mtfl0020", title: "Menu probe", dedupKey: "e2e:mtfl:20" },
      ]);
    });

    // @covers FR-01.30
    test("phone (<768px): the view sheet and its filters lie fully inside the viewport", async ({ page }) => {
      await page.setViewportSize(PHONE_VIEWPORT);
      await page.goto("/triage");
      // FR-01.38: a phone has one "View and filters" button and a sheet.
      const trigger = page.getByTestId("triage-view-button");
      await expect(trigger).toBeVisible({ timeout: 35_000 });
      await trigger.click();
      const item = page.getByTestId("triage-filter-severities-medium");
      await expect(item).toBeVisible();
      const box = await item.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(PHONE_VIEWPORT.width);
    });
  });
});
