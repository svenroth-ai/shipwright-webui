/*
 * chat-remote.spec.ts - Remote Control for a task shown as a chat (FR-01.86; AC-1..AC-7, AC-13) in a real browser on the
 * isolated production stack. The CLI is the scripted stand-in fake-claude.mjs: it answers `remote_control` with a fixture
 * address (which the page never shows or links); the task titles "[remote-message]" and "[remote-refuse]" steer it.
 */
import { test, expect, type Page } from "@playwright/test";

import { idle, say, serverBase, withChatTask } from "../helpers/chat-task";

const phone = () => test.info().project.name === "mobile-chromium";
const url = (taskId: string) => `${serverBase()}/tasks/${taskId}`;
const showInfo = async (page: Page) => { if (phone()) await page.getByTestId("pane-tab-info").click(); };
const vis = (page: Page, id: string) => page.locator(`[data-testid="${id}"]:visible`).first();
/** The switch of the row and the state the row reports ("data-state" of the value cell): the toggle is the app's sliding switch. */
const rcSwitch = (page: Page) => vis(page, "env-rc-switch");
const rcState = (page: Page, state: string) => expect(vis(page, "env-rc-state")).toHaveAttribute("data-state", state, { timeout: 20_000 });

test.describe("chat Remote Control", () => {
  // @covers FR-01.86
  test("switch on connects with no link; a message from the phone is labelled; switch off", async ({ page, request }) => {
    test.setTimeout(120_000);
    await withChatTask(request, "Remote on [remote-message]", true, async (taskId) => {
      await page.goto(url(taskId));
      await expect(page.getByTestId("chat-input")).toBeEnabled({ timeout: 15_000 });
      await say(page, "hello");
      await idle(page);
      await showInfo(page);
      const centre = async (loc: ReturnType<typeof vis>) => { const b = await loc.boundingBox(); expect(b).not.toBeNull(); return b!.y + b!.height / 2; };
      const label = page.locator("[data-testid=env-remote-control]:visible label").first();
      expect(Math.abs((await centre(rcSwitch(page))) - (await centre(label)))).toBeLessThanOrEqual(2); // switch and label share one centre line
      await rcSwitch(page).click();
      await rcState(page, "connected");
      await expect(rcSwitch(page)).toBeChecked();
      await expect(page.getByTestId("env-rc-link")).toHaveCount(0);
      await expect(page.locator("a[href*='claude.ai']")).toHaveCount(0);
      if (phone()) await page.getByTestId("pane-tab-terminal").click();
      await expect(page.getByTestId("chat-text").filter({ hasText: "Reply to the phone" })).toBeVisible({ timeout: 20_000 });
      await expect(page.getByText("from another device").first()).toBeVisible();
      await showInfo(page);
      await rcSwitch(page).click();
      await rcState(page, "off");
      await expect(rcSwitch(page)).not.toBeChecked();
    });
  });

  // @covers FR-01.86
  test("a refusal shows the problem and the chat keeps working", async ({ page, request }) => {
    test.setTimeout(120_000);
    await withChatTask(request, "Remote refuse [remote-refuse]", true, async (taskId) => {
      await page.goto(url(taskId));
      await expect(page.getByTestId("chat-input")).toBeEnabled({ timeout: 15_000 });
      await say(page, "hello");
      await idle(page);
      await showInfo(page);
      await rcSwitch(page).click();
      await expect(vis(page, "env-rc-problem")).toBeVisible({ timeout: 20_000 });
      await rcState(page, "failed");
      await expect(rcSwitch(page)).not.toBeChecked();
    });
  });

  // @covers FR-01.86
  test("the setting connects a new chat without a click", async ({ page, request }) => {
    test.setTimeout(120_000);
    expect((await request.put("/api/settings", { data: { chatRemoteControl: true } })).ok()).toBe(true);
    try {
      await withChatTask(request, "Remote setting", true, async (taskId) => {
        await page.goto(url(taskId));
        await expect(page.getByTestId("chat-input")).toBeEnabled({ timeout: 15_000 });
        await say(page, "hello");
        await idle(page);
        await showInfo(page);
        await rcState(page, "connected");
        await expect(rcSwitch(page)).toBeChecked();
      });
    } finally {
      await request.put("/api/settings", { data: { chatRemoteControl: false } });
    }
  });

  // @covers FR-01.86
  test("a refused switch-off says Remote Control may still be on and offers Switch off again", async ({ page, request }) => {
    test.setTimeout(120_000);
    await withChatTask(request, "Remote off refused [remote-off-refuse]", true, async (taskId) => {
      await page.goto(url(taskId));
      await expect(page.getByTestId("chat-input")).toBeEnabled({ timeout: 15_000 });
      await say(page, "hello");
      await idle(page);
      await showInfo(page);
      await rcSwitch(page).click();
      await rcState(page, "connected");
      await rcSwitch(page).click();
      await rcState(page, "failed");
      await expect(vis(page, "env-rc-problem")).toContainText("May still be on");
      await expect(rcSwitch(page)).toBeChecked(); // never shown as off while it may be on
    });
  });

  // @covers FR-01.86
  test("saving the setting switches a chat that is already running, on and off, and a chat switched by hand follows too", async ({ page, request }) => {
    test.setTimeout(150_000);
    await withChatTask(request, "Remote running chat", true, async (taskId) => {
      await page.goto(url(taskId));
      await expect(page.getByTestId("chat-input")).toBeEnabled({ timeout: 15_000 });
      await say(page, "hello");
      await idle(page);
      await showInfo(page);
      await expect(rcSwitch(page)).not.toBeChecked();
      try {
        expect((await request.put("/api/settings", { data: { chatRemoteControl: true } })).ok()).toBe(true);
        await rcState(page, "connected"); // the process was running before the setting was saved
        await expect(rcSwitch(page)).toBeChecked();
        await rcSwitch(page).click(); // switched by hand: this chat is off on its own
        await rcState(page, "off");
        expect((await request.put("/api/settings", { data: { chatRemoteControl: false } })).ok()).toBe(true);
        expect((await request.put("/api/settings", { data: { chatRemoteControl: true } })).ok()).toBe(true);
        await rcState(page, "connected"); // the saved setting wins over the hand switch
        expect((await request.put("/api/settings", { data: { chatRemoteControl: false } })).ok()).toBe(true);
        await rcState(page, "off");
        await expect(rcSwitch(page)).not.toBeChecked();
      } finally {
        await request.put("/api/settings", { data: { chatRemoteControl: false } });
      }
    });
  });

  // @covers FR-01.86
  test("Settings shows the same sliding switch with its text, and the switch there drives the chat", async ({ page, request }) => {
    test.setTimeout(150_000);
    await withChatTask(request, "Remote settings page", true, async (taskId) => {
      await page.goto(url(taskId));
      await expect(page.getByTestId("chat-input")).toBeEnabled({ timeout: 15_000 });
      await say(page, "hello");
      await idle(page);
      const settings = await page.context().newPage();
      try {
        await settings.goto(`${serverBase()}/settings/terminal`);
        const sw = settings.getByTestId("settings-chat-remote-switch");
        await expect(sw).toHaveClass(/sw-switch/);
        await expect(settings.getByTestId("settings-chat-remote-help")).toContainText("chats that are running now");
        await expect(settings.getByTestId("settings-chat-remote-help")).toContainText("chats you switched by hand");
        await sw.click();
        await expect.poll(async () => ((await (await request.get("/api/settings")).json()) as { data: { chatRemoteControl?: boolean } }).data.chatRemoteControl).toBe(true);
        await showInfo(page);
        await rcState(page, "connected");
        await sw.click();
        await rcState(page, "off");
      } finally {
        await settings.close();
        await request.put("/api/settings", { data: { chatRemoteControl: false } });
      }
    });
  });
});
