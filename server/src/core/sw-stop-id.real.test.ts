/*
 * The stop identifier against the real Shipwright 2.0 core, in a throwaway repository: an answer and a Resume
 * carry the `stop_id` of the status, another one is refused and records nothing. Runs only where
 * SHIPWRIGHT_SW_CORE names a checkout of the core (read only: its sw.py and tools are copied).
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createSwContinue } from "../external/sw-start/continue-change.js";
import { createSwRunCommands, swAnswerCommands, SwQuestionGone, type SwAnswerRequest } from "./sw-decide.js";
import { swProjectQuestions } from "./sw-inbox.js";
import type { SwStatus } from "./sw-status-reader.js";
import { SW_QUESTION_GONE } from "./sw-stop-id.js";

const CORE = process.env.SHIPWRIGHT_SW_CORE;
const FIXTURE = fileURLToPath(new URL("../test/fixtures/sw-fixture.py", import.meta.url));
const OTHER = "0".repeat(32);

describe.skipIf(!CORE)("the stop identifier with the real core", () => {
  const root = mkdtempSync(path.join(tmpdir(), "sw-stop-real-"));
  const project = path.join(root, "fx", "project");
  const worktree = path.join(project, ".worktrees", "fixture");
  const python = process.platform === "win32" ? "python" : "python3";
  const flow = createSwContinue({
    dataDir: path.join(root, "data"), startRun: async () => ({ error: null }),
    adder: { add: () => undefined }, refresher: { refresh: async () => undefined },
    changes: { expire: () => undefined, replace: () => undefined },
  });
  const run = (args: string[], cwd: string) => {
    const result = spawnSync(python, args, { cwd, encoding: "utf-8" });
    expect(result.status, result.stderr + result.stdout).toBe(0);
  };
  const read = async () => (await flow.readChange(project, "fixture")) as Awaited<ReturnType<typeof flow.readChange>>;
  const records = () => readFileSync(path.join(worktree, ".shipwright", "changes", "fixture", "events.jsonl"), "utf-8");

  beforeAll(() => {
    run([FIXTURE, path.join(root, "fx"), CORE!], root);
    run(["-m", "sw", "--client", "claude", "--mode", "guided", "start", "fixture", "Change the product"], project);
  }, 120_000);
  afterAll(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));

  it("refuses a Resume for another stop, records nothing, and resumes the shown one", async () => {
    run(["-m", "sw", "stop", "fixture", "Stopped to look"], worktree);
    const shown = (await read()).stop_id!;
    expect(shown).toMatch(/^[0-9a-f]{32}$/);
    const before = records();
    expect(await flow.continueChange({ id: "p", path: project }, "fixture", { stopId: OTHER }))
      .toEqual({ error: SW_QUESTION_GONE, stale: true });
    expect(records()).toBe(before);
    expect(await flow.continueChange({ id: "p", path: project }, "fixture", { stopId: shown })).toEqual({});
    expect((await read()).next_step).not.toBe("stop");
  }, 180_000);

  it("answers a question and resumes with the identifier it was shown with, and refuses another", async () => {
    const stop = [
      "import tools.sw_run as r; from sw import Change; from tools.sw_control import update_state",
      "c = Change('fixture'); q = dict(question='Which way?', type='engineering', affected=['FR-01.01'])",
      "r.commit_records(*update_state(c, 'stop', ['asked'], question=q), change=c)",
    ].join("\n");
    run(["-c", stop], worktree);
    const status = { schema_version: 1, changes: [await read()] } as unknown as SwStatus;
    const action = swProjectQuestions("p", { status, error: null })[0]!.action!;
    expect(action).toMatchObject({ type: "answer", stopId: expect.stringMatching(/^[0-9a-f]{32}$/) });
    if (action.type !== "answer") throw new Error("no answer offered");
    const commands = (request: SwAnswerRequest) => {
      const plan = swAnswerCommands(status, "fixture", request);
      if (!("commands" in plan)) throw new Error(plan.refused);
      return plan.commands;
    };
    const send = createSwRunCommands();
    const before = records();
    await expect(send(project, "fixture", commands({ ...action, answer: "Left.", stopId: OTHER }))).rejects.toThrow(SwQuestionGone);
    expect(records()).toBe(before);
    await send(project, "fixture", commands({ ...action, answer: "Left." }));
    expect((await read()).next_step).not.toBe("stop");
  }, 180_000);
});
