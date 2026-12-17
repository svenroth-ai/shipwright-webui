/*
 * FR-01.28 - "Clear terminal history" on a RUNNING terminal: after the clear, the next attach restores nothing
 * from before it (the replay the server sends).
 * Real browser, real server, real shell (isolated stack).
 */
import { cleanupProject, seedLocalStorage, seedProject, setActiveProject, type SeededProject } from "../helpers/fixtures";
import { test, expect, type Page } from "@playwright/test";
import os from "node:os";
import path from "node:path";
import fs from "node:fs/promises";

let project: SeededProject;

async function xtermText(page: Page): Promise<string> {
  return await page.evaluate(() => {
    const w = window as unknown as {
      __embeddedTerminal?: { buffer: { active: { length: number; getLine(y: number): { translateToString(t?: boolean): string } | undefined } } } | null;
    };
    const buf = w.__embeddedTerminal?.buffer.active;
    if (!buf) return "";
    const out: string[] = [];
    for (let y = 0; y < buf.length; y++) out.push(buf.getLine(y)?.translateToString(false) ?? "");
    return out.join("\n");
  });
}

/** Every replay_snapshot the server sent on terminal sockets (the server-owned history; the program's own repaint is not part of it). */
function captureReplays(page: Page): string[] {
  const replays: string[] = [];
  page.on("websocket", (ws) => {
    if (!ws.url().includes("/api/terminal/")) return;
    ws.on("framereceived", (f) => {
      if (typeof f.payload !== "string") return;
      try {
        const m = JSON.parse(f.payload) as { type?: string; data?: string };
        if (m.type === "replay_snapshot") replays.push(m.data ?? "");
      } catch { /* not JSON */ }
    });
  });
  return replays;
}

async function openTerminal(page: Page, taskId: string): Promise<void> {
  await page.goto(`/tasks/${taskId}`);
  await expect(page.getByTestId("embedded-terminal")).toHaveAttribute("data-ws-ready", "true", { timeout: 15_000 });
}

test.describe("terminal history clear (FR-01.28)", () => {
  test.setTimeout(180_000);

  test.beforeEach(async ({ page, request }) => {
    project = await seedProject(request, { name: "terminal-history-clear" });
    await setActiveProject(page, project.projectId);
    await seedLocalStorage(page, { "shipwright:terminal-renderer": "dom" });
  });
  test.afterEach(async ({ request }) => {
    await cleanupProject(request, project);
  });

  test("running terminal: Clear wipes the old screen for the next attach and a later detach does not bring it back", { tag: ["@FR-01.28"] }, async ({ page, request }) => {
    const cwd = await fs.mkdtemp(path.join(os.tmpdir(), "term-history-clear-"));
    const created = await request.post("/api/external/tasks", { data: { title: "history clear", cwd, actionId: "new-task", projectId: project.projectId } });
    expect(created.ok()).toBeTruthy();
    const taskId = ((await created.json()) as { task: { taskId: string } }).task.taskId;
    try {
      expect((await request.post(`/api/external/tasks/${encodeURIComponent(taskId)}/launch`, { data: { actionId: "new-task" } })).ok()).toBeTruthy();
      const replays = captureReplays(page);
      await openTerminal(page, taskId);
      await expect.poll(() => xtermText(page), { timeout: 15_000 }).toMatch(/\S/); // the shell painted something
      const OLD = `OLDMARK${Date.now()}`;
      await page.locator('[data-testid="embedded-terminal-canvas"]').click();
      await page.keyboard.type(`echo ${OLD}`, { delay: 30 });
      await page.keyboard.press("Enter");
      await expect.poll(() => xtermText(page), { timeout: 10_000 }).toContain(OLD);

      // Control: leave and come back, the live screen restores the marker.
      await page.goto("/");
      await openTerminal(page, taskId);
      await expect.poll(() => xtermText(page), { timeout: 10_000 }).toContain(OLD);
      expect(replays.some((r) => r.includes(OLD)), "control: the restore carried the marker").toBe(true);
      replays.length = 0;

      // Leave first and let the shell's answer to the post-replay redraw nudge settle: on Windows (ConPTY) a late
      // repaint of the old screen would otherwise land after the clear and be a program repaint, not stored history.
      await page.goto("/");
      await page.waitForTimeout(1_000);

      // Clear history through the route the menu uses, while the terminal keeps running.
      const cleared = await request.post(`/api/terminal/${encodeURIComponent(taskId)}/clear-scrollback`, { headers: { origin: new URL(page.url()).origin } });
      expect(cleared.status()).toBe(204);

      // Next attach: nothing from before the clear.
      await page.goto("/");
      await openTerminal(page, taskId);
      await expect.poll(() => replays.length, { timeout: 10_000, message: "the attach restored a screen" }).toBeGreaterThan(0);
      expect(replays.some((r) => r.includes(OLD)), "no replay carries anything from before the clear").toBe(false);
      // Not asserted past this point: after the attach the program's own screen may repaint into the live copy
      // (Windows ConPTY re-emits the visible screen of a running shell on redraw). The detach-does-not-write-back
      // promise is covered on disk by server/src/terminal/terminal-history.test.ts.
    } finally {
      await request.delete(`/api/external/tasks/${encodeURIComponent(taskId)}`).catch(() => undefined);
      await fs.rm(cwd, { recursive: true, force: true }).catch(() => undefined);
    }
  });
});
