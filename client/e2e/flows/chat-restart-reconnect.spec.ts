/*
 * chat-restart-reconnect.spec.ts - after a restart of the Command Center the chats that were running with Remote Control on connect
 * again without a message, the others do not start (FR-01.86, iterate-2026-12-22-chat-stays-reachable) in a real browser on the
 * isolated stack. The harness kills its server and starts it again; the CLI is the stand-in fake-claude.mjs, which notes every start.
 */
import { test, expect, type APIRequestContext, type Page } from "@playwright/test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { idle, say, serverBase, withChatTask } from "../helpers/chat-task";
import { assertHomeIsUnderTemp } from "../helpers/leads-home-guard";

const readHome = async (...parts: string[]) => {
  assertHomeIsUnderTemp(undefined, undefined, "the server's files");
  return fs.readFile(path.join(os.homedir(), ...parts), "utf8").catch(() => "");
};
const recorded = async (): Promise<string[]> =>
  Object.keys((JSON.parse((await readHome(".shipwright-webui", `chat-live-${process.env.PORT}.json`)) || "{}") as { chats?: object }).chats ?? {});

async function sessionOf(request: APIRequestContext, taskId: string): Promise<string> {
  const body = (await (await request.get(`/api/external/tasks/${taskId}`)).json()) as { sessionUuid?: string; task?: { sessionUuid: string } };
  return (body.task?.sessionUuid ?? body.sessionUuid)!;
}
const startsOf = async (session: string) => (await readHome(".claude", "fake-claude-starts.log")).split("\n").filter((l) => l.startsWith(session)).map((l) => l.split(" ")[1]);

/** A chat with one finished turn; its process keeps running. */
async function talk(page: Page, taskId: string) {
  await page.goto(`${serverBase()}/tasks/${taskId}`);
  await expect(page.getByTestId("chat-input")).toBeEnabled({ timeout: 15_000 });
  await say(page, "hello");
  await expect(page.getByTestId("chat-text").first()).toContainText("Hello from the stand-in", { timeout: 20_000 });
  await idle(page);
}
const rc = (page: Page) => page.locator('[data-testid="env-rc-state"]:visible').first();

test.describe("chats after a restart of the Command Center", () => {
  // @covers FR-01.86
  test("a running chat with Remote Control on is connected again without a message, one with it off stays at rest", { tag: ["@FR-01.86"] }, async ({ page, request }) => {
    test.setTimeout(240_000);
    await withChatTask(request, "Restart on", true, async (onId) => {
      await withChatTask(request, "Restart off", true, async (offId) => {
        const [on, off] = [await sessionOf(request, onId), await sessionOf(request, offId)];
        await talk(page, offId);
        await talk(page, onId);
        await page.locator('[data-testid="env-rc-switch"]:visible').first().click();
        await expect(rc(page)).toHaveAttribute("data-state", "connected", { timeout: 20_000 });
        await expect.poll(recorded).toEqual(expect.arrayContaining([onId, offId]));
        await page.goto("about:blank"); // nobody is watching while the server is away

        expect((await request.post("/__e2e/restart-server")).status()).toBe(204);
        // The chat waits until its session file, written just before the restart, has been quiet for 30 s.
        await expect.poll(() => startsOf(on), { timeout: 90_000 }).toEqual(["new", "resume"]);
        await expect.poll(recorded).toEqual([onId]);

        await page.goto(`${serverBase()}/tasks/${onId}`);
        await expect(rc(page)).toHaveAttribute("data-state", "connected", { timeout: 20_000 });
        await idle(page);
        await expect(page.getByTestId("chat-user")).toHaveCount(1); // no message was sent for it

        await page.goto(`${serverBase()}/tasks/${offId}`);
        await expect(page.getByTestId("chat-user")).toHaveCount(1, { timeout: 20_000 });
        await expect(rc(page)).toHaveAttribute("data-state", "off");
        expect(await startsOf(off)).toEqual(["new"]);
      });
    });
  });
});
