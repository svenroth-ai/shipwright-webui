/*
 * Spec 119b — the phone's Triage forms really write (FR-01.38,
 * iterate-2026-12-08-6-triage): Snooze from the row, Dismiss from the details
 * with the reason typed there, and focus moves on when the finding leaves.
 */
import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";

import { cleanupProject, type SeededProject } from "../helpers/fixtures";
import { CRIT, HIGH, seedTriageDevices } from "../helpers/triage-devices-fixture";

let seeded: SeededProject[] = [];

test.beforeEach(async ({ request }) => {
  seeded = await seedTriageDevices(request);
});

test.afterEach(async ({ request }) => {
  for (const project of seeded) await cleanupProject(request, project);
});

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

/** Everything the triage writer has stored for the first project. */
function stored(): string {
  const dir = path.join(seeded[0]!.path, ".shipwright");
  return ["triage.jsonl", "triage.outbox.jsonl"]
    .map((name) => {
      try {
        return readFileSync(path.join(dir, name), "utf-8");
      } catch {
        return "";
      }
    })
    .join("\n");
}

test("snooze from the row, then dismiss from the details with the typed reason", { tag: ["@FR-01.38"] }, async ({ page }) => {
  await page.goto("/triage");
  await expect(page.getByTestId(`triage-item-${CRIT}`)).toBeVisible({ timeout: 35_000 });

  await page.getByTestId(`triage-row-${CRIT}-more`).click();
  await page.getByRole("button", { name: "Snooze…" }).click();
  await page.getByTestId("triage-snooze-tomorrow").click();
  await expect(page.getByTestId("triage-open-items").getByTestId(`triage-item-${CRIT}`)).toHaveCount(0, { timeout: 15_000 });
  expect(stored()).toContain("snoozed");

  await page.getByTestId(`triage-item-${HIGH}-title`).click();
  await page.getByTestId("triage-action-reason").fill("covered by the theme rework");
  await page.getByTestId("triage-more").click();
  await page.getByTestId("triage-dismiss").click();
  await expect(page.getByTestId("triage-dismiss-dialog-reason")).toHaveValue("covered by the theme rework");
  await page.getByTestId("triage-dismiss-dialog-confirm").click();
  await expect(page.getByTestId(`triage-item-${HIGH}`)).toHaveCount(0, { timeout: 15_000 });
  await expect(page.getByTestId("triage-detail-modal")).toHaveCount(0);
  expect(stored()).toContain("covered by the theme rework");
});
