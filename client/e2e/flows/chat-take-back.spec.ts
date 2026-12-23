/*
 * chat-take-back.spec.ts - a message that waits behind a running turn can be edited or removed (FR-01.86) in a real browser
 * on the isolated stack. The CLI is the stand-in fake-claude.mjs: it keeps a queue like the real one, honours the cancel,
 * and has title switches for an old version, a message already started and a slow answer.
 */
import { test, expect, type Page } from "@playwright/test";

import { idle, say, serverBase, withChatTask } from "../helpers/chat-task";

const phone = () => test.info().project.name === "mobile-chromium";
const touch = () => test.info().project.name !== "chromium";

const open = async (page: Page, taskId: string) => {
  await page.goto(`${serverBase()}/tasks/${taskId}`);
  await expect(page.getByTestId("chat-input")).toBeEnabled({ timeout: 15_000 });
  if (phone()) await page.getByTestId("pane-tab-terminal").click(); // on a phone the chat is one of the page's tabs
  await expect(page.getByTestId("chat-input")).toBeVisible();
};
/** A turn that runs until it is stopped. */
const busy = async (page: Page) => {
  await say(page, "hold");
  await expect(page.getByTestId("chat-pane")).toHaveAttribute("data-status", "running", { timeout: 20_000 });
};
const queueBehind = async (page: Page, text: string) => {
  await say(page, text);
  await expect(page.getByTestId("chat-queued").last()).toBeVisible({ timeout: 10_000 });
};
const stop = async (page: Page) => {
  await page.getByTestId("chat-stop").click();
  await idle(page);
};
const bubble = (page: Page, text: string) => page.getByTestId("chat-user").filter({ hasText: text });
const field = (page: Page) => page.getByTestId("chat-input");

test.describe("taking a waiting message back", () => {
  // @covers FR-01.86
  test("Edit puts it back into the field before the draft, and it never runs", { tag: ["@FR-01.86"] }, async ({ page, request }) => {
    test.setTimeout(90_000);
    await withChatTask(request, "Edit waiting", true, async (taskId) => {
      await open(page, taskId);
      await busy(page);
      await queueBehind(page, "second thought");
      await field(page).fill("my draft");
      const edit = page.getByTestId("chat-edit-waiting");
      const box = (await edit.boundingBox())!;
      if (touch()) expect(box.height).toBeGreaterThanOrEqual(44);
      else expect(box.height).toBeLessThan(40);
      await edit.click();
      await expect(bubble(page, "second thought")).toHaveCount(0);
      await expect(field(page)).toHaveValue("second thought\n\nmy draft");
      if (!touch()) await expect(field(page)).toBeFocused();
      else await expect(field(page)).not.toBeFocused();
      await expect(page.getByTestId("chat-pane")).toHaveAttribute("data-status", "running"); // the running turn continues
      await stop(page);
      await expect(page.getByTestId("chat-user")).toHaveCount(1);
      await expect(page.getByTestId("chat-feed")).not.toContainText("echo: second thought");
    });
  });

  // @covers FR-01.86
  test("Remove takes it away and leaves the field as it is; the message behind it still runs", { tag: ["@FR-01.86"] }, async ({ page, request }) => {
    test.setTimeout(90_000);
    await withChatTask(request, "Remove waiting", true, async (taskId) => {
      await open(page, taskId);
      await busy(page);
      await queueBehind(page, "drop this one");
      await queueBehind(page, "but run this one");
      await field(page).fill("keep me");
      await bubble(page, "drop this one").getByTestId("chat-remove-waiting").click();
      await expect(bubble(page, "drop this one")).toHaveCount(0);
      await expect(field(page)).toHaveValue("keep me");
      await page.getByTestId("chat-stop").click();
      await expect(page.getByTestId("chat-feed")).toContainText("echo: but run this one", { timeout: 20_000 });
      await idle(page);
      await expect(page.getByTestId("chat-feed")).not.toContainText("drop this one");
    });
  });

  // @covers FR-01.86
  test("an older message keeps waiting when a newer one is started first, and can still be removed", { tag: ["@FR-01.86"] }, async ({ page, request }) => {
    test.setTimeout(90_000);
    await withChatTask(request, "Newest first [newest-first]", true, async (taskId) => {
      await open(page, taskId);
      await busy(page);
      await queueBehind(page, "older one");
      await queueBehind(page, "hold");
      await page.getByTestId("chat-stop").click();
      await expect(bubble(page, "hold").last().getByTestId("chat-queued")).toHaveCount(0, { timeout: 20_000 }); // the newer one runs
      await expect(bubble(page, "older one").getByTestId("chat-queued")).toBeVisible();
      await bubble(page, "older one").getByTestId("chat-remove-waiting").click();
      await expect(bubble(page, "older one")).toHaveCount(0);
      await stop(page);
      await expect(page.getByTestId("chat-feed")).not.toContainText("older one");
    });
  });

  // @covers FR-01.86
  test("a message Claude has already started on stays, with a quiet note", { tag: ["@FR-01.86"] }, async ({ page, request }) => {
    test.setTimeout(90_000);
    await withChatTask(request, "Started already [take-late]", true, async (taskId) => {
      await open(page, taskId);
      await busy(page);
      await queueBehind(page, "too late");
      await field(page).fill("keep me");
      await page.getByTestId("chat-edit-waiting").click();
      await expect(page.getByTestId("chat-take-back-note")).toHaveText("Claude has already started on this message");
      await expect(bubble(page, "too late")).toHaveCount(1);
      await expect(page.getByTestId("chat-edit-waiting")).toHaveCount(0);
      await expect(field(page)).toHaveValue("keep me");
      await stop(page);
      await expect(page.getByTestId("chat-take-back-note")).toHaveCount(0);
    });
  });

  // @covers FR-01.86
  test("a version that cannot take a message back offers neither action after the first try", { tag: ["@FR-01.86"] }, async ({ page, request }) => {
    test.setTimeout(90_000);
    await withChatTask(request, "Old version [no-take-back]", true, async (taskId) => {
      await open(page, taskId);
      await busy(page);
      await queueBehind(page, "stays");
      await page.getByTestId("chat-remove-waiting").click();
      await expect(page.getByTestId("chat-take-back-note")).toHaveText("Claude Code could not take this message back");
      await expect(page.getByTestId("chat-remove-waiting")).toHaveCount(0);
      await expect(page.getByTestId("chat-edit-waiting")).toHaveCount(0);
      await queueBehind(page, "also stays");
      await expect(page.getByTestId("chat-edit-waiting")).toHaveCount(0);
      await page.getByTestId("chat-stop").click();
      await expect(page.getByTestId("chat-feed")).toContainText("echo: also stays", { timeout: 20_000 });
    });
  });

  // @covers FR-01.86
  test("with two pages the message leaves both and its text returns only where Edit was chosen", { tag: ["@FR-01.86"] }, async ({ page, context, request }) => {
    test.setTimeout(120_000);
    await withChatTask(request, "Two pages", true, async (taskId) => {
      await open(page, taskId);
      const other = await context.newPage();
      await open(other, taskId);
      await busy(page);
      await queueBehind(page, "from the first page");
      await expect(bubble(other, "from the first page")).toHaveCount(1);
      await page.getByTestId("chat-edit-waiting").click();
      await expect(field(page)).toHaveValue("from the first page");
      await expect(bubble(page, "from the first page")).toHaveCount(0);
      await expect(bubble(other, "from the first page")).toHaveCount(0);
      await expect(field(other)).toHaveValue("");
      await stop(page);
      await other.close();
    });
  });

  // @covers FR-01.86
  test("when the asking page is gone the message reads Not sent and can be restored or removed elsewhere", { tag: ["@FR-01.86"] }, async ({ page, request }) => {
    test.setTimeout(120_000);
    await withChatTask(request, "Gone asker [slow-take-back]", true, async (taskId) => {
      await open(page, taskId);
      await busy(page);
      await queueBehind(page, "left behind");
      await queueBehind(page, "left as well");
      await bubble(page, "left behind").getByTestId("chat-edit-waiting").click();
      await bubble(page, "left as well").getByTestId("chat-edit-waiting").click();
      await expect(bubble(page, "left behind").getByTestId("chat-queued")).toHaveText("Taking it back...");
      await page.goto("about:blank");
      await page.waitForTimeout(3500); // Claude Code answers while nobody can receive the text
      await open(page, taskId);
      await expect(bubble(page, "left behind").getByTestId("chat-not-sent")).toBeVisible();
      await bubble(page, "left behind").getByTestId("chat-restore").click();
      await expect(field(page)).toHaveValue("left behind");
      await expect(bubble(page, "left behind")).toHaveCount(0);
      await bubble(page, "left as well").getByTestId("chat-remove-waiting").click();
      await expect(bubble(page, "left as well")).toHaveCount(0);
      await expect(field(page)).toHaveValue("left behind");
      await stop(page);
    });
  });

  // @covers FR-01.86
  test("a waiting message whose Claude process ends reads Not sent and can be restored", { tag: ["@FR-01.86"] }, async ({ page, request }) => {
    test.setTimeout(90_000);
    await withChatTask(request, "Crash [die-while-waiting]", true, async (taskId) => {
      await open(page, taskId);
      await busy(page);
      await queueBehind(page, "never started");
      await expect(bubble(page, "never started").getByTestId("chat-not-sent")).toBeVisible({ timeout: 20_000 });
      await expect(bubble(page, "never started").getByTestId("chat-remove-waiting")).toBeVisible();
      await bubble(page, "never started").getByTestId("chat-restore").click();
      await expect(field(page)).toHaveValue("never started");
      await expect(bubble(page, "never started")).toHaveCount(0);
    });
  });

  // @covers FR-01.86
  test("a message picked up mid-turn is still there, at its place, after a restart", { tag: ["@FR-01.86"] }, async ({ page, request }) => {
    test.skip(test.info().project.name !== "chromium", "one restart of the harness server is enough");
    test.setTimeout(120_000);
    await withChatTask(request, "Picked up", true, async (taskId) => {
      await open(page, taskId);
      await say(page, "pickup");
      await expect(page.getByTestId("chat-pane")).toHaveAttribute("data-status", "running", { timeout: 20_000 });
      await say(page, "join in");
      await expect(page.getByTestId("chat-feed")).toContainText("Picked up: join in", { timeout: 30_000 });
      await idle(page);
      await page.goto("about:blank");
      expect((await request.post("/__e2e/restart-server")).status()).toBe(204);
      await open(page, taskId);
      await expect(page.getByTestId("chat-user")).toHaveCount(2, { timeout: 20_000 });
      await expect(page.getByTestId("chat-user").nth(1)).toHaveText("join in");
      const [picked, answer] = await Promise.all([bubble(page, "join in").last().boundingBox(), page.getByTestId("chat-text").last().boundingBox()]);
      expect(picked!.y).toBeLessThan(answer!.y);
    });
  });
});
