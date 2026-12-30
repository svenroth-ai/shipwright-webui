/* "Resume" answers from what the operator was shown and runs `sw` behind the answer. Invented ids. */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { CliChildSpawnFn } from "../../core/cli-child-spawn.js";
import type { SwChangeDetail } from "../../core/sw-change-reader.js";
import { swStandingRunFailure, swRunFolder } from "../../core/sw-last-run.js";
import { swFailureSentence, swForgetFailure } from "../../core/sw-late-failures.js";
import { createSwStartRouter } from "./routes.js";

const change = { schema_version: 1, id: "a-button", intent: "A button", next_step: "plan", run_active: false, delivery: null, unavailable: null };
const answer = (stdout: string, code = 0) => ({ code, stdout, stderr: "" });
const URL = "/api/external/projects/p1/sw-changes/a-button/continue";
const dirs: string[] = [];
afterEach(() => {
  swForgetFailure("p1", "a-button");
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function setup(held: Partial<SwChangeDetail> | null, spawn: CliChildSpawnFn) {
  const dataDir = mkdtempSync(path.join(os.tmpdir(), "sw-later-"));
  dirs.push(dataDir);
  const startRun = vi.fn(async () => ({ error: null as string | null }));
  const busy = new Set<string>();
  const app = createSwStartRouter({
    operatorGuard: (_c, next) => next(),
    getProjectById: () => ({ id: "p1", path: "/p", settings: { shipwrightVersion: "2.0" } }) as never,
    hasEntry: () => true, dataDir, startRun, spawn, busy,
    known: () => (held ? ({ ...change, ...held } as SwChangeDetail) : null),
  });
  const post = (body?: object) => app.request(URL, { method: "POST", ...(body ? { body: JSON.stringify(body) } : {}) });
  return { post, startRun, busy, dataDir };
}

const sw = (read: object): CliChildSpawnFn =>
  async (command) => (command === "git" ? answer("worktree /p/w\nbranch refs/heads/change/a-button\n") : answer(JSON.stringify(read)));

// @covers FR-01.01
describe("Resume answered before sw ran", () => {
  it("answers at once, starts one run for two clicks or two tabs, and lets go when sw is through", async () => {
    let release = () => {};
    const gate = new Promise<void>((done) => (release = done));
    const spawn = vi.fn<CliChildSpawnFn>(async (command, args, options) => {
      await gate;
      return sw(change)(command, args, options);
    });
    const { post, startRun, busy } = setup({}, spawn);
    const answers = await Promise.all([post(), post()]);
    expect(answers.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await post()).status).toBe(409);
    expect(startRun).not.toHaveBeenCalled();
    release();
    await vi.waitFor(() => expect(busy.size).toBe(0));
    expect(startRun).toHaveBeenCalledTimes(1);
  });

  it.each<[string, Partial<SwChangeDetail>, RegExp]>([
    ["delivered", { delivery: { status: "delivered" } }, /already delivered/],
    ["worked on", { run_active: true }, /already working/],
  ])("refuses at once, with its sentence, a change that is %s", async (_name, held, words) => {
    const { post, startRun, busy } = setup(held, sw(change));
    const res = await post();
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: string }).error).toMatch(words);
    expect(startRun).not.toHaveBeenCalled();
    expect(busy.size).toBe(0);
  });

  it("leaves why it did not work where the page and the Inbox look", async () => {
    // What was shown allows it; the read before the write does not.
    const { post, busy, dataDir } = setup({}, sw({ ...change, run_active: true }));
    expect((await post()).status).toBe(200);
    await vi.waitFor(() => expect(busy.size).toBe(0));
    const runs = swRunFolder(dataDir, "p1", "a-button");
    expect(swStandingRunFailure(runs, change as SwChangeDetail)).toContain("A run is already working on this change.");
    expect(swFailureSentence("p1", "a-button", "any")).toBe("The last run stopped: A run is already working on this change.");
  });
});
