/*
 * Spec 126 — tablet Task Detail header and the shared filter-pill look (FR-01.38,
 * iterate-2026-12-16-settings-nav-polish). Real browser: the four-tab tablet header
 * carries Grade · Tests · Serves, the project and the Shiplog link once (not again
 * in the Info tab), a phone keeps them in Info, and the Triage pills are drawn the
 * same at phone, tablet and desktop width.
 */
import { test, expect } from "@playwright/test";
import { ensureProject, makeTaskCwd, deleteTask } from "../helpers/terminal-selection";

const PHONE = { width: 390, height: 844 };
const TABLET = { width: 820, height: 1180 };
const DESKTOP = { width: 1440, height: 900 };

test.describe("tablet task header", { tag: ["@FR-01.38"] }, () => {
  test.use({ hasTouch: true, isMobile: true, viewport: TABLET });

  test("carries the chips, project and Shiplog once; the Info tab does not repeat them", async ({ page, request }) => {
    const project = await ensureProject(request);
    const created = await request.post("/api/external/tasks", {
      data: { title: "tablet header spec 126", cwd: await makeTaskCwd("tablet-head-"), projectId: project.projectId },
    });
    expect(created.ok()).toBeTruthy();
    const taskId = ((await created.json()) as { task: { taskId: string } }).task.taskId;
    try {
      await page.goto(`/tasks/${taskId}`);
      const header = page.getByTestId("task-detail-header");
      await expect(header.getByTestId("mission-instruments")).toBeVisible();
      await expect(header.getByTestId("mission-open-ships-log-header")).toBeVisible();
      // the pill is light with dark text, never white on white
      const log = await header.getByTestId("mission-open-ships-log-header").evaluate((n) => {
        const c = getComputedStyle(n);
        return { bg: c.backgroundColor, color: c.color };
      });
      expect(log).toEqual({ bg: "rgb(255, 255, 255)", color: "rgb(28, 25, 23)" });
      await expect(page.getByTestId("project-chip-trigger"), "no project pill: a task is moved from its menu").toHaveCount(0);
      await page.getByTestId("task-detail-menu-trigger").click();
      await page.getByTestId("task-detail-menu-move-project").click();
      await expect(page.getByTestId("project-chip-popover"), "the task menu still moves a task").toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("project-chip-popover")).toHaveCount(0);
      await expect(page.getByTestId("mission-instruments")).toHaveCount(1);
      await expect(page.getByTestId("mission-open-ships-log")).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    } finally {
      await deleteTask(request, taskId);
    }
  });
});

test.describe("filter pills", { tag: ["@FR-01.38"] }, () => {
  for (const [name, viewport] of [["phone", PHONE], ["tablet", TABLET], ["desktop", DESKTOP]] as const) {
    test(`Triage pills are light with the chosen one dark at ${name} width`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.goto("/triage");
      const pills = page.locator(".triage-tile");
      await expect(pills.first()).toBeVisible();
      const looks = await pills.evaluateAll((nodes) =>
        nodes.map((n) => {
          const c = getComputedStyle(n);
          return { pressed: n.getAttribute("aria-pressed") === "true", bg: c.backgroundColor, color: c.color };
        }),
      );
      for (const look of looks) {
        if (look.pressed) expect(look.bg).toBe("rgb(28, 25, 23)");
        else expect(look.bg).toBe("rgb(255, 255, 255)");
      }
      // keyboard focus is a dark mark inside the light pill (never white on white)
      await page.keyboard.press("Tab");
      const loose = pills.locator("xpath=self::*[@aria-pressed='false']").first();
      await loose.focus();
      await expect(loose).toHaveCSS("outline-color", "rgb(28, 25, 23)");
      await expect(loose).toHaveCSS("outline-style", "solid");
    });
  }
});
