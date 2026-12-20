/*
 * terminal-take-over.spec.ts — FR-01.28 (iterate-2026-12-20-terminal-take-over).
 *
 * Two browser contexts on ONE task's terminal: the second one is read-only, presses
 * "Take over here", and the roles swap without a reload or reconnect. The pty is
 * real, so what is typed is checked where it lands: in the xterm buffer of BOTH
 * pages (the pty echoes to every attached tab).
 *
 * Traps this spec respects (see memory notes): wait for the first WS `ready` before
 * acting, and the read-only notice only arms 1500 ms after `ready`.
 */

import { cleanupProject, seedLocalStorage, seedProject, setActiveProject, type SeededProject } from "../helpers/fixtures";
import { test, expect, type Page } from "@playwright/test";
import os from "node:os";
import path from "node:path";
import fs from "node:fs/promises";

let project: SeededProject;

async function bufferText(page: Page): Promise<string> {
  return page.evaluate(() => {
    const t = (window as unknown as {
      __embeddedTerminal?: { buffer: { active: { length: number; getLine(y: number): { translateToString(r?: boolean): string } | undefined } } } | null;
    }).__embeddedTerminal;
    if (!t) return "";
    const b = t.buffer.active;
    const rows: string[] = [];
    for (let y = 0; y < b.length; y++) rows.push(b.getLine(y)?.translateToString(true) ?? "");
    return rows.join("\n");
  });
}

async function typeLine(page: Page, text: string): Promise<void> {
  await page.getByTestId("embedded-terminal-canvas").click();
  await page.keyboard.insertText(text);
  await page.keyboard.press("Enter");
}

const roleOf = (page: Page) => page.getByTestId("embedded-terminal");

async function openPage(page: Page, taskId: string): Promise<void> {
  await setActiveProject(page, project.projectId);
  await seedLocalStorage(page, { "shipwright:terminal-renderer": "dom" });
  await page.goto(`/tasks/${taskId}`, { waitUntil: "domcontentloaded", timeout: 20_000 });
  await expect(roleOf(page)).toHaveAttribute("data-ws-ready", "true", { timeout: 20_000 });
}

test.describe("terminal take over (FR-01.28)", () => {
  test.setTimeout(120_000);

  test.beforeEach(async ({ request }) => {
    project = await seedProject(request, { name: "terminal-take-over" });
  });
  test.afterEach(async ({ request }) => {
    await cleanupProject(request, project);
  });

  async function seedTask(request: import("@playwright/test").APIRequestContext): Promise<string> {
    const cwd = await fs.mkdtemp(path.join(os.tmpdir(), "take-over-"));
    const created = await request.post("/api/external/tasks", {
      data: { title: "take over", cwd, actionId: "new-task", projectId: project.projectId },
    });
    expect(created.ok()).toBeTruthy();
    const { task } = (await created.json()) as { task: { taskId: string } };
    const launched = await request.post(`/api/external/tasks/${encodeURIComponent(task.taskId)}/launch`, { data: { actionId: "new-task" } });
    expect(launched.ok()).toBeTruthy();
    return task.taskId;
  }

  // @covers FR-01.28
  test("a read-only tab takes the terminal over, the former writer becomes read-only, and it can take it back", async ({ page, browser, baseURL, request, isMobile }) => {
    test.skip(isMobile, "two-tab flow runs in the desktop project; the phone project checks the button size");
    const taskId = await seedTask(request);
    const ctxB = await browser.newContext({ baseURL });
    const pageB = await ctxB.newPage();
    try {
      await openPage(page, taskId);
      await expect(roleOf(page)).toHaveAttribute("data-role", "writer", { timeout: 10_000 });
      await openPage(pageB, taskId);

      // AC-1/AC-6: the second tab attaches as a reader and shows the button.
      await expect(roleOf(pageB)).toHaveAttribute("data-role", "reader");
      await expect(pageB.getByTestId("terminal-take-over")).toBeVisible({ timeout: 10_000 });
      await expect(page.getByTestId("terminal-take-over")).toHaveCount(0);

      // AC-2/AC-3: one press swaps the roles, no reload.
      await pageB.getByTestId("terminal-take-over").click();
      await expect(roleOf(pageB)).toHaveAttribute("data-role", "writer", { timeout: 10_000 });
      await expect(roleOf(page)).toHaveAttribute("data-role", "reader", { timeout: 10_000 });
      await expect(pageB.getByTestId("embedded-terminal-readonly")).toHaveCount(0);
      // A demotion arms the notice at once (no 1500 ms attach grace).
      await expect(page.getByTestId("terminal-take-over")).toBeVisible({ timeout: 1_200 });

      // AC-2: B's typing reaches the pty and shows on both pages.
      await typeLine(pageB, "echo TOOK_B_MARK");
      await expect.poll(() => bufferText(pageB), { timeout: 15_000 }).toMatch(/TOOK_B_MARK/);
      await expect.poll(() => bufferText(page), { timeout: 15_000 }).toMatch(/TOOK_B_MARK/);

      // AC-3: the demoted tab's typing never arrives.
      await typeLine(page, "echo NEVER_FROM_A");
      await pageB.waitForTimeout(1500);
      expect(await bufferText(pageB)).not.toMatch(/NEVER_FROM_A/);
      expect(await bufferText(page)).not.toMatch(/NEVER_FROM_A/);

      // The session kept running (AC-4): the same shell still answers.
      // A takes it back.
      await page.getByTestId("terminal-take-over").click();
      await expect(roleOf(page)).toHaveAttribute("data-role", "writer", { timeout: 10_000 });
      await expect(roleOf(pageB)).toHaveAttribute("data-role", "reader", { timeout: 10_000 });
      await typeLine(page, "echo BACK_A_MARK");
      await expect.poll(() => bufferText(page), { timeout: 15_000 }).toMatch(/BACK_A_MARK/);
      await expect.poll(() => bufferText(pageB), { timeout: 15_000 }).toMatch(/BACK_A_MARK/);
    } finally {
      await ctxB.close();
      await request.delete(`/api/external/tasks/${encodeURIComponent(taskId)}`).catch(() => undefined);
    }
  });

  // @covers FR-01.28
  test("a reload of the read-only tab does not take the terminal away (AC-6)", async ({ page, browser, baseURL, request, isMobile }) => {
    test.skip(isMobile, "desktop project");
    const taskId = await seedTask(request);
    const ctxB = await browser.newContext({ baseURL });
    const pageB = await ctxB.newPage();
    try {
      await openPage(page, taskId);
      await expect(roleOf(page)).toHaveAttribute("data-role", "writer", { timeout: 10_000 });
      await openPage(pageB, taskId);
      await expect(roleOf(pageB)).toHaveAttribute("data-role", "reader");
      await pageB.reload({ waitUntil: "domcontentloaded" });
      await expect(roleOf(pageB)).toHaveAttribute("data-ws-ready", "true", { timeout: 20_000 });
      await expect(roleOf(pageB)).toHaveAttribute("data-role", "reader");
      await expect(roleOf(page)).toHaveAttribute("data-role", "writer");
    } finally {
      await ctxB.close();
      await request.delete(`/api/external/tasks/${encodeURIComponent(taskId)}`).catch(() => undefined);
    }
  });

  // @covers FR-01.28
  test("E-9: on a phone the button is at least 44 px high and does not cover the key bar", async ({ page, browser, baseURL, request, isMobile }) => {
    test.skip(!isMobile, "phone project only");
    const taskId = await seedTask(request);
    const ctxA = await browser.newContext({ baseURL });
    const pageA = await ctxA.newPage();
    try {
      await openPage(pageA, taskId);
      await expect(roleOf(pageA)).toHaveAttribute("data-role", "writer", { timeout: 10_000 });
      await openPage(page, taskId);
      const btn = page.getByTestId("terminal-take-over");
      await expect(btn).toBeVisible({ timeout: 10_000 });
      const box = await btn.boundingBox();
      expect(box!.height).toBeGreaterThanOrEqual(44);
      const vp = page.viewportSize()!;
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(vp.width);
      const keyBar = page.getByTestId("terminal-key-bar");
      if ((await keyBar.count()) > 0) {
        const kb = await keyBar.boundingBox();
        if (kb) expect(box!.y + box!.height).toBeLessThanOrEqual(kb.y + 1);
      }
    } finally {
      await ctxA.close();
      await request.delete(`/api/external/tasks/${encodeURIComponent(taskId)}`).catch(() => undefined);
    }
  });
});
