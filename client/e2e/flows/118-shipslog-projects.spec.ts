/*
 * Spec 118 — Ship's Log and Projects as an app (FR-01.38,
 * iterate-2026-12-08-8-shipslog-projects).
 *
 * Logbook: every column starts at the same place in every row at 1440, 820 and
 * 390. Grade card: details only after "Why an A?". Title-bar search filters the
 * iterate specs. Projects on a touch phone: every desktop action is reachable
 * and at least 44px, settings and remove are sheets, typed input survives a
 * rotation, no sideways scroll.
 */
import { test, expect, type Page } from "@playwright/test";
import { cleanupProject, seedProject, setActiveProject, type SeededProject } from "../helpers/fixtures";
import { watchForErrors } from "../helpers/page-errors";
import { measure } from "../helpers/touch-measure";

const DASHBOARD_MD = [
  "# Compliance Dashboard",
  "",
  "Generated: 2026-07-14T12:00:00Z",
  "",
  "## ✅ Control Verdict",
  "",
  "> **Under full control.**",
  "",
  "### Control Grade: **A** (98/100) — Under full control.",
  "",
  "| | Dimension | Signal | Anchor |",
  "|---|-----------|--------|--------|",
  "| ✅ | Requirement traceability | 43/44 FRs covered | ISO/IEC/IEEE 29148 |",
  "| ✅ | Test health | latest full suite 2092/2093 | OpenSSF Scorecard |",
  "| ⚠️ | Security | 1 open high | NIST SSDF |",
  "",
].join("\n");

function event(id: string, day: string, intent: string, summary: string, frs: string[], commit: string): string {
  return JSON.stringify({
    type: "work_completed",
    adr_id: id,
    ts: `2026-07-${day}T12:00:00Z`,
    intent,
    change_type: intent,
    summary,
    commit,
    spec_impact: "none",
    affected_frs: frs,
    tests: { passed: 3, total: 3 },
  });
}

const EVENTS = [
  event("run-118-a", "03", "bug", "Fix", [], ""),
  event("run-118-b", "09", "feature", "A much longer summary that has to wrap onto more than one line in a narrow logbook", ["FR-01.38", "FR-01.59"], "abc1234def"),
  event("run-118-c", "12", "refactor", "Session storage moved", ["FR-1.9"], "9f8e7d6c5b"),
].join("\n");

let project: SeededProject;

test.beforeEach(async ({ page, request }) => {
  project = await seedProject(request, {
    name: "Spec 118 harbour",
    files: {
      ".shipwright/compliance/dashboard.md": DASHBOARD_MD,
      "shipwright_events.jsonl": EVENTS + "\n",
      ".shipwright/planning/01-adopted/spec.md": "# Spec\n",
      ".shipwright/planning/iterate/2026-07-01-anchor-chain.md": "# Anchor\n",
      ".shipwright/planning/iterate/2026-07-02-sail-plan.md": "# Sail\n",
    },
  });
  await setActiveProject(page, project.projectId);
});

test.afterEach(async ({ request }) => {
  await cleanupProject(request, project);
});

/** Console errors and 404 answers, except the org chart a stack without an organisation answers 404. */
function watch(page: Page): () => string[] {
  const errors = watchForErrors(page);
  const missing: string[] = [];
  page.on("response", (r) => {
    const path = new URL(r.url()).pathname;
    if (r.status() === 404 && path !== "/api/org/org-chart") missing.push(`404 ${path}`);
  });
  return () => [...errors.filter((e) => !e.includes("status of 404")), ...missing];
}

async function openLog(page: Page): Promise<void> {
  await page.goto(`/projects/${project.projectId}/log`);
  await expect(page.getByTestId("shipslog-entry-run-118-b")).toBeVisible({ timeout: 15_000 });
}

/** The left edge of each cell, per row; equal rows = aligned columns. */
async function columnEdges(page: Page): Promise<number[][]> {
  return page.locator('[data-testid^="shipslog-entry-"]').evaluateAll((rows) =>
    rows.map((row) => [...row.children].map((c) => Math.round(c.getBoundingClientRect().left))),
  );
}

async function expectAligned(page: Page): Promise<void> {
  const edges = await columnEdges(page);
  expect(edges).toHaveLength(3);
  expect(edges[0]).toHaveLength(7);
  expect(edges[1]).toEqual(edges[0]);
  expect(edges[2]).toEqual(edges[0]);
  // …and no cell sticks out of its row.
  const outside = await page.locator('[data-testid^="shipslog-entry-"]').evaluateAll((rows) =>
    rows.flatMap((row) => {
      const right = row.getBoundingClientRect().right;
      return [...row.children].filter((c) => c.getBoundingClientRect().right > right + 0.5).map((c) => c.className);
    }),
  );
  expect(outside).toEqual([]);
}

async function expectNoSidewaysScroll(page: Page): Promise<void> {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
}

test.describe("desktop", { tag: ["@FR-01.38"] }, () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("columns align, the right column is 392px, details open in place, search filters", async ({ page }) => {
    const problems = watch(page);
    await openLog(page);
    await expectAligned(page);
    const docs = await page.getByTestId("shipslog-docs-panel").boundingBox();
    expect(Math.round(docs!.width)).toBe(392);

    await expect(page.getByTestId("captains-drawer-detail")).toHaveCount(0);
    await page.getByTestId("captains-drawer-why").click();
    await expect(page.getByTestId("captains-drawer-detail")).toContainText("1 open high");
    await expect(page.getByTestId("compliance-detail-modal")).toHaveCount(0);
    await page.getByTestId("captains-drawer-why").click();
    await expect(page.getByTestId("captains-drawer-detail")).toHaveCount(0);

    await page.getByTestId("shipslog-iterate-search-toggle").click();
    await page.getByTestId("shipslog-iterate-search").fill("anchor");
    await expect(page.getByText("2026-07-01-anchor-chain.md")).toBeVisible();
    await expect(page.getByText("2026-07-02-sail-plan.md")).toHaveCount(0);
    expect(problems()).toEqual([]);
  });
});

test.describe("tablet portrait, touch", { tag: ["@FR-01.38"] }, () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 820, height: 1180 } });

  test("columns align and the page scrolls as one column", async ({ page }) => {
    await openLog(page);
    await expectAligned(page);
    await expectNoSidewaysScroll(page);
    const main = await page.locator(".sl-main").boundingBox();
    const docs = await page.getByTestId("shipslog-docs-panel").boundingBox();
    expect(docs!.y).toBeGreaterThanOrEqual(main!.y + main!.height - 1);
    expect(await measure(page, "smallTargets(44)")).toEqual([]);
  });
});

test.describe("phone", { tag: ["@FR-01.38"] }, () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  test("Ship's Log: two-line rows stay aligned, targets are 44px, New is a sheet", async ({ page }) => {
    await openLog(page);
    await expectAligned(page);
    const row = page.getByTestId("shipslog-entry-run-118-c");
    const title = await row.locator(".lb-title").boundingBox();
    const gates = await row.locator(".lb-gates").boundingBox();
    expect(gates!.y).toBeGreaterThanOrEqual(title!.y + title!.height - 1);
    await expect(page.getByTestId("shipslog-promptbox-input")).not.toBeFocused();
    // Turning the phone keeps what was typed.
    await page.getByTestId("shipslog-promptbox-input").fill("typed before turning");
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(page.getByTestId("shipslog-promptbox-input")).toHaveValue("typed before turning");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByTestId("shipslog-promptbox-input").fill("");
    await expectNoSidewaysScroll(page);
    expect(await measure(page, "smallTargets(44)")).toEqual([]);
    expect(await measure(page, "smallText(12)")).toEqual([]);

    // Searching brings the results into view and leaves the title bar where it is.
    await page.getByTestId("shipslog-iterate-search-toggle").tap();
    await page.getByTestId("shipslog-iterate-search").fill("anchor");
    await expect(page.getByText("2026-07-01-anchor-chain.md")).toBeInViewport();
    await expect(page.getByTestId("shipslog-iterate-search")).toBeInViewport();
    await page.getByTestId("shipslog-iterate-search-toggle").tap();

    await page.getByTestId("shipslog-create-trigger").tap();
    await expect(page.getByTestId("shipslog-create-content")).toBeVisible();
    await expect(page.getByTestId("create-menu-register-manually")).toBeVisible();
  });

  test("Projects: a project without a grade offers Grade it, and + opens the wizard", async ({ page, request }) => {
    const plain = await seedProject(request, { name: "Spec 118 ungraded" });
    try {
      await page.goto("/projects");
      const gradeIt = page.getByTestId(`projects-gradeit-${plain.projectId}`);
      await gradeIt.tap();
      await expect(page).toHaveURL(/\/wizard\/grade/);
      await page.goto("/projects");
      await page.getByTestId("projects-create-button").tap();
      await expect(page).toHaveURL(/\/wizard$/);
    } finally {
      await cleanupProject(request, plain);
    }
  });

  test("Projects: open, settings, remove and create are all reachable", async ({ page }) => {
    const problems = watch(page);
    const id = project.projectId;
    await page.goto("/projects");
    const card = page.getByTestId(`projects-card-${id}`);
    await expect(card).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("projects-create-button")).toHaveAccessibleName("Create Project");
    await expectNoSidewaysScroll(page);
    await card.scrollIntoViewIfNeeded();
    expect(await measure(page, "smallTargets(44)")).toEqual([]);
    expect(await measure(page, "smallText(12)")).toEqual([]);

    // Density: the header toggle works by touch.
    const density = page.getByTestId("density-toggle");
    const before = await density.getAttribute("aria-pressed");
    await density.tap();
    await expect(density).not.toHaveAttribute("aria-pressed", before ?? "");
    await density.tap();

    // Settings: a bottom sheet; what was typed survives turning the phone.
    await page.getByTestId(`projects-settings-${id}`).tap();
    const sheet = page.getByTestId("project-settings-dialog");
    await expect(sheet).toBeVisible();
    await expect(sheet).toHaveAttribute("data-detent", "full");
    await page.getByTestId("project-settings-name").fill("Typed before turning");
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(page.getByTestId("project-settings-name")).toHaveValue("Typed before turning");
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await measure(page, "smallFields(16)")).toEqual([]);
    await expect(page.getByTestId("project-settings-save")).toBeInViewport();
    await expect(page.getByTestId(`actions-config-file-${id}`)).toBeAttached();
    await page.getByTestId(`actions-config-reset-${id}`).scrollIntoViewIfNeeded();
    expect(await measure(page, "smallTargets(44)")).toEqual([]);
    await page.getByTestId("project-settings-cancel").tap();
    await expect(sheet).toHaveCount(0);

    // Remove: a half sheet that asks first; Cancel keeps the project.
    await page.getByTestId(`projects-delete-${id}`).tap();
    const remove = page.getByTestId("project-remove-dialog");
    await expect(remove).toHaveAttribute("data-detent", "fit");
    // the whole warning is on screen, not collapsed behind the buttons
    await expect.poll(() => remove.locator(".ps-body").evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(0);
    await expect(page.getByTestId("project-remove-confirm")).toBeInViewport();
    // polled: the sheet is still sliding up when it first counts as visible
    await expect.poll(() => measure(page, "smallTargets(44)")).toEqual([]);
    await page.getByTestId("project-remove-cancel").tap();
    await expect(remove).toHaveCount(0);
    await expect(card).toBeVisible();

    await page.getByTestId(`projects-open-${id}`).tap();
    await expect(page).toHaveURL(new RegExp(`/projects/${id}/log`));
    expect(problems()).toEqual([]);
  });
});
