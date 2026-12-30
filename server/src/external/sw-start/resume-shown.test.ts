/* Resume from the Inbox names the stop it showed: anything else standing now is left alone. Invented changes only. */
import { describe, expect, it, vi } from "vitest";

import { createSwStartRouter } from "./routes.js";

// @covers FR-01.01
describe("Resume from a stop that was shown", () => {
  const stopped = (question: string) => ({
    schema_version: 1, id: "a-button", intent: "x", next_step: "stop", reason: question, run_active: false, steps: [], reviews: [],
    question: { question, answer_kind: "resume", unavailable: null },
  });
  const post = async (now: object) => {
    const spawn = vi.fn(async (command: string, args: string[]) => ({
      code: 0, stderr: "", stdout: command === "git" ? "worktree /p/w\nbranch refs/heads/change/a-button\n" : args.includes("status") ? JSON.stringify(now) : "",
    }));
    const startRun = vi.fn(async () => ({ error: null }));
    const add = vi.fn();
    const app = createSwStartRouter({
      operatorGuard: (_c, next) => next(), getProjectById: () => ({ id: "p1", path: "/p", settings: { shipwrightVersion: "2.0" } }) as never,
      spawn, startRun, adder: { add }, changes: { expire: vi.fn(), replace: vi.fn() }, dataDir: "/data", hasEntry: () => true,
    });
    const res = await app.request("/api/external/projects/p1/sw-changes/a-button/continue", { method: "POST", body: JSON.stringify({ type: "resume", question: "Shown stop" }) });
    const writes = spawn.mock.calls.filter(([command, args]) => command !== "git" && !args.includes("status"));
    return { res, writes, startRun, add };
  };

  it.each([
    ["another stop stands now", stopped("A later stop of the operator")],
    ["the change is no longer on a stop", { ...stopped("Shown stop"), next_step: "build", question: null }],
  ])("is refused when %s, and nothing runs", async (_name, now) => {
    const { res, writes, startRun, add } = await post(now);
    expect([res.status, await res.json()]).toEqual([409, { error: "This question has changed since it was shown. Read it again before answering." }]);
    expect(writes).toEqual([]);
    expect(startRun).not.toHaveBeenCalled();
    expect(add).toHaveBeenCalledWith("/p", now); // the Inbox gets what stands now
  });
});
