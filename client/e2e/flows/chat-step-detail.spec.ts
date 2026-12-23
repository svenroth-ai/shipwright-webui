/*
 * chat-step-detail.spec.ts — the detail of one step: in the panel beside the chat where there is one, else in
 * place under the line (FR-01.86). The CLI is the scripted stand-in fake-claude.mjs (prompts `team`, `big`).
 */
import { test, expect, type Page } from "@playwright/test";
import path from "node:path";

import { idle, openTracked, say, serverBase, showFiles, showMission, withChatTask } from "../helpers/chat-task";

const phone = (): boolean => test.info().project.name === "mobile-chromium";
const desktop = (): boolean => test.info().project.name === "chromium";
const SHOTS = process.env.CHAT_SHOTS;
const shot = async (page: Page, name: string) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}-${test.info().project.name}.png`) }); };

async function open(page: Page, taskId: string): Promise<void> {
  if (test.info().project.name !== "tablet-touch") await page.setViewportSize(phone() ? { width: 390, height: 844 } : { width: 1440, height: 900 });
  await openTracked(page, `${serverBase()}/tasks/${taskId}`);
  await expect(page.getByTestId("chat-input")).toBeEnabled({ timeout: 15_000 });
}
/** Stores the appearance setting and reloads, so the whole chat resolves it. */
const appearance = async (page: Page, value: "light" | "dark") => {
  await page.evaluate((v) => window.localStorage.setItem("shipwright.terminal.appearance", v), value);
  await page.reload();
  await expect(page.getByTestId("chat-input")).toBeEnabled({ timeout: 15_000 });
};
const openGroup = async (page: Page) => {
  const line = page.getByTestId("chat-activity").first().locator(".chat-act-line");
  if ((await line.getAttribute("aria-expanded")) !== "true") await line.click();
};
const stepLine = (page: Page, text: string) => page.getByTestId("chat-step").filter({ hasText: text }).locator(".chat-step-btn");
const detail = (page: Page) => page.getByTestId("chat-step-detail");
const inPanel = (page: Page) => page.getByTestId("chat-step-host").filter({ visible: true }).getByTestId("chat-step-detail");
const noOverflow = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

test.describe("chat step detail", () => {
  // @covers FR-01.86
  test("the strip opens a running agent's step; its result arrives while selected; a shell command in the same group", async ({ page, request }) => {
    test.setTimeout(150_000);
    await withChatTask(request, "Chat step team", true, async (taskId) => {
      await open(page, taskId);
      await say(page, "team");
      await expect(page.getByTestId("chat-running-agent")).toBeVisible({ timeout: 20_000 });
      await shot(page, "strip");
      await page.getByTestId("chat-running-agent").getByTestId("chat-running-open").click();
      await expect(detail(page)).toHaveCount(1);
      if (desktop()) await expect(inPanel(page)).toBeVisible();
      else await expect(page.getByTestId("chat-feed").getByTestId("chat-step-detail")).toBeVisible();
      await expect(page.getByTestId("chat-step-state")).toHaveText("Running");
      await expect(page.getByTestId("chat-agent-task")).toHaveText("Read the readme and report.");
      await expect(page.getByTestId("chat-agent-recent")).toContainText("Read README.md");
      await expect(page.getByTestId("chat-activity").first().getByTestId("chat-step")).toHaveCount(2); // one group
      await shot(page, "agent-running");
      await idle(page);
      await expect(page.getByTestId("chat-step-state")).toHaveText("Done");
      await expect(page.getByTestId("chat-task-result").locator("h2")).toHaveText("Findings");
      await shot(page, "agent-detail");

      await stepLine(page, "Dev server").click();
      await expect(page.getByTestId("chat-step-input")).toContainText("npm run dev");
      await expect(page.getByTestId("chat-step-output")).toHaveText("Started in the background");
      await expect(detail(page).getByRole("button", { name: "Copy code" })).toBeVisible();
      await expect(stepLine(page, "Dev server")).toHaveAttribute("aria-current", "true");
      await noOverflow(page);
      await shot(page, "shell-detail");

      await page.getByTestId("chat-step-close").click();
      await expect(detail(page)).toHaveCount(0);
      await expect(stepLine(page, "Dev server")).toBeFocused();
    });
  });

  // @covers FR-01.86
  test("on the desktop the detail is on the right in both tabs and follows the chat; elsewhere it is in place", async ({ page, request }) => {
    test.setTimeout(150_000);
    await withChatTask(request, "Chat step panel", true, async (taskId) => {
      await open(page, taskId);
      await appearance(page, "light");
      await say(page, "team");
      await idle(page);
      await openGroup(page);
      await stepLine(page, "Dev server").click();
      if (!desktop()) {
        await expect(page.getByTestId("chat-feed").getByTestId("chat-step-detail")).toBeVisible();
        await expect(page.getByTestId("chat-step-host")).toHaveCount(0);
        await noOverflow(page);
        await shot(page, "in-place");
        return;
      }
      await expect(inPanel(page)).toBeVisible();
      await expect(page.getByTestId("chat-feed").getByTestId("chat-step-detail")).toHaveCount(0);
      await shot(page, "panel-files-light");
      await showMission(page);
      await expect(inPanel(page)).toBeVisible();
      await expect(detail(page)).toHaveCount(1);
      await shot(page, "panel-mission-light");
      await appearance(page, "dark"); // the chat's one appearance setting; a reload starts the page afresh
      await showFiles(page);
      await openGroup(page);
      await stepLine(page, "Dev server").click();
      await expect(inPanel(page).locator("xpath=..")).toHaveAttribute("data-chat-appearance", "dark");
      await shot(page, "panel-files-dark");
      await showMission(page);
      await expect(inPanel(page)).toBeVisible();
      await shot(page, "panel-mission-dark");
      await showFiles(page);
      await expect(inPanel(page)).toBeVisible();

      // A collapsed panel opens for the detail and closes again afterwards.
      await page.getByTestId("chat-step-close").click();
      await page.getByTestId("ft-side-collapse").click();
      const card = page.getByTestId("pane-right");
      await expect(card).toHaveAttribute("data-collapsed", "true");
      await stepLine(page, "Dev server").click();
      await expect(inPanel(page)).toBeVisible();
      await expect(card).not.toHaveAttribute("data-collapsed", "true");
      await page.getByTestId("chat-step-close").click();
      await expect(card).toHaveAttribute("data-collapsed", "true");
    });
  });
});
