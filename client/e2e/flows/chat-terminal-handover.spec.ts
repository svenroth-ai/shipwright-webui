/*
 * chat-terminal-handover.spec.ts - switching ONE task between the chat and the terminal from the info panel
 * (FR-01.86 unit 4: AC-1..AC-5, AC-7..AC-9) in a real browser on the isolated production stack. The CLI is the
 * scripted stand-in fake-claude.mjs; "argv" makes it print its own argument list, which shows `--resume <session id>`.
 */
import { test, expect, type Page } from "@playwright/test";

import { idle, say, serverBase, setView, trustFolder, withChatTask } from "../helpers/chat-task";
import { cleanupProject, seedProject } from "../helpers/fixtures";
import { cleanupTask } from "../helpers/task-fixture";

const phone = () => test.info().project.name === "mobile-chromium";
const url = (taskId: string) => `${serverBase()}/tasks/${taskId}`;

/** The row of the panel that is on screen now (the panel is mounted in up to three places). */
const row = (page: Page) => page.locator('[data-testid="env-view"]:visible').first();
const control = (page: Page) => page.locator('[data-testid="env-view-switch"]:visible').first();
const showInfo = async (page: Page) => { if (phone()) await page.getByTestId("pane-tab-info").click(); };
const showChat = async (page: Page) => { if (phone()) await page.getByTestId("pane-tab-terminal").click(); };

async function typeInTerminal(page: Page, text: string) {
  await expect(page.getByTestId("embedded-terminal")).toBeVisible({ timeout: 20_000 });
  await expect.poll(async () => (await page.locator(".xterm-rows").innerText()).trim().length, { timeout: 20_000 }).toBeGreaterThan(0);
  await page.locator(".xterm").click();
  await page.keyboard.type(text);
  await page.keyboard.press("Enter");
  await expect(page.locator(".xterm-rows")).toContainText(text, { timeout: 15_000 }); // the shell echoed it, so the input reached the pty
}

const liveSession = async (page: Page, taskId: string) => ((await (await page.request.get(`/api/external/tasks/${taskId}`)).json()) as { task: { liveSession?: boolean } }).task.liveSession === true;
const sessionOf = async (page: Page, taskId: string) => ((await (await page.request.get(`/api/external/tasks/${taskId}`)).json()) as { task: { sessionUuid: string } }).task.sessionUuid;

/** Sends "argv" and waits for the stand-in to print its arguments; one retry after the ordinary recent-write refusal. */
async function argvAnswer(page: Page): Promise<string> {
  for (let attempt = 0; attempt < 2; attempt++) {
    await expect(page.getByTestId("chat-input")).toBeEnabled({ timeout: 20_000 });
    await say(page, "argv");
    const answer = page.getByTestId("chat-text").filter({ hasText: "--resume" }).last();
    const refusal = page.getByTestId("chat-refusal");
    await expect(answer.or(refusal).first()).toBeVisible({ timeout: 40_000 });
    if (await answer.isVisible()) return (await answer.textContent()) ?? "";
    await page.waitForTimeout(3_000); // session_maybe_live_elsewhere clears with the recent-write window
  }
  throw new Error("the next chat message was refused twice");
}

const storedView = async (page: Page, taskId: string) => ((await (await page.request.get(`/api/external/tasks/${taskId}`)).json()) as { task: { view?: string } }).task.view;

test.describe("one task, chat and terminal", () => {
  // @covers FR-01.86
  test("a quiet chat goes to the terminal and back; reload and a second tab follow; the next message resumes the same session (AC-1, AC-2, AC-4, AC-5)", async ({ page, request, context }) => {
    test.skip(phone(), "desktop flow; the phone has its own test below");
    test.setTimeout(240_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await withChatTask(request, "Handover quiet", true, async (taskId) => {
      await page.goto(url(taskId));
      await expect(page.getByTestId("chat-input")).toBeEnabled({ timeout: 15_000 });
      await say(page, "hello");
      await expect(page.getByTestId("chat-text").filter({ hasText: "Hello from the stand-in" })).toBeVisible({ timeout: 30_000 }); // the answer is in: `idle` alone can pass before the turn starts
      await idle(page);
      await expect(row(page)).toContainText("Chat");

      // AC-2: no answer is running, so no question; the terminal takes the chat's place without a reload.
      await control(page).click();
      await expect(page.getByTestId("task-detail-terminal")).toBeAttached({ timeout: 20_000 });
      await expect(page.getByTestId("chat-pane")).toHaveCount(0);
      await expect(row(page)).toContainText("Terminal");
      expect(await storedView(page, taskId)).toBe("terminal");

      // AC-4: a reload and a second tab open it as a terminal, the Mission tab shows the read-only activity.
      await page.reload();
      await expect(page.getByTestId("task-detail-terminal")).toBeAttached({ timeout: 20_000 });
      await expect(page.getByTestId("chat-pane")).toHaveCount(0);
      const other = await context.newPage();
      await other.goto(url(taskId));
      await expect(other.getByTestId("task-detail-terminal")).toBeAttached({ timeout: 20_000 });
      await expect(other.getByTestId("chat-pane")).toHaveCount(0);
      await other.getByTestId("mission-tab-mission").click();
      await expect(other.getByTestId("mission-activity-feed")).toBeVisible();
      await expect(other.locator("textarea:not(.xterm-helper-textarea)")).toHaveCount(0);
      await other.close();

      // R-15: a terminal session exists (here one that was also typed into), so the way back asks first.
      await typeInTerminal(page, "echo hi");
      await control(page).click();
      await expect(page.getByTestId("env-view-confirm").first()).toBeVisible();
      await page.getByTestId("env-view-confirm-no").first().click();
      await expect(page.getByTestId("task-detail-terminal")).toBeAttached();
      await control(page).click();
      await page.getByTestId("env-view-confirm-yes").first().click();
      await expect(page.getByTestId("chat-pane")).toBeVisible({ timeout: 20_000 });
      await expect(page.getByTestId("task-detail-terminal")).toHaveCount(0);
      expect(await storedView(page, taskId)).toBeUndefined();

      // The next message continues the same Claude session: the stand-in sees --resume with the task's session id.
      const uuid = ((await (await request.get(`/api/external/tasks/${taskId}`)).json()) as { task: { sessionUuid: string } }).task.sessionUuid;
      await expect(page.getByTestId("chat-input")).toBeEnabled({ timeout: 20_000 });
      await say(page, "argv");
      await expect(page.getByTestId("chat-text").last()).toContainText("--resume", { timeout: 40_000 });
      await expect(page.getByTestId("chat-text").last()).toContainText(uuid);
    });
  });

  // @covers FR-01.86
  test("after the switch the header Launch or Resume button works in the terminal; with the terminal stopped the way back does not ask (R-15)", async ({ page, request }) => {
    test.skip(phone(), "desktop flow");
    test.setTimeout(150_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await withChatTask(request, "Handover launch", true, async (taskId) => {
      await page.goto(url(taskId));
      await expect(page.getByTestId("chat-input")).toBeEnabled({ timeout: 15_000 });
      await control(page).click();
      await expect(page.getByTestId("task-detail-terminal")).toBeAttached({ timeout: 20_000 });
      const cta = page.getByTestId("cta-launch-in-terminal").or(page.getByTestId("cta-copy-resume-command")).first();
      await expect(cta).toBeEnabled({ timeout: 15_000 });
      await cta.click();
      await expect(page.getByTestId("embedded-terminal")).toBeVisible({ timeout: 20_000 });
      // The click had an effect in the terminal: the shell exists and the launch command was typed into it (it names the session).
      await expect.poll(() => liveSession(page, taskId), { timeout: 20_000 }).toBe(true);
      await expect(page.locator(".xterm-rows")).toContainText(/claude/i, { timeout: 20_000 });
      await expect(page.getByTestId("chat-pane")).toHaveCount(0);
      await expect(page.locator('[data-testid^="chat-"]')).toHaveCount(0);
      expect(await storedView(page, taskId)).toBe("terminal");
      // Stop the terminal session from the header menu: no pty is left, so the way back asks nothing.
      await page.getByTestId("task-detail-menu-trigger").click();
      await page.getByTestId("task-detail-menu-stop-terminal").click();
      await expect.poll(() => liveSession(page, taskId), { timeout: 20_000 }).toBe(false);
      await control(page).click();
      await expect(page.getByTestId("chat-pane")).toBeVisible({ timeout: 20_000 });
      await expect(page.getByTestId("env-view-confirm")).toHaveCount(0);
      expect(await storedView(page, taskId)).toBeUndefined();
    });
  });

  // @covers FR-01.86
  test("a tab with an open terminal socket follows the stored view after the way back, and no shell comes back (item 6, item 17)", async ({ page, request, context }) => {
    test.skip(phone(), "desktop flow");
    test.setTimeout(240_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await withChatTask(request, "Handover two tabs", true, async (taskId) => {
      await page.goto(url(taskId));
      await expect(page.getByTestId("chat-input")).toBeEnabled({ timeout: 15_000 });
      await say(page, "hello");
      await expect(page.getByTestId("chat-text").filter({ hasText: "Hello from the stand-in" })).toBeVisible({ timeout: 30_000 });
      await idle(page);
      await control(page).click();
      await expect(page.getByTestId("task-detail-terminal")).toBeAttached({ timeout: 20_000 });
      // A second tab stays on the terminal; the shell is opened, never typed into.
      const other = await context.newPage();
      await other.goto(url(taskId));
      await expect(other.getByTestId("embedded-terminal")).toBeVisible({ timeout: 20_000 });
      await expect.poll(() => liveSession(page, taskId), { timeout: 20_000 }).toBe(true);
      // The way back, confirmed.
      await control(page).click();
      await page.getByTestId("env-view-confirm-yes").first().click();
      await expect(page.getByTestId("chat-pane")).toBeVisible({ timeout: 20_000 });
      // The tab that was left on the terminal follows the stored view and no shell comes back.
      await expect(other.getByTestId("chat-pane")).toBeVisible({ timeout: 20_000 });
      await other.waitForTimeout(3_000);
      expect(await liveSession(page, taskId)).toBe(false);
      // Bringing that tab to the front and a network-back event are the signals that used to revive a closed socket: still no shell.
      await other.bringToFront();
      await other.evaluate(() => { window.dispatchEvent(new Event("focus")); window.dispatchEvent(new Event("online")); document.dispatchEvent(new Event("visibilitychange")); });
      await other.waitForTimeout(2_000);
      expect(await liveSession(page, taskId)).toBe(false);
      // The first tab's next message is accepted and continues the same session, with no typing in the shell first.
      const uuid = await sessionOf(page, taskId);
      expect(await argvAnswer(page)).toContain(uuid);
      await other.close();
    });
  });

  // @covers FR-01.86
  test("a terminal upgrade right after the way back to the chat is refused with the dedicated close and creates no shell (R-16)", async ({ page, request }) => {
    test.skip(phone(), "desktop flow");
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await withChatTask(request, "Handover late upgrade", true, async (taskId) => {
      await page.goto(url(taskId));
      await expect(page.getByTestId("chat-input")).toBeEnabled({ timeout: 15_000 });
      await control(page).click();
      await expect(page.getByTestId("task-detail-terminal")).toBeAttached({ timeout: 20_000 });
      await control(page).click(); // no terminal exists yet or it is idle: back to the chat (a confirmation may be asked)
      const yes = page.getByTestId("env-view-confirm-yes").first();
      if (await yes.isVisible({ timeout: 1_500 }).catch(() => false)) await yes.click();
      await expect(page.getByTestId("chat-pane")).toBeVisible({ timeout: 20_000 });
      // What a second tab that still believed in the terminal does right now: open the terminal socket of this task.
      const closed = await page.evaluate(
        (id) => new Promise<{ code: number; reason: string; opened: boolean }>((resolve) => {
          const ws = new WebSocket(`${location.protocol === "https:" ? "wss:" : "ws:"}//${location.host}/api/terminal/${encodeURIComponent(id)}/ws`);
          let opened = false;
          ws.addEventListener("open", () => { opened = true; });
          ws.addEventListener("close", (e) => resolve({ code: e.code, reason: e.reason, opened }));
          setTimeout(() => resolve({ code: -1, reason: "timeout", opened }), 10_000);
        }),
        taskId,
      );
      expect(closed.code).toBe(4001);
      expect(closed.reason).toBe("chat_view");
      expect(await liveSession(page, taskId)).toBe(false);
      expect(await storedView(page, taskId)).toBeUndefined();
    });
  });

  // @covers FR-01.86
  test("a launch the chat cannot reproduce makes the task a terminal task: Start shows the terminal with the command and the View row offers the way back (R-17)", async ({ page, request }) => {
    test.skip(phone(), "desktop flow");
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    const actions = JSON.stringify({
      schemaVersion: 1, defaults: { autonomy: "guided" }, phases: [{ id: "p", label: "P" }], preview: { enabled: false },
      actions: [{ id: "flagged", label: "Flagged", kind: "external_launch", slash_command: "/x-tool", command_template: "{cd.prefix}claude --session-id {task.uuid} --name {task.session_name} {plugin.dirs} --model haiku {task.initial_prompt}", modal_fields: ["title", "description"] }],
    });
    const project = await seedProject(request, { name: "handover flagged", adopted: true, files: { ".shipwright-webui/actions.json": actions } });
    let taskId = "";
    try {
      const res = await request.post("/api/external/tasks", { data: { title: "Flagged launch", cwd: project.path, description: "do it", projectId: project.projectId, actionId: "flagged" } });
      expect(res.ok(), await res.text()).toBe(true);
      taskId = ((await res.json()) as { task: { taskId: string } }).task.taskId;
      await trustFolder(project.path);
      await setView(request, "chat");
      await page.goto(url(taskId));
      await expect(page.getByTestId("chat-pane")).toBeVisible({ timeout: 20_000 });
      await page.getByTestId("cta-start-task").click();
      await expect(page.getByTestId("task-detail-terminal")).toBeAttached({ timeout: 30_000 });
      await expect.poll(() => storedView(page, taskId), { timeout: 20_000 }).toBe("terminal");
      await expect(page.locator(".xterm-rows")).toContainText("haiku", { timeout: 30_000 }); // this click's command reached the shell
      // ... exactly once: give a duplicate time to show up, then count the command in the terminal buffer.
      await page.waitForTimeout(4_000);
      const typed = ((await page.locator(".xterm-rows").innerText()).replace(/\s+/g, "").match(/--modelhaiku/g) ?? []).length; // rows wrap a long command
      expect(typed).toBe(1);
      await expect(row(page)).toContainText("Terminal");
      await expect(control(page)).toContainText("chat");
    } finally {
      await setView(request, "terminal").catch(() => undefined);
      if (taskId) await cleanupTask(request, taskId);
      await cleanupProject(request, project);
    }
  });

  // @covers FR-01.86
  test("a task that is already closed when the page loads shows no View row (item 12)", async ({ page, request }) => {
    test.skip(phone(), "desktop flow");
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await withChatTask(request, "Handover closed at load", true, async (taskId) => {
      expect((await request.post(`/api/external/tasks/${taskId}/close`)).ok()).toBe(true);
      await page.goto(url(taskId));
      await expect(page.getByTestId("mission-info-panel").first()).toBeAttached({ timeout: 20_000 });
      await expect(page.getByTestId("env-view")).toHaveCount(0);
    });
  });

  // @covers FR-01.86
  test("a running answer asks first; yes stops it and shows the terminal, no keeps the chat (AC-3)", async ({ page, request }) => {
    test.skip(phone(), "desktop flow");
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await withChatTask(request, "Handover running", true, async (taskId) => {
      await page.goto(url(taskId));
      await expect(page.getByTestId("chat-input")).toBeEnabled({ timeout: 15_000 });
      await say(page, "long");
      await expect(page.getByTestId("chat-pane")).toHaveAttribute("data-status", "running", { timeout: 20_000 });
      await control(page).click();
      await expect(page.getByTestId("env-view-confirm").first()).toContainText("running answer is stopped");
      await expect(page.getByTestId("chat-pane")).toBeVisible(); // nothing happened yet
      await page.getByTestId("env-view-confirm-no").first().click();
      await expect(page.getByTestId("chat-pane")).toHaveAttribute("data-status", "running");
      expect(await storedView(page, taskId)).toBeUndefined();
      await control(page).click();
      await page.getByTestId("env-view-confirm-yes").first().click();
      await expect(page.getByTestId("task-detail-terminal")).toBeAttached({ timeout: 20_000 });
      await expect(page.getByTestId("chat-pane")).toHaveCount(0);
      expect(await storedView(page, taskId)).toBe("terminal");
    });
  });

  // @covers FR-01.86
  test("Open in terminal after a refused folder stores the switch and the panel offers the way back (AC-7)", async ({ page, request }) => {
    test.skip(phone(), "desktop flow");
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await withChatTask(request, "Handover untrusted", false, async (taskId) => {
      await page.goto(url(taskId));
      await expect(page.getByTestId("chat-refusal")).toContainText("trust", { timeout: 15_000 });
      await page.getByTestId("chat-open-terminal").click();
      await expect(page.getByTestId("task-detail-terminal")).toBeAttached({ timeout: 20_000 });
      await expect.poll(() => storedView(page, taskId)).toBe("terminal");
      await expect(row(page)).toContainText("Terminal");
      await expect(control(page)).toContainText("chat");
    });
  });

  // @covers FR-01.86
  test("a closed task names the reason and keeps its view (AC-8)", async ({ page, request }) => {
    test.skip(phone(), "desktop flow");
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await withChatTask(request, "Handover closed", true, async (taskId) => {
      await page.goto(url(taskId));
      await expect(page.getByTestId("chat-pane")).toBeVisible({ timeout: 15_000 });
      expect((await request.post(`/api/external/tasks/${taskId}/close`)).ok()).toBe(true);
      await control(page).click();
      await expect(page.getByTestId("env-view-problem").first()).toContainText("closed", { timeout: 15_000 });
      expect(await storedView(page, taskId)).toBeUndefined();
      await expect(page.getByTestId("chat-pane")).toBeVisible();
    });
  });

  // @covers FR-01.86
  test("with Terminal selected in Settings there is no View row and no chat element (AC-9)", async ({ page, request }) => {
    test.setTimeout(90_000);
    await withChatTask(request, "Handover default", true, async (taskId) => {
      await setView(request, "terminal");
      await page.goto(url(taskId));
      await expect(page.getByTestId("task-detail-terminal")).toBeAttached({ timeout: 20_000 });
      await showInfo(page);
      await expect(page.getByTestId("mission-info-panel").first()).toBeAttached({ timeout: 15_000 });
      await expect(page.getByTestId("env-view")).toHaveCount(0);
      await expect(page.locator('[data-testid^="chat-"]')).toHaveCount(0);
    });
  });
});

test.describe("on a phone", () => {
  // @covers FR-01.86
  test("the Info tab shows the View row with a touch target of at least 44 px and switches both ways (AC-1)", async ({ page, request }) => {
    test.skip(!phone(), "phone project");
    test.setTimeout(150_000);
    await withChatTask(request, "Handover phone", true, async (taskId) => {
      await page.goto(url(taskId));
      await expect(page.getByTestId("chat-pane")).toBeVisible({ timeout: 15_000 });
      await showInfo(page);
      await expect(row(page)).toContainText("Chat");
      // The pill paints compact on touch (O-5); the 44 px target is an invisible hit area: 20 px above and below its centre still reaches it.
      await control(page).scrollIntoViewIfNeeded();
      const box = (await control(page).boundingBox())!;
      for (const dy of [-20, 20]) {
        const hit = await page.evaluate(([x, y]) => (document.elementFromPoint(x as number, y as number)?.closest("[data-testid]") as HTMLElement | null)?.dataset.testid ?? null, [box.x + box.width / 2, box.y + box.height / 2 + dy]);
        expect(hit).toBe("env-view-switch");
      }
      await control(page).click();
      await expect.poll(() => storedView(page, taskId), { timeout: 20_000 }).toBe("terminal");
      await expect(row(page)).toContainText("Terminal");
      await page.getByTestId("pane-tab-terminal").click();
      await expect(page.getByTestId("task-detail-terminal")).toBeAttached({ timeout: 20_000 });
      await expect.poll(() => liveSession(page, taskId), { timeout: 30_000 }).toBe(true); // the shell exists: the question is certain
      await showInfo(page);
      await control(page).click();
      // R-15: a terminal that exists always asks, on the phone too.
      await expect(page.getByTestId("env-view-confirm").first()).toContainText("terminal session of this task is stopped");
      await page.getByTestId("env-view-confirm-yes").first().click();
      await expect.poll(() => storedView(page, taskId), { timeout: 20_000 }).toBeUndefined();
      await showChat(page);
      await expect(page.getByTestId("chat-pane")).toBeVisible({ timeout: 20_000 });
    });
  });
});

