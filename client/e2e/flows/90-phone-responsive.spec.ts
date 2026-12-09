/*
 * Spec 90 — Phone responsive view (<768px, touch).
 * iterate-2026-06-14-phone-responsive-view (FR-01.39).
 *
 * Runs under the `mobile-chromium` Playwright project (Pixel 5: 393px wide,
 * hasTouch + isMobile) — the desktop `chromium` project ignores this file
 * (see playwright.config.ts testMatch, shared with the other mobile-chromium
 * specs, incl. 90b-phone-new-task-touch-safety.spec.ts and
 * 90c-phone-up-band-guard.spec.ts, both split out of this file to stay under
 * the 300-line bloat budget — see 90b-phone-new-task-touch-safety.spec.ts and
 * 90c-phone-up-band-guard.spec.ts headers for provenance). The first test
 * PROVES the harness really is a coarse-pointer phone (plan-review C1) so the
 * later key-bar / touch assertions can't pass for the wrong reason.
 *
 * Verifies in a real touch browser:
 *   - No horizontal PAGE overflow on the daily-driver routes at phone width.
 *   - Navigation (bottom tab bar) is covered by 113-mobile-shell.spec.ts.
 *   - The embedded terminal shows the on-screen key bar on touch (AC-3).
 *   - List Phase column hidden + Projects table scrolls in-card (AC-5).
 *   - A modal fits the phone viewport (AC-4).
 *
 * The up-band guard (≥768px → sidebar, not the tab bar, L3) lives in
 * 90c-phone-up-band-guard.spec.ts. Component-level coverage (hooks, key
 * mapping, tab bar, role-gating) lives in the vitest specs; this proves
 * the real CSS + router + breakpoints + touch media behave at an actual
 * phone viewport.
 */

import { test, expect, type Page } from "@playwright/test";
import { createTask, cleanupTask, makeTaskCwd, cleanupCwd } from "../helpers/task-fixture";
import { cleanupProject, cleanupTaskCwd, seedProject, seedTask, type SeededTask } from "../helpers/fixtures";

async function pageOverflowPx(page: Page): Promise<number> {
  return page.evaluate(() => {
    const el = document.documentElement;
    return el.scrollWidth - el.clientWidth;
  });
}

test.describe("Phone responsive (<768px, touch)", () => {
  // @covers FR-01.38
  test("harness IS a coarse-pointer phone viewport (gate proof — plan-review C1)", async ({ page }) => {
    await page.goto("/");
    const gate = await page.evaluate(() => ({
      coarse: window.matchMedia("(pointer: coarse)").matches,
      phone: window.matchMedia("(max-width: 767px)").matches,
    }));
    expect(gate.coarse).toBe(true);
    expect(gate.phone).toBe(true);
  });

  for (const path of ["/", "/projects", "/inbox", "/triage", "/settings", "/diagnostics"]) {
    // @covers FR-01.38
    test(`no horizontal page overflow at ${path}`, async ({ page }) => {
      await page.goto(path);
      await expect(page.locator("main")).toBeVisible();
      expect(await pageOverflowPx(page)).toBeLessThanOrEqual(1);
    });
  }

  // @covers FR-01.38
  // iterate-2026-12-08-1-board-phone: the title-bar filter menus moved into the
  // phone's filter sheet, so this asserts the sheet instead of the funnel menu.
  // @covers FR-01.38
  test("project dropdown is the app bar's lead; the status filter lives in the filter sheet (AC-1/AC-2)", async ({ page, request }) => {
    const project = await seedProject(request, { name: "phone-filter" });
    let task: SeededTask | undefined;
    try {
      task = await seedTask(request, { projectId: project.projectId, title: "phone-filter-task" });
      await page.goto("/");
      // AC-1: one project dropdown, in the title bar itself (no second bar above it).
      await expect(page.getByTestId("task-board-header").getByTestId("project-filter-dropdown")).toBeVisible();
      await expect(page.getByTestId("project-filter-dropdown")).toHaveCount(1);
      // AC-2: no pill row and no header funnel; the filter button opens the sheet.
      await expect(page.getByTestId("board-filter-status")).toHaveCount(0);
      await expect(page.getByTestId("board-filter-menu-trigger")).toHaveCount(0);
      await page.getByTestId("phone-board-filter").click();
      // Picking a status keeps the sheet open (multi-select).
      await page.getByTestId("filter-sheet-session-active").click();
      await expect(page.getByTestId("board-filter-sheet")).toBeVisible();
      await page.getByTestId("filter-sheet-done").click();
      // the button marks that a filter is on (the old dot element is gone)
      await expect(page.getByTestId("phone-board-filter")).toHaveAttribute("data-active", "true");
    } finally {
      await cleanupTaskCwd(request, task);
      await cleanupProject(request, project);
    }
  });

  // @covers FR-01.38
  test("app-bar project dropdown is content-width, NOT the full bar (phone-header-polish #3)", async ({ page, request }) => {
    const project = await seedProject(request, { name: "phone-dropdown" });
    try {
      await page.goto("/");
    const bar = page.getByTestId("task-board-header");
    const dd = bar.getByTestId("project-filter-dropdown");
    await expect(dd).toBeVisible();
    const barW = (await bar.boundingBox())!.width;
    const ddW = (await dd.boundingBox())!.width;
    // Narrower than the bar (leaves room for create + search) and within the 60vw cap.
    expect(ddW).toBeLessThan(barW * 0.72);
      expect(ddW).toBeLessThanOrEqual(page.viewportSize()!.width * 0.6 + 2);
    } finally {
      await cleanupProject(request, project);
    }
  });

  // @covers FR-01.38
  test("phone '+ New' drills project → actions in ONE downward popup, no off-screen overflow (phone-header-polish #1)", async ({ page, request }) => {
    // Seed a real (non-synthesized) project so the All-Projects create menu shows.
    const suffix = Date.now();
    const projectCwd = await makeTaskCwd("phone-new-e2e-");
    const created = await request.post("/api/projects", {
      data: { name: `phone-new-${suffix}`, path: projectCwd, profile: "default", status: "active" },
    });
    const { data: p } = (await created.json()) as { data: { id: string } };
    try {
      await page.goto("/");
      await expect(page.getByTestId("task-board-page")).toBeVisible();
      const trigger = page.getByTestId("create-menu-cascade-trigger");
      await expect(trigger).toBeVisible();
      await trigger.click();
      // Level 1: the project row (no side submenu chevron-fly-out).
      const projRow = page.getByTestId(`create-menu-cascade-project-${p.id}`);
      await expect(projRow).toBeVisible();
      // Drill in — actions REPLACE the project list in the same popup (Enter:
      // a pointer click on a portalled item is intercepted in headless Chrome).
      await projRow.press("Enter");
      const action = page.getByTestId(`create-menu-cascade-action-${p.id}-new-task`);
      await expect(action).toBeVisible();
      await expect(page.getByTestId("create-menu-phone-back")).toBeVisible();
      // The drill-down stays on-screen — no horizontal page overflow (the bug).
      expect(await pageOverflowPx(page)).toBeLessThanOrEqual(1);
      // Selecting an action opens the modal scoped to the chosen project.
      await action.press("Enter");
      await expect(page.getByTestId("new-issue-modal-new-task")).toBeVisible();
      await expect(page.getByTestId("project-context-strip")).toBeVisible();
      await expect(page.getByTestId("project-context-name")).toHaveText(`phone-new-${suffix}`);
      await page.keyboard.press("Escape");
    } finally {
      await request.delete(`/api/projects/${p.id}`);
      await cleanupCwd(projectCwd);
    }
  });

  // @covers FR-01.38
  test("list view is a list of rows at phone width; no page overflow (AC-5)", async ({ page, request }) => {
    const project = await seedProject(request, { name: "phone-list" });
    let task: SeededTask | undefined;
    try {
      task = await seedTask(request, { projectId: project.projectId, title: "phone-list-task" });
      await page.goto("/");
      // The view switch is in the filter sheet on a phone (iterate-2026-12-08-1-board-phone).
      await page.getByTestId("phone-board-filter").click();
      await page.getByTestId("filter-sheet-view").getByRole("radio", { name: "List" }).click();
      await page.getByTestId("filter-sheet-done").click();
      // a phone has rows, not the table with its column headers
      await expect(page.getByTestId(`task-list-row-${task.taskId}`)).toBeVisible();
      await expect(page.getByTestId("task-list-header-state")).toHaveCount(0);
      expect(await pageOverflowPx(page)).toBeLessThanOrEqual(1);
    } finally {
      await cleanupTaskCwd(request, task);
      await cleanupProject(request, project);
    }
  });

  // @covers FR-01.38
  test("projects table does not widen the page (scrolls in-card) (AC-5)", async ({ page }) => {
    await page.goto("/projects");
    await expect(page.locator("main")).toBeVisible();
    expect(await pageOverflowPx(page)).toBeLessThanOrEqual(1);
  });

  // @covers FR-01.38
  test("embedded terminal shows the on-screen key bar on touch (AC-3)", async ({ page, request }) => {
    const cwd = await makeTaskCwd();
    const taskId = await createTask(request, cwd, "phone-terminal-keys");
    try {
      await page.goto(`/tasks/${taskId}`);
      await expect(page.getByTestId("task-detail-page")).toBeVisible();
      // Compact detail flattens the former Session + inner-tab hierarchy.
      await page.getByTestId("pane-tab-terminal").click();
      await expect(page.getByTestId("terminal-key-bar")).toBeVisible();
      for (const id of ["esc", "tab", "ctrlc", "up", "down", "left", "right", "enter"]) {
        await expect(page.getByTestId(`terminal-key-${id}`)).toBeVisible();
      }
      // The ⌨ summon-keyboard affordance is present too.
      await expect(page.getByTestId("terminal-key-keyboard")).toBeVisible();
      // AC-2 (iterate-2026-06-20) — keys now carry a visible border + a white
      // glyph for legibility on the dark bar (previously borderless +
      // grey-on-dark). Compare the glyph colour against the browser's OWN
      // computed `white` so the assertion is agnostic to the colour-space
      // serialisation (Tailwind 4 emits oklab(), not rgb()).
      const probeWhite = await page.evaluate(() => {
        const el = document.createElement("span");
        el.style.color = "white";
        document.body.appendChild(el);
        const c = getComputedStyle(el).color;
        el.remove();
        return c;
      });
      const keyStyle = await page
        .getByTestId("terminal-key-esc")
        .evaluate((el) => {
          const s = getComputedStyle(el);
          return { borderTopWidth: s.borderTopWidth, color: s.color };
        });
      expect(parseFloat(keyStyle.borderTopWidth)).toBeGreaterThan(0); // border now present
      expect(keyStyle.color).toBe(probeWhite); // white glyph
    } finally {
      await cleanupTask(request, taskId);
      await cleanupCwd(cwd);
    }
  });

  // @covers FR-01.38
  test("task-detail header is condensed on a phone — breadcrumb + meta sub-line hidden (iterate-2026-06-20 AC-1)", async ({ page, request }) => {
    const cwd = await makeTaskCwd();
    const taskId = await createTask(request, cwd, "phone-header-condense");
    try {
      await page.goto(`/tasks/${taskId}`);
      await expect(page.getByTestId("task-detail-header")).toBeVisible();
      // Condensed: the breadcrumb + the Started…/last-event/model meta sub-line
      // are dropped on a phone to give the terminal pane more vertical room.
      await expect(page.getByTestId("task-detail-breadcrumb")).toHaveCount(0);
      await expect(page.getByTestId("task-detail-subline")).toHaveCount(0);
      // The title row stays (the orientation anchor) — and everything still
      // reachable: the ⋮ menu (debug → session metadata) is present.
      await expect(page.getByTestId("task-detail-title-row")).toBeVisible();
      await expect(page.getByTestId("task-detail-menu-trigger")).toBeVisible();
      // The header must not introduce horizontal page overflow at phone width.
      expect(await pageOverflowPx(page)).toBeLessThanOrEqual(1);
    } finally {
      await cleanupTask(request, taskId);
      await cleanupCwd(cwd);
    }
  });

  // @covers FR-01.38
  test("a modal fits the phone viewport, no page overflow (AC-4)", async ({ page }) => {
    // The Projects "Create Project" wizard is the deterministically-openable
    // modal on an empty isolated stack (the board create-menu needs a project).
    // The 4 task modals share the same fixed + max-w[9x vw] clamp pattern
    // (unit-covered); this proves a real Radix dialog fits at 393px.
    await page.goto("/projects");
    await page.getByTestId("projects-create-button").click();
    const dialog = page.getByTestId("intent-wizard");
    await expect(dialog).toBeVisible();
    expect(await pageOverflowPx(page)).toBeLessThanOrEqual(1);
  });
});
