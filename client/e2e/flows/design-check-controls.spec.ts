/*
 * Design check, package A (controls) — real-browser proof (FR-01.38,
 * iterate-2026-12-17-design-check-controls).
 *
 *   A5  every visible icon-only button on Board, Triage, Projects, Ship's Log,
 *       Task and Settings / Task states has an accessible name AND shows the
 *       shared tooltip on hover; an active filter names its value; Escape
 *       dismisses it; no double native title.
 *   A3  the file tree footer is one line, label left, switch right.
 *   A6  Launch has the primary teal, hover included.
 *   A7  title-bar tools: boxed, same border, same height.
 *   C3  "Jump to" opens the command palette and gives focus back.
 */
import { test, expect, type Page } from "@playwright/test";

import { cleanupBoard, seedBoard, type BoardFixture } from "../helpers/board-fixture";
import { cleanupProject } from "../helpers/fixtures";
import { seedTriageDevices } from "../helpers/triage-devices-fixture";

test.use({ viewport: { width: 1440, height: 900 } });

/** Visible icon-only controls: no visible words. Tags each with data-audit so it can be hovered one by one. */
async function auditIconOnly(page: Page): Promise<{ named: string[]; unnamed: string[] }> {
  return await page.evaluate(() => {
    const words = (node: Node): string => {
      if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? "";
      if (!(node instanceof HTMLElement)) return "";
      if (node.classList.contains("sr-only") || node.getAttribute("aria-hidden") === "true") return "";
      if (getComputedStyle(node).display === "none") return "";
      return Array.from(node.childNodes).map(words).join("");
    };
    const named: string[] = [];
    const unnamed: string[] = [];
    const seen = new Set<string>();
    document.querySelectorAll<HTMLElement>('button, [role="button"], a[href]').forEach((el, i) => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      if (r.width < 4 || r.height < 4 || cs.visibility === "hidden" || cs.display === "none" || el.closest(".xterm, [data-no-tooltip], [inert], [aria-hidden='true']")) return;
      if (words(el).trim() !== "") return;
      const name = el.getAttribute("data-tooltip") ?? el.getAttribute("aria-label") ?? "";
      if (!name.trim()) { unnamed.push(el.outerHTML.slice(0, 140)); return; }
      if (seen.has(name)) return;
      seen.add(name);
      el.setAttribute("data-audit", String(i));
      named.push(name);
    });
    return { named, unnamed };
  });
}

async function everyIconOnlyShowsItsName(page: Page, where: string): Promise<void> {
  const { named, unnamed } = await auditIconOnly(page);
  expect(unnamed, `${where}: icon-only controls without an accessible name`).toEqual([]);
  expect(named.length, `${where}: found icon-only controls`).toBeGreaterThan(0);
  const missing: string[] = [];
  for (const name of named) {
    const index = await page.locator("[data-audit]").evaluateAll((nodes, n) => {
      const hit = nodes.find((x) => ((x as HTMLElement).getAttribute("data-tooltip") ?? (x as HTMLElement).getAttribute("aria-label")) === n);
      return hit ? hit.getAttribute("data-audit") : null;
    }, name);
    if (index === null) continue;
    const button = page.locator(`[data-audit="${index}"]`);
    await page.mouse.move(2, 2);
    await button.hover({ timeout: 4000 }).catch(() => undefined);
    const tip = page.getByTestId("icon-tooltip");
    const shown = await tip.waitFor({ state: "visible", timeout: 1500 }).then(() => true, () => false);
    if (!shown || (await tip.textContent())?.trim() !== name) missing.push(name);
    expect(await button.getAttribute("title"), `${where}: ${name} keeps no native title`).toBeNull();
  }
  expect(missing, `${where}: icon-only controls that show no tooltip`).toEqual([]);
}

test.describe("A5 hover text for icon-only buttons", { tag: ["@FR-01.38"] }, () => {
  let board: BoardFixture | undefined;
  test.afterEach(async ({ request }) => { await cleanupBoard(request, board); board = undefined; });

  test("Board: every icon-only control names itself; an active filter names its value; Escape dismisses", async ({ page, request }) => {
    board = await seedBoard(page, request, "Tooltip board");
    await page.goto("/");
    await expect(page.getByTestId("view-toggle-root")).toBeVisible({ timeout: 35_000 });
    await everyIconOnlyShowsItsName(page, "Board");

    // an active filter names its value ("Task state: Paused")
    await page.getByTestId("board-task-state-filter-trigger").click();
    const first = page.locator('[data-testid^="board-task-state-filter-item-"]').first();
    const label = (await first.locator("span.flex-1").textContent())!.trim();
    await first.click();
    await page.keyboard.press("Escape");
    await page.mouse.move(2, 2);
    await page.getByTestId("board-task-state-filter-trigger").hover();
    await expect(page.getByTestId("icon-tooltip")).toHaveText(`Task state: ${label}`);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("icon-tooltip")).toHaveCount(0);
  });

  test("a control whose label the narrow title bar hides still gets its tooltip", async ({ page, request }) => {
    board = await seedBoard(page, request, "Narrow bar");
    await page.setViewportSize({ width: 1100, height: 900 });
    await page.goto("/");
    const seg = page.getByTestId("view-toggle-board");
    await expect(seg).toBeVisible({ timeout: 35_000 });
    // narrow the bar until the header fit level hides the words (the level depends on the content, not a fixed width)
    let hidden = false;
    for (const width of [1000, 900, 820, 760, 700, 640, 600]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(250);
      if (!(await seg.locator(".view-toggle-label").isVisible())) { hidden = true; break; }
    }
    expect(hidden, "some width hides the Board / List words").toBe(true);
    await seg.hover();
    await expect(page.getByTestId("icon-tooltip")).toHaveText("Board");
    const create = page.getByTestId("create-menu-primary");
    if (await create.isVisible()) {
      await create.hover();
      await expect(page.getByTestId("icon-tooltip")).toHaveText(/new/i);
    }
  });

  test("keyboard focus shows the tooltip at once and opening a menu does not break its trigger", async ({ page, request }) => {
    board = await seedBoard(page, request, "Tooltip keys");
    await page.goto("/");
    const trigger = page.getByTestId("board-filter-menu-trigger");
    await expect(trigger).toBeVisible({ timeout: 35_000 });
    await page.getByTestId("view-toggle-board").focus();
    await page.keyboard.press("Tab");
    await expect(trigger).toBeFocused();
    await expect(page.getByTestId("icon-tooltip")).toHaveText("Filter by session state");
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("board-filter-menu")).toBeVisible();
    await expect(page.getByTestId("icon-tooltip")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(trigger).toBeFocused();
  });

  test("Triage, Projects, Ship's Log, Task and Settings / Task states", async ({ page, request }) => {
    const triage = await seedTriageDevices(request);
    try {
      board = await seedBoard(page, request, "Tooltip pages");
      await page.goto("/triage");
      await expect(page.getByTestId("triage-filter-menu-trigger")).toBeVisible({ timeout: 35_000 });
      await everyIconOnlyShowsItsName(page, "Triage");
      await page.goto("/projects");
      await expect(page.locator("main")).toBeVisible();
      await page.waitForTimeout(600);
      await everyIconOnlyShowsItsName(page, "Projects");
      await page.goto(`/projects/${board.project.projectId}/log`);
      await page.waitForTimeout(600);
      await everyIconOnlyShowsItsName(page, "Ship's Log");
      await page.goto(`/tasks/${board.task.taskId}`);
      await page.waitForTimeout(1200);
      await everyIconOnlyShowsItsName(page, "Task");
      await page.goto("/settings/task-states");
      await page.waitForTimeout(600);
      await everyIconOnlyShowsItsName(page, "Settings / Task states");
    } finally {
      for (const p of triage) await cleanupProject(request, p);
    }
  });
});

test.describe("A6 one colour, A7 boxed tools, A3 footer, C3 Jump to", { tag: ["@FR-01.38"] }, () => {
  let board: BoardFixture | undefined;
  test.afterEach(async ({ request }) => { await cleanupBoard(request, board); board = undefined; });

  test("Launch is the primary teal, hover included", async ({ page, request }) => {
    board = await seedBoard(page, request, "Teal launch");
    await page.goto("/?view=list");
    const launch = page.getByTestId("terminal-launch-solid-launch").first();
    await expect(launch).toBeVisible({ timeout: 35_000 });
    await expect(launch).toHaveCSS("background-color", "rgb(14, 122, 107)");
    await launch.hover();
    await expect(launch).toHaveCSS("background-color", "rgb(11, 99, 85)");
  });

  test("title-bar tools are boxed with the same border and the same height", async ({ page, request }) => {
    board = await seedBoard(page, request, "Boxed tools");
    await page.goto("/");
    await expect(page.getByTestId("density-toggle")).toBeVisible({ timeout: 35_000 });
    const ids = ["board-filter-menu-trigger", "board-task-state-filter-trigger", "board-tag-filter-trigger", "density-toggle", "plain-claude-button", "project-filter-dropdown"];
    const seen: { id: string; h: number; border: string }[] = [];
    for (const id of ids) {
      const el = page.getByTestId(id).first();
      if (!(await el.isVisible())) continue;
      const box = (await el.boundingBox())!;
      const border = await el.evaluate((n) => { const s = getComputedStyle(n); return `${s.borderTopWidth} ${s.borderTopStyle} ${s.borderTopColor}`; });
      seen.push({ id, h: Math.round(box.height), border });
    }
    expect(seen.length).toBeGreaterThanOrEqual(5);
    for (const s of seen) {
      expect(s.h, `${s.id} height`).toBe(36);
      expect(s.border, `${s.id} border`).toBe(seen[0]!.border);
      expect(s.border, `${s.id} is boxed`).toMatch(/^[1-9]/);
    }
  });

  test("the file tree footer is one line: label left, switch right, no saved-per-project note", async ({ page, request }) => {
    board = await seedBoard(page, request, "Footer");
    await page.goto(`/tasks/${board.task.taskId}`);
    const foot = page.getByTestId("folder-tree-show-ignored-label");
    await expect(foot).toBeVisible({ timeout: 35_000 });
    await expect(page.getByText(/saved per project/i)).toHaveCount(0);
    const f = (await foot.boundingBox())!;
    const label = (await foot.locator("span").first().boundingBox())!;
    const sw = (await page.getByTestId("folder-tree-show-ignored-toggle").boundingBox())!;
    expect(label.height, "label is one line").toBeLessThan(24);
    expect(label.x).toBeLessThan(sw.x);
    expect(sw.x + sw.width).toBeLessThanOrEqual(f.x + f.width + 1);
    expect(Math.abs(label.y + label.height / 2 - (sw.y + sw.height / 2))).toBeLessThanOrEqual(4);
  });

  test("Jump to opens the command palette and gives focus back when it closes", async ({ page, request }) => {
    board = await seedBoard(page, request, "Jump");
    await page.goto("/");
    const jump = page.getByTestId("sidebar-jump-to");
    await expect(jump).toBeVisible({ timeout: 35_000 });
    await expect(jump).toContainText("Jump to");
    await expect(jump.locator("kbd")).toHaveText(/^(Ctrl\+K|⌘K)$/);
    const above = await page.evaluate(() => {
      const j = document.querySelector('[data-testid="sidebar-jump-to"]')!.getBoundingClientRect();
      const t = Array.from(document.querySelectorAll('nav[aria-label="Primary"] a')).find((a) => a.textContent?.includes("Task Board"))!.getBoundingClientRect();
      return j.bottom <= t.top;
    });
    expect(above).toBe(true);
    await jump.click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(jump).toBeFocused();
    // collapsed rail: hidden
    await page.getByRole("button", { name: "Collapse sidebar" }).click();
    await expect(page.getByTestId("sidebar-jump-to")).toHaveCount(0);
  });
});
