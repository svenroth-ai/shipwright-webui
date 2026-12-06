/*
 * A16c - Ship's-Log Intent view (intent pyramid U9a). Real files on disk at the
 * path the server reads (no API mocking): one project carries
 * `.shipwright/compliance/intent-report.json`, one carries none. Drives the real
 * UI: the Intent entry appears in the Documents panel only for the project with
 * a report, opens the page-one view with the report's own grade line and one
 * table row per capability, and a project without a report shows no entry.
 */

import { test, expect } from "@playwright/test";
import {
  cleanupProject,
  seedProject,
  setActiveProject,
  type SeededProject,
} from "../helpers/fixtures";

const REPORT_PATH = ".shipwright/compliance/intent-report.json";
const GRADE_LINE = "Grade A (92/100), but the cross-check is 121 days old and failed.";

const REPORT = {
  report_version: 1,
  generated: "2026-12-01T10:00:00Z",
  run_id: null,
  applicable: true,
  reason: null,
  product: "Atlas",
  grade: {
    letter: "A", score: 92, gradeable: true, band: "A", verdict: "Under full control.",
    contradicts: true, issues: ["the cross-check is 121 days old and failed"], line: GRADE_LINE,
  },
  cross_check: { state: "checked", last_run: "2026-08-01", age_days: 121, verdict: "fail" },
  capabilities: [
    { id: "CAP-01", name: "Plan work", text: "Plan the work.", declared_status: "confirmed", frs_total: 4, frs_tested: 3, scenarios_total: 2, scenarios_proven: 1, open_gaps: 2, gaps: [] },
    { id: "CAP-02", name: "Ship work", text: "Ship the work.", declared_status: "assumption", frs_total: 1, frs_tested: 1, scenarios_total: 0, scenarios_proven: 0, open_gaps: 1, gaps: [] },
  ],
  scenarios: [
    { id: "SCN-01", text: "A user plans a change.", declared_status: "assumption", frs: ["FR-01.01"], capabilities: ["CAP-01"], proven: false, blocking: ["FR-01.01"] },
  ],
  unassigned: { frs_total: 0, frs_tested: 0, frs: [] },
  summary: { capabilities: 2, capabilities_clear: 0, scenarios: 1, scenarios_proven: 0, frs: 5, frs_tested: 4 },
  page_one: { max_lines: 60, lines: 40 },
};

// @covers FR-01.59
test.describe("A16c - Ship's-Log Intent view", () => {
  let withReport: SeededProject;
  let withoutReport: SeededProject;

  test.beforeEach(async ({ request }) => {
    withReport = await seedProject(request, {
      name: "Atlas Intent",
      files: { [REPORT_PATH]: JSON.stringify(REPORT, null, 2) },
    });
    withoutReport = await seedProject(request, {
      name: "Atlas No Intent",
      files: { ".shipwright/agent_docs/architecture.md": "# Architecture\n" },
    });
  });

  test.afterEach(async ({ request }) => {
    await cleanupProject(request, withReport);
    await cleanupProject(request, withoutReport);
  });

  test("the Intent entry opens the page-one view with the report's own grade line and capability rows", async ({ page }) => {
    await setActiveProject(page, withReport.projectId);
    await page.goto(`/projects/${withReport.projectId}/log`);

    const entry = page.getByTestId("shipslog-intent-entry");
    await expect(entry).toBeVisible({ timeout: 15_000 });
    await entry.click();

    await expect(page.getByTestId("intent-report-dialog")).toBeVisible();
    await expect(page.getByTestId("intent-grade-line")).toHaveText(GRADE_LINE);
    await expect(page.getByTestId("intent-cap-CAP-01")).toContainText("1 of 2");
    await expect(page.getByTestId("intent-cap-CAP-02")).toBeVisible();
    await expect(page.getByTestId("intent-scn-SCN-01")).toContainText("not proven yet");
  });

  test("a project without an intent report shows no Intent entry", async ({ page }) => {
    await setActiveProject(page, withoutReport.projectId);
    await page.goto(`/projects/${withoutReport.projectId}/log`);

    await expect(page.getByTestId("shipslog-docs-panel")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId(`shipslog-doc-.shipwright/agent_docs/architecture.md`)).toBeVisible();
    await expect(page.getByTestId("shipslog-intent-entry")).toHaveCount(0);
  });
});