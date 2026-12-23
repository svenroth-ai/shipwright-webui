/*
 * chat-older-messages.spec.ts — the older sections of the earlier conversation are loaded when the reader scrolls up to
 * their offer, or by its button (FR-01.86).
 * The conversation is a session file written into the isolated stack's temp home before the chat opens; the CLI
 * is the scripted stand-in fake-claude.mjs.
 */
import { test, expect, type APIRequestContext, type Page } from "@playwright/test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { idle, openTracked, say, serverBase, withChatTask } from "../helpers/chat-task";
import { assertHomeIsUnderTemp } from "../helpers/leads-home-guard";

const phone = (): boolean => test.info().project.name === "mobile-chromium";
const SHOTS = process.env.CHAT_SHOTS;
const shot = async (page: Page, name: string) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}-${test.info().project.name}.png`) }); };

const line = (type: "user" | "assistant", content: unknown) => JSON.stringify({ type, message: { role: type, content } });
const talk = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => {
  const n = from + i;
  return n % 2 === 0 ? line("user", `question ${n}`) : line("assistant", [{ type: "text", text: `answer ${n}` }]);
});
const tools = (names: string[]) => names.flatMap((n) => [line("assistant", [{ type: "tool_use", id: `toolu_${n}`, name: "Bash", input: { command: `echo ${n}` } }]), line("user", [{ type: "tool_result", tool_use_id: `toolu_${n}`, content: n }])]);

async function seed(request: APIRequestContext, taskId: string, lines: string[]): Promise<void> {
  assertHomeIsUnderTemp(undefined, undefined, "a seeded session file");
  const body = (await (await request.get(`/api/external/tasks/${taskId}`)).json()) as { task?: { sessionUuid: string; cwd: string }; sessionUuid?: string; cwd?: string };
  const task = body.task ?? (body as { sessionUuid: string; cwd: string });
  const cwd = await fs.realpath(task.cwd!);
  const dir = path.join(os.homedir(), ".claude", "projects", cwd.replace(/[^A-Za-z0-9]/g, "-"));
  await fs.mkdir(dir, { recursive: true });
  const file = path.join(dir, `${task.sessionUuid}.jsonl`);
  await fs.writeFile(file, `${lines.join("\n")}\n`, "utf8");
  const old = new Date(Date.now() - 3_600_000); // not a session that may be live elsewhere
  await fs.utimes(file, old, old);
}

async function open(page: Page, taskId: string): Promise<void> {
  if (test.info().project.name !== "tablet-touch") await page.setViewportSize(phone() ? { width: 390, height: 844 } : { width: 1440, height: 900 });
  await openTracked(page, `${serverBase()}/tasks/${taskId}`);
  await expect(page.getByTestId("chat-input")).toBeEnabled({ timeout: 15_000 });
}
const button = (page: Page) => page.getByTestId("chat-older-button");
const firstRow = (page: Page) => page.getByTestId("chat-feed").evaluate((el) => {
  const row = el.querySelector<HTMLElement>(".chat-column > [data-row-key]")!;
  return { key: row.dataset.rowKey!, top: row.getBoundingClientRect().top };
});
const topOf = (page: Page, key: string) => page.locator(`[data-row-key="${key}"]`).evaluate((el) => el.getBoundingClientRect().top);
const toTop = (page: Page) => page.getByTestId("chat-feed").evaluate((el) => { el.scrollTop = 0; });
/** Scroll to the top and note the first message in the same step: the next part loads by itself right after. */
const scrollUp = (page: Page) => page.getByTestId("chat-feed").evaluate((el) => {
  el.scrollTop = 0;
  const row = el.querySelector<HTMLElement>(".chat-column > [data-row-key]")!;
  return { key: row.dataset.rowKey!, top: row.getBoundingClientRect().top };
});
/**
 * Scroll up until `done` holds. One jump is not enough for a script: a render of the feed that lands before the
 * jump's scroll event still counts the reader as at the end and pins them there again.
 */
const scrollUpUntil = (page: Page, done: () => Promise<void>, jump: () => Promise<unknown> = () => toTop(page)) =>
  expect(async () => { await jump(); await done(); }).toPass({ timeout: 20_000 });
/** Every request for older messages the page makes from now on. */
const asked = (page: Page) => {
  const seen: string[] = [];
  page.on("request", (r) => { if (/\/api\/chat\/[^/]+\/older$/.test(r.url())) seen.push(r.url()); });
  return seen;
};
/** Without IntersectionObserver the offer's button is the only way: the tests of the button stand on that. */
const buttonOnly = (page: Page) => page.addInitScript(() => { Reflect.deleteProperty(window, "IntersectionObserver"); });

test.describe("older messages of a chat", () => {
  // @covers FR-01.86
  test("scrolling to the top of a long conversation loads it section by section to its beginning, the viewed message stays put", { tag: ["@FR-01.86"] }, async ({ page, request }) => {
    test.setTimeout(150_000);
    await withChatTask(request, "Chat older long", true, async (taskId) => {
      await seed(request, taskId, talk(0, 1000));
      const requests = asked(page);
      await open(page, taskId);
      await expect(button(page)).toHaveText("Show older messages");
      await expect(page.getByText("question 0", { exact: true })).toHaveCount(0);
      await page.waitForTimeout(500); // the chat opens at its end: the offer is far above, nothing loads
      expect(requests).toHaveLength(0);
      let before = { key: "", top: 0 };
      await scrollUpUntil(page, () => expect(page.getByTestId("chat-older-section")).toHaveCount(1, { timeout: 2_000 }), async () => { before = await scrollUp(page); });
      await expect.poll(async () => Math.abs((await topOf(page, before.key)) - before.top)).toBeLessThanOrEqual(2);
      await page.waitForTimeout(500); // the offer is out of view again: one part per visit
      expect(requests).toHaveLength(1);
      await shot(page, "older-loaded");
      await scrollUpUntil(page, () => expect(page.getByText("question 0", { exact: true })).toHaveCount(1, { timeout: 2_000 }));
      await expect(page.getByText("answer 999", { exact: true })).toHaveCount(1);
      await expect(page.getByTestId("chat-older")).toHaveCount(0); // the beginning: the offer is gone
      await expect(page.getByTestId("chat-user")).toHaveCount(500);
      expect(requests).toHaveLength(2);
    });
  });

  // @covers FR-01.86
  test("a chat that fits the screen keeps its messages in place; a failed read says so and can be retried", async ({ page, request }) => {
    test.setTimeout(150_000);
    await withChatTask(request, "Chat older short", true, async (taskId) => {
      const filler = Array.from({ length: 3000 }, () => JSON.stringify({ type: "system", note: "x".repeat(1000) }));
      await seed(request, taskId, [...talk(0, 4), ...filler, ...talk(4, 6)]);
      let fail = true;
      let release = () => undefined as void;
      const held = new Promise<void>((r) => { release = r; });
      await page.route("**/api/chat/*/older", async (route) => {
        if (!fail) return route.continue();
        await held;
        return route.fulfill({ status: 503, json: { error: "history_timeout" } });
      });
      const requests = asked(page);
      await open(page, taskId); // everything fits the screen: the offer is in view and loads by itself
      await expect(page.getByTestId("chat-user")).toHaveCount(1);
      const before = await firstRow(page);
      await expect(button(page)).toHaveText("Loading older messages...");
      await shot(page, "older-loading");
      release();
      await expect(page.getByTestId("chat-older-note")).toHaveText("Older messages could not be loaded.");
      await expect(button(page)).toHaveText("Try again");
      await shot(page, "older-failed");
      await page.waitForTimeout(1_000);
      expect(requests).toHaveLength(1); // a failed load does not repeat by itself
      fail = false;
      await button(page).click();
      await expect(page.getByText("question 0", { exact: true })).toHaveCount(1);
      // It all fits the screen: there is nothing to scroll, so the message moves down but stays in view.
      await expect(page.locator(`[data-row-key="${before.key}"]`)).toBeInViewport();
      await expect(page.getByTestId("chat-older")).toHaveCount(0);
    });
  });

  // @covers FR-01.86
  test("in a chat that fits the screen the viewed message moves down but stays in view", { tag: ["@FR-01.86"] }, async ({ page, request }) => {
    test.setTimeout(120_000);
    await withChatTask(request, "Chat older fits", true, async (taskId) => {
      const filler = Array.from({ length: 3000 }, () => JSON.stringify({ type: "system", note: "x".repeat(1000) }));
      await seed(request, taskId, [...talk(0, 4), ...filler, ...talk(4, 6)]);
      await buttonOnly(page);
      await open(page, taskId);
      await expect(page.getByTestId("chat-user")).toHaveCount(1);
      const before = await firstRow(page);
      const offer = (await page.getByTestId("chat-older").boundingBox())!.height;
      await button(page).click();
      await expect(page.getByTestId("chat-user")).toHaveCount(3);
      // Everything fits: there is nothing to scroll, so the message cannot keep its pixel (H-4). It moves down and stays in view.
      expect(await page.getByTestId("chat-feed").evaluate((el) => [el.scrollTop, el.scrollHeight - el.clientHeight])).toEqual([0, 0]);
      // Down by exactly what was put above it: the section, less the offer that went away.
      const section = (await page.getByTestId("chat-older-section").boundingBox())!.height;
      expect(Math.abs((await topOf(page, before.key)) - before.top - (section - offer))).toBeLessThanOrEqual(2);
      await expect(page.locator(`[data-row-key="${before.key}"]`)).toBeInViewport({ ratio: 1 });
    });
  });

  // @covers FR-01.86
  test("loading the last part by keyboard puts the focus on the first loaded message", { tag: ["@FR-01.86"] }, async ({ page, request }) => {
    test.setTimeout(120_000);
    await withChatTask(request, "Chat older focus", true, async (taskId) => {
      await seed(request, taskId, talk(0, 500));
      await buttonOnly(page);
      await open(page, taskId);
      await page.route("**/api/chat/*/older", async (route) => { await new Promise((r) => setTimeout(r, 300)); await route.continue(); }); // long enough for the loading state
      await button(page).focus();
      await page.keyboard.press("Enter");
      await expect(button(page)).toHaveAttribute("aria-disabled", "true");
      await expect(button(page)).toBeFocused();
      await expect(page.getByTestId("chat-older")).toHaveCount(0);
      const first = page.getByTestId("chat-feed").locator("[data-row-key]").first();
      await expect(first).toContainText("question 0");
      await expect(first).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(first).not.toHaveAttribute("tabindex", /./);
    });
  });

  // @covers FR-01.86
  test("an empty part says so and keeps the offer; a changed history withdraws it", async ({ page, request }) => {
    test.setTimeout(120_000);
    await withChatTask(request, "Chat older states", true, async (taskId) => {
      await seed(request, taskId, talk(0, 1000));
      await open(page, taskId);
      let status = 200;
      await page.route("**/api/chat/*/older", (route) => route.fulfill(status === 200 ? { status, json: { items: [], before: 1 } } : { status, json: { error: "history_changed" } }));
      // The offer comes into view and loads by itself.
      await scrollUpUntil(page, () => expect(page.getByTestId("chat-older-note")).toHaveText("Nothing to show in this part.", { timeout: 2_000 }));
      await shot(page, "older-nothing");
      status = 409;
      await button(page).click();
      await expect(page.getByTestId("chat-older-note")).toContainText("The history changed");
      await expect(button(page)).toHaveCount(0);
      await shot(page, "older-changed");
    });
  });

  // @covers FR-01.86
  test("an activity group at the seam stays two groups, and a section loads while a turn streams", async ({ page, request }) => {
    test.setTimeout(150_000);
    await withChatTask(request, "Chat older seam", true, async (taskId) => {
      // The latest 400 items begin in the middle of six consecutive tool calls.
      await seed(request, taskId, [...talk(0, 100), ...tools(["a", "b", "c", "d", "e", "f"]), ...talk(100, 497)]);
      await open(page, taskId);
      await say(page, "step"); // a turn that runs for ~7 s
      await expect(page.getByTestId("chat-stop")).toBeVisible();
      await scrollUpUntil(page, () => expect(page.getByTestId("chat-older-section")).toHaveCount(1, { timeout: 2_000 }));
      await expect(page.getByTestId("chat-stop")).toBeVisible(); // still streaming
      await expect(page.getByTestId("chat-older-section").getByTestId("chat-activity")).toHaveCount(1);
      await expect(page.locator(".chat-column > [data-row-key] [data-testid='chat-activity']").first()).toBeVisible();
      await expect(page.getByText("question 0", { exact: true })).toHaveCount(1);
      await idle(page);
      await expect(page.getByTestId("chat-older-section")).toHaveCount(1);
    });
  });
});
