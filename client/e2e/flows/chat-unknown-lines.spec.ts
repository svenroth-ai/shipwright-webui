/*
 * chat-unknown-lines.spec.ts - the withdrawn request, the pull request and notice lines, a send pressed while the page
 * is not yet connected, and the running strip as one row (FR-01.86) in a real browser on the isolated production stack.
 * The CLI is the scripted stand-in fake-claude.mjs (prompts `elsewhere`, `write`, `publish`, `team`).
 */
import { test, expect, type Page } from "@playwright/test";
import path from "node:path";

import { idle, openTracked, say, serverBase, withChatTask } from "../helpers/chat-task";

const project = (): string => test.info().project.name;
const SHOTS = process.env.CHAT_SHOTS;
const shot = async (page: Page, name: string) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}-${project()}.png`) }); };
const size = async (page: Page) => {
  if (project() !== "tablet-touch") await page.setViewportSize(project() === "mobile-chromium" ? { width: 390, height: 844 } : { width: 1440, height: 900 });
};
const open = async (page: Page, taskId: string) => {
  await size(page);
  await openTracked(page, `${serverBase()}/tasks/${taskId}`);
  await expect(page.getByTestId("chat-input")).toBeEnabled({ timeout: 15_000 });
};
const noOverflow = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

/** Holds the chat socket back from the server until `release()`: the page is open but has no snapshot yet. */
async function holdChat(page: Page) {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  await page.routeWebSocket(/\/api\/chat\/[^/]+\/ws/, async (ws) => { await gate; ws.connectToServer(); });
  return () => release();
}

test.describe("chat: the lines it did not know, and sending while it connects", () => {
  // @covers FR-01.86
  test("a request decided elsewhere, and one the user stopped, end in a muted line that says Claude withdrew it", { tag: ["@FR-01.86"] }, async ({ page, request }) => {
    test.setTimeout(150_000);
    await withChatTask(request, "Chat withdrawn", true, async (taskId) => {
      await open(page, taskId);
      await say(page, "elsewhere");
      await expect(page.getByTestId("chat-permission-card")).toBeVisible({ timeout: 20_000 });
      await expect(page.getByTestId("chat-permission-card")).toHaveCount(0, { timeout: 20_000 });
      await idle(page);
      const line = page.getByTestId("chat-activity").filter({ hasText: "Claude withdrew this request" });
      await expect(line).toHaveCount(1);
      await line.locator(".chat-act-line").click();
      await expect(page.getByTestId("chat-decision")).toHaveAttribute("data-status", "withdrawn");
      await expect(page.getByTestId("chat-decision").locator("svg")).toHaveCount(0);
      await noOverflow(page);
      await shot(page, "withdrawn");

      await say(page, "write");
      await expect(page.getByTestId("chat-permission-card")).toBeVisible({ timeout: 20_000 });
      await page.getByTestId("chat-stop").click();
      await expect(page.getByTestId("chat-permission-card")).toHaveCount(0, { timeout: 20_000 });
      await idle(page);
      await expect(page.getByTestId("chat-activity").filter({ hasText: "Claude withdrew this request" })).toHaveCount(2);
    });
  });

  // @covers FR-01.86
  test("a pull request and a notice are one quiet line each, linked only when secure", { tag: ["@FR-01.86"] }, async ({ page, request }) => {
    test.setTimeout(150_000);
    await withChatTask(request, "Chat published", true, async (taskId) => {
      await open(page, taskId);
      await say(page, "publish");
      await expect(page.getByTestId("chat-text").filter({ hasText: "Published." })).toBeVisible({ timeout: 20_000 });
      await idle(page);
      const notices = page.getByTestId("chat-feed-notice");
      await expect(notices).toHaveCount(3); // each was sent twice; the repository change says nothing
      const github = notices.filter({ hasText: "example-org/demo #12" });
      await expect(github.getByRole("link")).toHaveAttribute("href", "https://github.com/example-org/demo/pull/12");
      await expect(github.getByTestId("chat-notice-github")).toBeVisible();
      const plain = notices.filter({ hasText: "demo #3" });
      await expect(plain).toContainText("http://git.example.test/demo/pulls/3");
      await expect(plain.getByRole("link")).toHaveCount(0);
      await expect(notices.filter({ hasText: "Stop hook failed" })).toHaveText("Stop hook failed");
      await noOverflow(page);
      await shot(page, "notices");
    });
  });

  // @covers FR-01.86
  test("a send pressed before the chat is connected says so and goes out once", { tag: ["@FR-01.86"] }, async ({ page, request }) => {
    test.setTimeout(150_000);
    await withChatTask(request, "Chat waiting send", true, async (taskId) => {
      const release = await holdChat(page);
      await size(page);
      await page.goto(`${serverBase()}/tasks/${taskId}`);
      await say(page, "hello");
      await expect(page.getByTestId("chat-waiting")).toContainText("Sends as soon as the chat is connected.");
      await expect(page.getByTestId("chat-input")).toHaveValue("hello");
      await expect(page.getByTestId("chat-input")).toBeEditable();
      await shot(page, "waiting");
      release();
      await expect(page.getByTestId("chat-text").filter({ hasText: "Hello from the stand-in" })).toBeVisible({ timeout: 20_000 });
      await idle(page);
      await expect(page.getByTestId("chat-user")).toHaveCount(1);
      await expect(page.getByTestId("chat-input")).toHaveValue("");
      await expect(page.getByTestId("chat-waiting")).toHaveCount(0);
    });
  });

  // @covers FR-01.86
  test("when the chat does not connect within ten seconds the message stays and the chat says nothing was sent", { tag: ["@FR-01.86"] }, async ({ page, request }) => {
    test.setTimeout(150_000);
    await withChatTask(request, "Chat not sent", true, async (taskId) => {
      await holdChat(page);
      await size(page);
      await page.goto(`${serverBase()}/tasks/${taskId}`);
      await say(page, "hello");
      await expect(page.getByTestId("chat-problem")).toContainText("Not sent. The chat is not connected.", { timeout: 20_000 });
      await expect(page.getByTestId("chat-input")).toHaveValue("hello");
      await expect(page.getByTestId("chat-waiting")).toHaveCount(0);
    });
  });

  // @covers FR-01.86
  test("running agent and shell stand side by side and open their step, whose description is its own line", { tag: ["@FR-01.86"] }, async ({ page, request }) => {
    test.setTimeout(150_000);
    await withChatTask(request, "Chat strip row", true, async (taskId) => {
      await open(page, taskId);
      await say(page, "team");
      const agent = page.getByTestId("chat-running-agent");
      const shell = page.getByTestId("chat-running-shell");
      await expect(agent).toBeVisible({ timeout: 20_000 });
      await expect(shell).toBeVisible();
      const [a, s] = [(await agent.boundingBox())!, (await shell.boundingBox())!];
      expect(Math.abs(a.y - s.y)).toBeLessThanOrEqual(2); // one row
      expect(Math.abs(a.x - s.x)).toBeGreaterThan(40);
      const working = (await page.getByTestId("chat-working").boundingBox())!;
      expect(a.y).toBeGreaterThanOrEqual(working.y + working.height - 1); // below the working line
      // One text line tall everywhere; on a phone or a touch device the touch reaches 44 px through the area around it.
      const opener = shell.getByTestId("chat-running-open");
      const height = (await opener.boundingBox())!.height;
      expect(height).toBeGreaterThanOrEqual(24);
      expect(height).toBeLessThanOrEqual(28);
      if (project() !== "chromium") expect(await opener.evaluate((el) => parseFloat(getComputedStyle(el, "::after").height))).toBeGreaterThanOrEqual(44);
      await noOverflow(page);
      await shot(page, "strip");
      const feedTop = await page.getByTestId("chat-feed").evaluate((el) => el.scrollTop);
      await opener.click();
      await expect(page.getByTestId("chat-step-description")).toHaveText("Dev server");
      const jump = page.getByTestId("chat-jump");
      if (await jump.isVisible()) { // in place the reader left the end: the button stands above the status block, not on it
        const [j, live] = [(await jump.boundingBox())!, (await page.getByTestId("chat-live").boundingBox())!];
        expect(j.y + j.height).toBeLessThanOrEqual(live.y + 1);
      }
      if (project() === "chromium") { // beside the panel the conversation stays as it was: no line opens, nothing scrolls
        const actLine = page.getByTestId("chat-activity").first().locator(".chat-act-line");
        await expect(actLine).toHaveAttribute("aria-expanded", "false");
        await expect(page.getByTestId("chat-step").filter({ visible: true })).toHaveCount(0);
        expect(await page.getByTestId("chat-feed").evaluate((el) => el.scrollTop)).toBe(feedTop);
        await page.getByTestId("chat-step-close").click();
        await expect(opener).toBeFocused();
        await expect(actLine).toHaveAttribute("aria-expanded", "false");
        await opener.click();
      }
      await expect(page.getByTestId("chat-step-input")).toHaveText(/^npm run dev/);
      await expect(page.getByTestId("chat-step-input")).not.toContainText("description");
      await shot(page, "description");
      await idle(page);
    });
  });
});
