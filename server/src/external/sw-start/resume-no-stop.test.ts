/* A "Resume" that says no stop was shown clears none that was recorded since. Invented ids. */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { CliChildSpawnFn } from "../../core/cli-child-spawn.js";
import type { SwChangeDetail } from "../../core/sw-change-reader.js";
import { swOfferedActions } from "../../core/sw-continue.js";
import { SW_QUESTION_GONE } from "../../core/sw-stop-id.js";
import { createSwStartRouter } from "./routes.js";

const idle = { schema_version: 1, id: "a-button", intent: "A button", next_step: "plan", reason: null, stop: null, open_decisions: [], run_active: false, delivery: null, unavailable: null };
const held = { ...idle, next_step: "stop", stop: "Held", question: { question: "Held", answer_kind: "resume" } };
const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function setup(known: object | null, read: object) {
  const dataDir = mkdtempSync(path.join(os.tmpdir(), "sw-nostop-"));
  dirs.push(dataDir);
  const ran: string[] = [];
  const spawn: CliChildSpawnFn = async (command, args) => {
    if (command === "git") return { code: 0, stdout: "worktree /p/w\nbranch refs/heads/change/a-button\n", stderr: "" };
    ran.push(args[2]!);
    return { code: 0, stdout: JSON.stringify(read), stderr: "" };
  };
  const startRun = vi.fn(async () => ({ error: null as string | null }));
  const busy = new Set<string>();
  const app = createSwStartRouter({
    operatorGuard: (_c, next) => next(),
    getProjectById: () => ({ id: "p1", path: "/p", settings: { shipwrightVersion: "2.0" } }) as never,
    hasEntry: () => true, dataDir, startRun, spawn, busy,
    known: () => known as SwChangeDetail | null,
  });
  const post = () =>
    app.request("/api/external/projects/p1/sw-changes/a-button/continue", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ noStop: true }),
    });
  return { post, ran, startRun, busy };
}

describe("Resume where no stop was shown", () => {
  // @covers FR-01.04
  it.each<[string, object | null]>([
    ["the held change shows no stop", idle],
    ["the held change already shows one", held],
    ["nothing is held", null],
  ])("is refused as out of date, and resumes nothing, when %s and one is recorded", async (_name, known) => {
    const { post, ran, startRun, busy } = setup(known, held);
    const res = await post();
    expect([res.status, await res.json()]).toEqual([409, { error: SW_QUESTION_GONE, stale: true }]);
    await vi.waitFor(() => expect(busy.size).toBe(0));
    expect(ran).not.toContain("resume");
    expect(startRun).not.toHaveBeenCalled();
  });

  // @covers FR-01.04
  it("is what a card or page is drawn with only where no stop stands, and then starts the run", async () => {
    expect([swOfferedActions(idle as never).swNoStop, swOfferedActions(held as never).swNoStop]).toEqual([true, undefined]);
    const { post, startRun, busy } = setup(idle, idle);
    expect((await post()).status).toBe(200);
    await vi.waitFor(() => expect(busy.size).toBe(0));
    expect(startRun).toHaveBeenCalledTimes(1);
  });
});
