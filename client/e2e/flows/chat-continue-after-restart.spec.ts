/*
 * chat-continue-after-restart.spec.ts - a chat whose turn was running when the Command Center restarted continues by itself and
 * shows one muted line instead of a message; a chat whose turn had ended stays as it was (FR-01.86). Real browser, isolated
 * stack: the harness kills its server and starts it again. The CLI is the stand-in fake-claude.mjs; "[die-on-eof]" makes its
 * running turn end with the server, as the real CLI's does.
 */
import { test, expect, type APIRequestContext } from "@playwright/test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { idle, say, serverBase, withChatTask } from "../helpers/chat-task";
import { assertHomeIsUnderTemp } from "../helpers/leads-home-guard";

const readHome = async (...parts: string[]) => {
  assertHomeIsUnderTemp(undefined, undefined, "the server's files");
  return fs.readFile(path.join(os.homedir(), ...parts), "utf8").catch(() => "");
};
const entryOf = async (taskId: string) =>
  (JSON.parse((await readHome(".shipwright-webui", `chat-live-${process.env.PORT}.json`)) || "{}") as { chats?: Record<string, { turn?: boolean }> }).chats?.[taskId];
const startsOf = async (session: string) => (await readHome(".claude", "fake-claude-starts.log")).split("\n").filter((l) => l.startsWith(session)).map((l) => l.split(" ")[1]);
async function sessionOf(request: APIRequestContext, taskId: string): Promise<string> {
  const body = (await (await request.get(`/api/external/tasks/${taskId}`)).json()) as { sessionUuid?: string; task?: { sessionUuid: string } };
  return (body.task?.sessionUuid ?? body.sessionUuid)!;
}
/**
 * The loop guard skips a reconnect after three rounds within ten minutes, and every spec shares one server record. So this spec
 * starts from no rounds and leaves none behind: the file is rewritten and the server, which holds the rounds in memory, restarted.
 */
async function forgetRounds() {
  const file = path.join(os.homedir(), ".shipwright-webui", `chat-live-${process.env.PORT}.json`);
  const raw = await readHome(".shipwright-webui", `chat-live-${process.env.PORT}.json`);
  if (raw) await fs.writeFile(file, JSON.stringify({ ...(JSON.parse(raw) as object), rounds: [] }), "utf8");
}
const LINE = "Continued after a restart of the Command Center.";

test.describe("a turn cut off by a restart of the Command Center", () => {
  test.afterEach(async ({ request }) => {
    await forgetRounds();
    expect((await request.post("/__e2e/restart-server")).status()).toBe(204);
  });

  // @covers FR-01.86
  test("continues by itself with one muted line; a finished turn does not", { tag: ["@FR-01.86"] }, async ({ page, request }) => {
    test.setTimeout(240_000);
    await withChatTask(request, "Continue running [die-on-eof]", true, async (runId) => {
      await withChatTask(request, "Continue finished", true, async (doneId) => {
        const [run, done] = [await sessionOf(request, runId), await sessionOf(request, doneId)];
        await page.goto(`${serverBase()}/tasks/${doneId}`);
        await say(page, "hello");
        await idle(page);
        await page.goto(`${serverBase()}/tasks/${runId}`);
        await say(page, "hold"); // a tool runs and nothing more comes
        await expect(page.getByTestId("chat-pane")).toHaveAttribute("data-status", "running", { timeout: 20_000 });
        await expect.poll(async () => (await entryOf(runId))?.turn).toBe(true);
        await page.goto("about:blank"); // nobody is watching while the server is away

        await forgetRounds();
        expect((await request.post("/__e2e/restart-server")).status()).toBe(204);
        // The chat waits until its session file, written just before the restart, has been quiet for 30 s.
        await expect.poll(() => startsOf(run), { timeout: 90_000 }).toEqual(["new", "resume"]);

        await page.goto(`${serverBase()}/tasks/${runId}`);
        await expect(page.getByTestId("chat-continued")).toHaveText(LINE, { timeout: 30_000 });
        await idle(page);
        await expect(page.getByTestId("chat-user")).toHaveCount(1); // the fixed message is no bubble
        await page.reload();
        await expect(page.getByTestId("chat-continued")).toHaveText(LINE, { timeout: 30_000 });
        await expect(page.getByTestId("chat-user")).toHaveCount(1);

        await page.goto(`${serverBase()}/tasks/${doneId}`);
        await expect(page.getByTestId("chat-user")).toHaveCount(1, { timeout: 20_000 });
        await expect(page.getByTestId("chat-continued")).toHaveCount(0);
        expect(await startsOf(done)).toEqual(["new"]);
      });
    });
  });
});
