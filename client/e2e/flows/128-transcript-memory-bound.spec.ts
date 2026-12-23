/*
 * Spec 128 — iterate-2026-12-23-transcript-memory-bound.
 *
 * The task page used to download a session's whole log. Against a seeded log
 * well above the 2 MiB bound this reads every transcript answer off the wire:
 * the first load, the catch-up after the log grew by more than the bound
 * between two polls, and the periodic resync all stay within it, and Mission
 * says that earlier activity is not shown.
 */
import { test, expect, type Page } from "@playwright/test";
import { appendFileSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { homedir } from "node:os";
import { cleanupTaskCwd, seedTask, type SeededTask } from "../helpers/fixtures";

const LIMIT = 2 * 1024 * 1024;
const MB = 1024 * 1024;

interface Answer { requested: URLSearchParams; fromByte: number; toByte: number }

function recordAnswers(page: Page, taskId: string): Answer[] {
  const seen: Answer[] = [];
  page.on("response", (res) => {
    const url = new URL(res.url());
    if (!url.pathname.endsWith(`/tasks/${taskId}/transcript`)) return;
    void res
      .json()
      .then((body: { chunk?: { fromByte: number; toByte: number } }) => {
        if (body.chunk) seen.push({ requested: url.searchParams, fromByte: body.chunk.fromByte, toByte: body.chunk.toByte });
      })
      .catch(() => { /* page closing */ });
  });
  return seen;
}

function filler(sessionId: string, bytes: number, tag: string): string {
  let out = "";
  for (let i = 0; out.length < bytes; i++) {
    out += JSON.stringify({
      type: "assistant",
      sessionId,
      timestamp: "2026-08-31T09:15:00.000Z",
      message: { content: [{ type: "text", text: `${tag}-${i} ${"z".repeat(8000)}` }] },
    }) + "\n";
  }
  return out;
}

test.describe("Transcript memory bound", () => {
  let task: SeededTask | undefined;
  let dir = "";

  test.afterEach(async ({ request }) => {
    await cleanupTaskCwd(request, task);
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  test("no transcript answer carries more than the bound, and Mission says so", { tag: ["@FR-01.02", "@FR-01.66"] }, async ({ page, request }) => {
    // The periodic resync comes after 60 polls of one second.
    test.setTimeout(180_000);
    task = await seedTask(request, { title: "transcript-bound" });
    dir = path.join(homedir(), ".claude", "projects", `e2e-bound-${Date.now()}`);
    mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${task.sessionUuid}.jsonl`);
    writeFileSync(file, filler(task.sessionUuid, 10 * MB, "seed"), "utf-8");

    const answers = recordAnswers(page, task.taskId);
    await page.goto(`/tasks/${task.taskId}`);
    await page.getByTestId("mission-tab-mission").click();
    await expect(page.getByTestId("mission-feed-truncated")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("mission-feed-truncated")).toHaveText("Earlier activity is not shown.");
    await expect(page.getByTestId("mission-feed-session-start")).toHaveCount(0);

    // Grow by more than the bound between two polls.
    const before = answers.length;
    appendFileSync(file, filler(task.sessionUuid, 6 * MB, "burst"), "utf-8");
    const endAfterBurst = () => answers.slice(before).some((a) => a.toByte > 16 * MB - 1);
    await expect.poll(endAfterBurst, { timeout: 30_000 }).toBe(true);

    // A further change moves the fingerprint, so the periodic resync is due.
    const beforeLate = answers.length;
    appendFileSync(file, filler(task.sessionUuid, 1, "late"), "utf-8");
    const resynced = () => answers.slice(beforeLate).some((a) => a.requested.get("fromByte") === "0");
    await expect.poll(resynced, { timeout: 100_000 }).toBe(true);

    for (const a of answers) {
      expect(a.requested.get("tailBytes")).toBe(String(LIMIT));
      expect(a.toByte - a.fromByte).toBeLessThanOrEqual(LIMIT);
    }
    await expect(page.getByTestId("mission-feed-truncated")).toBeVisible();
  });
});
